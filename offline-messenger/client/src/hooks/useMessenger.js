import { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import {
  apiRequest,
  getOrCreateDeviceId,
  loadSavedSession,
  saveSession,
  clearSavedSession,
  loadConnectionConfig,
  saveConnectionConfig
} from '../services/api';
import {
  getDefaultServerUrl,
  normalizeServerUrl,
  probeServerConnection,
  autoDiscoverServerEndpoint
} from '../services/networkDiscovery';
import {
  cacheMessages,
  getCachedConversationMessages,
  enqueueOutboxMessage,
  removeOutboxMessage,
  getOutboxMessages,
  saveCachedMeta,
  getCachedMeta,
  clearIndexedDbMessages
} from '../services/indexedDb';

function generateClientMsgId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `cmsg_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Deduplicates and merges message lists sorted chronologically.
 */
function mergeAndDeduplicateMessages(existingList = [], incomingList = []) {
  const byClientMsgId = new Map();
  const byId = new Map();
  const result = [];

  const upsert = (msg) => {
    if (!msg) return;
    const cId = msg.client_msg_id;
    const mId = msg.id;

    let existingIdx = -1;
    if (cId && byClientMsgId.has(cId)) {
      existingIdx = byClientMsgId.get(cId);
    } else if (mId && byId.has(mId)) {
      existingIdx = byId.get(mId);
    }

    if (existingIdx !== -1) {
      const prev = result[existingIdx];
      const rank = { queued: 0, sending: 0, sent: 1, delivered: 2, read: 3 };
      const bestStatus =
        (rank[msg.delivery_status] ?? 1) >= (rank[prev.delivery_status] ?? 1)
          ? msg.delivery_status
          : prev.delivery_status;

      const merged = {
        ...prev,
        ...msg,
        delivery_status: bestStatus,
        read_at: msg.read_at || prev.read_at || null
      };
      result[existingIdx] = merged;
      if (merged.client_msg_id) byClientMsgId.set(merged.client_msg_id, existingIdx);
      if (merged.id) byId.set(merged.id, existingIdx);
    } else {
      const idx = result.length;
      result.push(msg);
      if (cId) byClientMsgId.set(cId, idx);
      if (mId) byId.set(mId, idx);
    }
  };

  for (const m of existingList) upsert(m);
  for (const m of incomingList) upsert(m);

  result.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  return result;
}

export const PUBLIC_CHAT_ROOM = 'public-chat';

export function useMessenger() {
  const [session, setSession] = useState(() => {
    const saved = loadSavedSession();
    if (saved?.user?.username && saved.user.username.toLowerCase() === 'lutfan') {
      clearSavedSession();
      localStorage.removeItem('lan_last_username');
      saveConnectionConfig({ explicitLogout: true, username: '' });
      return null;
    }
    return saved;
  });
  const [serverUrl, setServerUrl] = useState(() => {
    const saved = loadSavedSession();
    return saved?.serverUrl || getDefaultServerUrl();
  });

  const [connectionStatus, setConnectionStatus] = useState('disconnected'); // 'connected' | 'connecting' | 'reconnecting' | 'disconnected'
  const [connectionError, setConnectionError] = useState(null);
  const [discoveryStatus, setDiscoveryStatus] = useState(null); // { state: 'scanning'|'ip-updated'|'different-network'|'device-offline'|'lan-unreachable', title, message, newUrl }
  const [manualOfflineSimulated, setManualOfflineSimulated] = useState(false);

  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [summaries, setSummaries] = useState({ direct: {}, groups: {} });
  const [serverInfo, setServerInfo] = useState(null);
  const [onlineCount, setOnlineCount] = useState(0);
  const [publicChatDeleted, setPublicChatDeleted] = useState(false);

  const [activeConversation, setActiveConversation] = useState({
    id: PUBLIC_CHAT_ROOM,
    type: 'group'
  });

  const [messagesByConv, setMessagesByConv] = useState({});
  const [outboxCount, setOutboxCount] = useState(0);
  const [typingMap, setTypingMap] = useState({}); // key: convId -> { userId: username }
  const [sharedFiles, setSharedFiles] = useState([]);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);

  const socketRef = useRef(null);
  const activeConvRef = useRef(activeConversation);
  const sessionRef = useRef(session);
  const lastSyncTimestampRef = useRef(null);
  const typingTimersRef = useRef({});
  const flushingOutboxRef = useRef(false);
  const discoveryInFlightRef = useRef(false);
  const manualOfflineRef = useRef(manualOfflineSimulated);

  useEffect(() => {
    manualOfflineRef.current = manualOfflineSimulated;
  }, [manualOfflineSimulated]);

  useEffect(() => {
    activeConvRef.current = activeConversation;
  }, [activeConversation]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const getConvStateKey = useCallback((targetId, type = 'group') => {
    if (!targetId || targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general') {
      return `group:${PUBLIC_CHAT_ROOM}`;
    }
    return `${type}:${targetId}`;
  }, []);

  /**
   * Updates conversation summaries (last message preview and unread badge).
   */
  const updateSummaryWithMessage = useCallback((msg, currentUserId, isCurrentlyOpen) => {
    if (!msg) return;
    setSummaries((prev) => {
      if (msg.conversation_type === 'group') {
        const gid = msg.receiver_id;
        const existing = prev.groups[gid] || { groupId: gid, unreadCount: 0 };
        const shouldIncrement =
          msg.sender_id !== currentUserId &&
          msg.delivery_status !== 'read' &&
          !isCurrentlyOpen;
        return {
          ...prev,
          groups: {
            ...prev.groups,
            [gid]: {
              ...existing,
              lastMessage: msg,
              unreadCount: isCurrentlyOpen
                ? 0
                : shouldIncrement
                ? (existing.unreadCount || 0) + 1
                : existing.unreadCount || 0
            }
          }
        };
      } else {
        const peerId = msg.sender_id === currentUserId ? msg.receiver_id : msg.sender_id;
        const existing = prev.direct[peerId] || { peerId, unreadCount: 0 };
        const shouldIncrement =
          msg.receiver_id === currentUserId &&
          msg.delivery_status !== 'read' &&
          !isCurrentlyOpen;
        return {
          ...prev,
          direct: {
            ...prev.direct,
            [peerId]: {
              ...existing,
              lastMessage: msg,
              unreadCount: isCurrentlyOpen
                ? 0
                : shouldIncrement
                ? (existing.unreadCount || 0) + 1
                : existing.unreadCount || 0
            }
          }
        };
      }
    });
  }, []);

  /**
   * Flushes any messages queued in IndexedDB outbox while disconnected.
   */
  const flushOutbox = useCallback(async () => {
    const socket = socketRef.current;
    const currentSession = sessionRef.current;
    if (!socket || !socket.connected || !currentSession || flushingOutboxRef.current) {
      return;
    }

    flushingOutboxRef.current = true;
    try {
      const queued = await getOutboxMessages();
      setOutboxCount(queued.length);
      for (const item of queued) {
        if (!socket.connected) break;
        await new Promise((resolve) => {
          socket.emit(
            'message:send',
            {
              clientMsgId: item.client_msg_id,
              receiverId: item.receiver_id,
              conversationType: item.conversation_type,
              message: item.message,
              messageType: item.message_type,
              fileMetadata: item.file_metadata
            },
            async (ack) => {
              if (ack && ack.ok && ack.message) {
                await removeOutboxMessage(item.client_msg_id);
                await cacheMessages(currentSession.user.id, [ack.message]);
                const convKey = getConvStateKey(item.receiver_id, item.conversation_type);
                setMessagesByConv((prev) => ({
                  ...prev,
                  [convKey]: mergeAndDeduplicateMessages(prev[convKey] || [], [ack.message])
                }));
              }
              resolve();
            }
          );
        });
      }
      const remaining = await getOutboxMessages();
      setOutboxCount(remaining.length);
    } finally {
      flushingOutboxRef.current = false;
    }
  }, [getConvStateKey]);

  /**
   * Loads message history for a specific conversation from IndexedDB first (instant offline UI),
   * then fetches authoritative SQLite history from the server.
   */
  const loadConversationMessages = useCallback(
    async (targetId, conversationType = 'direct') => {
      const currentSession = sessionRef.current;
      if (!currentSession?.user?.id || !targetId) return;

      const convKey = getConvStateKey(targetId, conversationType);

      // 1. Load local IndexedDB cached messages immediately
      const cached = await getCachedConversationMessages(
        currentSession.user.id,
        targetId,
        conversationType
      );
      if (cached.length > 0) {
        setMessagesByConv((prev) => ({
          ...prev,
          [convKey]: mergeAndDeduplicateMessages(prev[convKey] || [], cached)
        }));
      }

      // 2. Fetch fresh history from SQLite server if reachable
      try {
        const res = await apiRequest(
          `/api/messages?targetId=${encodeURIComponent(targetId)}&conversationType=${encodeURIComponent(
            conversationType
          )}&limit=400`,
          {
            token: currentSession.sessionToken,
            serverUrl: currentSession.serverUrl
          }
        );

        if (res.ok && Array.isArray(res.messages)) {
          if (typeof res.onlineCount === 'number') {
            setOnlineCount(res.onlineCount);
          }
          await clearIndexedDbMessages(currentSession.user.id, targetId, conversationType);
          setMessagesByConv((prev) => {
            const localPending = (prev[convKey] || []).filter(
              (m) => m.delivery_status === 'queued' || m.delivery_status === 'sending'
            );
            return {
              ...prev,
              [convKey]: mergeAndDeduplicateMessages(localPending, res.messages)
            };
          });
          if (res.messages.length > 0) {
            await cacheMessages(currentSession.user.id, res.messages);
            lastSyncTimestampRef.current = res.messages[res.messages.length - 1].timestamp;
          }
        }
      } catch {
        // Offline mode: local IndexedDB cache is already rendered
      }
    },
    [getConvStateKey]
  );

  /**
   * Marks the active conversation as read and clears its unread badge.
   */
  const markConversationAsRead = useCallback((targetId, conversationType = 'direct') => {
    if (!targetId) return;
    setSummaries((prev) => {
      if (conversationType === 'group') {
        if (!prev.groups[targetId]) return prev;
        return {
          ...prev,
          groups: {
            ...prev.groups,
            [targetId]: { ...prev.groups[targetId], unreadCount: 0 }
          }
        };
      } else {
        if (!prev.direct[targetId]) return prev;
        return {
          ...prev,
          direct: {
            ...prev.direct,
            [targetId]: { ...prev.direct[targetId], unreadCount: 0 }
          }
        };
      }
    });

    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit('conversation:read', { targetId, conversationType });
    }
  }, []);

  /**
   * Automatically discovers the server (via saved IPs, mDNS, UDP broadcast, or /24 subnet scan)
   * when connection drops or when the server's local IP address changes, and seamlessly
   * fails over and re-authenticates the session without user intervention.
   */
  const attemptAutoDiscoveryAndFailover = useCallback(async ({ enableSubnetSweep = true } = {}) => {
    if (discoveryInFlightRef.current || manualOfflineRef.current) return null;
    const currentSession = sessionRef.current;
    const savedConfig = loadConnectionConfig() || (await getCachedMeta('connectionConfig')) || {};

    const configToProbe = {
      ...savedConfig,
      serverUrl: currentSession?.serverUrl || savedConfig?.serverUrl || serverUrl,
      username: currentSession?.user?.username || savedConfig?.username,
      deviceId: currentSession?.user?.device_id || savedConfig?.deviceId
    };

    discoveryInFlightRef.current = true;
    setDiscoveryStatus((prev) =>
      prev?.state === 'ip-updated'
        ? prev
        : {
            state: 'scanning',
            title: 'Scanning Local Network for Server...',
            message:
              'Checking previous IP, mDNS (.local), UDP broadcast discovery, and local subnet in case the server IP changed.'
          }
    );

    try {
      const result = await autoDiscoverServerEndpoint(configToProbe, { enableSubnetSweep });
      if (result.found && result.serverUrl) {
        const foundUrl = normalizeServerUrl(result.serverUrl);
        const updatedConfig = saveConnectionConfig({
          ...configToProbe,
          serverUrl: foundUrl,
          serverId: result.health?.serverId || configToProbe.serverId,
          serverName: result.health?.serverName || configToProbe.serverName,
          hostname: result.health?.hostname || configToProbe.hostname,
          mdnsHost: result.health?.mdnsHost || configToProbe.mdnsHost,
          port: result.health?.port || configToProbe.port,
          knownAddresses: result.health?.addresses || configToProbe.knownAddresses
        });
        if (updatedConfig) {
          saveCachedMeta('connectionConfig', updatedConfig);
        }

        // Re-authenticate or refresh session on the discovered server URL so username & user record persist
        const uname = currentSession?.user?.username || configToProbe.username;
        const devId = currentSession?.user?.device_id || configToProbe.deviceId || getOrCreateDeviceId(false);

        if (uname && devId) {
          try {
            const authRes = await apiRequest('/api/auth/session', {
              method: 'POST',
              serverUrl: foundUrl,
              body: {
                username: uname,
                deviceId: devId
              }
            });

            if (authRes.ok && authRes.user) {
              const refreshedSession = {
                user: authRes.user,
                sessionToken: authRes.sessionToken,
                serverUrl: foundUrl,
                serverInfo: authRes.serverInfo,
                isTabIsolated: Boolean(currentSession?.isTabIsolated)
              };
              saveSession(refreshedSession, refreshedSession.isTabIsolated);
              setServerUrl(foundUrl);
              setServerInfo(authRes.serverInfo || null);
              setUsers(authRes.users || []);
              setGroups(authRes.groups || []);
              setSummaries(authRes.summaries || { direct: {}, groups: {} });

              if (
                !currentSession ||
                currentSession.serverUrl !== foundUrl ||
                currentSession.sessionToken !== authRes.sessionToken
              ) {
                setSession(refreshedSession);
              } else if (socketRef.current && !socketRef.current.connected) {
                socketRef.current.connect();
              }
            }
          } catch {
            // If session endpoint temporarily busy, still update URL if changed
            if (currentSession && currentSession.serverUrl !== foundUrl) {
              const updatedSession = { ...currentSession, serverUrl: foundUrl };
              saveSession(updatedSession, updatedSession.isTabIsolated);
              setServerUrl(foundUrl);
              setSession(updatedSession);
            }
          }
        }

        if (result.ipChanged) {
          setDiscoveryStatus({
            state: 'ip-updated',
            title: 'Server IP Change Automatically Discovered',
            message: `Reconnected automatically to new server address ${foundUrl} (${result.discoveryMethod}).`,
            newUrl: foundUrl
          });
          setTimeout(() => {
            setDiscoveryStatus((prev) => (prev?.state === 'ip-updated' ? null : prev));
          }, 6000);
        } else {
          setDiscoveryStatus(null);
        }

        return result;
      } else {
        setDiscoveryStatus({
          state: result.networkState || 'lan-unreachable',
          title: result.title || 'Automatic LAN Discovery Failed',
          message:
            result.message ||
            'Could not locate the server on the local network. Automatic discovery will keep retrying.'
        });
        setConnectionError(result.message);
        return result;
      }
    } finally {
      discoveryInFlightRef.current = false;
    }
  }, [serverUrl]);

  /**
   * On startup/refresh, if no active session is in state but a saved connection config exists
   * (with username + deviceId), automatically restore and reconnect without prompting for IP!
   */
  useEffect(() => {
    if (session?.sessionToken && session?.user?.id) return;
    const savedCfg = loadConnectionConfig();
    if (
      savedCfg &&
      !savedCfg.explicitLogout &&
      savedCfg.username &&
      savedCfg.username.toLowerCase() !== 'lutfan' &&
      savedCfg.deviceId &&
      savedCfg.serverUrl
    ) {
      attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
    }
  }, [session?.sessionToken, session?.user?.id, attemptAutoDiscoveryAndFailover]);
  /**
   * Selects a conversation in the UI, loads its history, and emits read receipts.
   */
  const selectConversation = useCallback(
    async ({ id, type = 'direct' }) => {
      if (!id) return;
      setActiveConversation({ id, type });
      await loadConversationMessages(id, type);
      markConversationAsRead(id, type);
    },
    [loadConversationMessages, markConversationAsRead]
  );

  /**
   * Restores cached users/groups metadata and initializes Socket.IO connection whenever session is active.
   */
  useEffect(() => {
    if (!session?.sessionToken || !session?.user?.id) {
      return;
    }

    let isMounted = true;
    const currentUserId = session.user.id;
    const targetServerUrl = normalizeServerUrl(session.serverUrl || serverUrl);

    // Load cached metadata & outbox count from IndexedDB immediately
    (async () => {
      const [cachedUsers, cachedGroups, queued] = await Promise.all([
        getCachedMeta('users'),
        getCachedMeta('groups'),
        getOutboxMessages()
      ]);
      if (!isMounted) return;
      if (Array.isArray(cachedUsers) && cachedUsers.length > 0) setUsers(cachedUsers);
      if (Array.isArray(cachedGroups) && cachedGroups.length > 0) setGroups(cachedGroups);
      setOutboxCount(queued.length);
    })();

    // Fetch fresh bootstrap metadata from SQLite
    (async () => {
      try {
        const data = await apiRequest('/api/bootstrap', {
          token: session.sessionToken,
          serverUrl: targetServerUrl
        });
        if (!isMounted) return;
        if (data.ok) {
          setUsers(data.users || []);
          setGroups(data.groups || []);
          setSummaries(data.summaries || { direct: {}, groups: {} });
          setServerInfo(data.serverInfo || null);
          if (typeof data.publicChatDeleted === 'boolean') {
            setPublicChatDeleted(data.publicChatDeleted);
            if (data.publicChatDeleted) {
              clearIndexedDbMessages(currentUserId, PUBLIC_CHAT_ROOM, 'group');
              setMessagesByConv((prev) => ({
                ...prev,
                [getConvStateKey(PUBLIC_CHAT_ROOM, 'group')]: []
              }));
            }
          }
          saveCachedMeta('users', data.users || []);
          saveCachedMeta('groups', data.groups || []);
          const cfg = saveConnectionConfig({
            serverUrl: targetServerUrl,
            username: session.user?.username,
            deviceId: session.user?.device_id,
            userId: session.user?.id,
            serverId: data.serverInfo?.serverId,
            serverName: data.serverInfo?.serverName,
            hostname: data.serverInfo?.hostname,
            mdnsHost: data.serverInfo?.mdnsHost,
            port: data.serverInfo?.port,
            knownAddresses: data.serverInfo?.addresses
          });
          if (cfg) saveCachedMeta('connectionConfig', cfg);
        }
      } catch (err) {
        if (!isMounted) return;
        if (err.status === 401) {
          saveConnectionConfig({ explicitLogout: true, username: '' });
          localStorage.removeItem('lan_last_username');
          clearSavedSession();
          setSession(null);
          return;
        }
        // Instead of clearing session and forcing manual IP login, auto-discover / re-authenticate
        attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
      }
    })();

    // Load initial active conversation messages
    loadConversationMessages(activeConvRef.current.id, activeConvRef.current.type);

    // Establish Socket.IO real-time connection
    setConnectionStatus('connecting');
    const socket = io(targetServerUrl, {
      auth: {
        token: session.sessionToken
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 6000
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      if (!isMounted) return;
      setConnectionStatus('connected');
      setConnectionError(null);
      setDiscoveryStatus((prev) => (prev?.state === 'ip-updated' ? prev : null));

      // 0. Reload global chat history on connect/reconnect to ensure no missed messages
      loadConversationMessages(PUBLIC_CHAT_ROOM, 'group');

      // 1. Synchronize any messages missed while disconnected
      socket.emit(
        'sync:request',
        { sinceTimestamp: lastSyncTimestampRef.current },
        async (res) => {
          if (!isMounted || !res?.ok) return;
          if (Array.isArray(res.users)) {
            setUsers(res.users);
            saveCachedMeta('users', res.users);
          }
          if (Array.isArray(res.groups)) {
            setGroups(res.groups);
            saveCachedMeta('groups', res.groups);
          }
          if (res.summaries) {
            setSummaries(res.summaries);
          }
          if (Array.isArray(res.messages) && res.messages.length > 0) {
            await cacheMessages(currentUserId, res.messages);
            const grouped = {};
            for (const msg of res.messages) {
              const targetId =
                msg.receiver_id === PUBLIC_CHAT_ROOM || msg.receiver_id === 'group-lan-general'
                  ? PUBLIC_CHAT_ROOM
                  : msg.conversation_type === 'group'
                  ? msg.receiver_id
                  : msg.sender_id === currentUserId
                  ? msg.receiver_id
                  : msg.sender_id;
              const key = getConvStateKey(targetId, msg.conversation_type);
              if (!grouped[key]) grouped[key] = [];
              grouped[key].push(msg);
            }
            setMessagesByConv((prev) => {
              const next = { ...prev };
              for (const [key, list] of Object.entries(grouped)) {
                next[key] = mergeAndDeduplicateMessages(next[key] || [], list);
              }
              return next;
            });
            lastSyncTimestampRef.current = res.messages[res.messages.length - 1].timestamp;
          }
        }
      );

      // 2. Flush any offline queued messages in order
      flushOutbox();

      // 3. Mark currently open conversation read
      if (activeConvRef.current?.id) {
        socket.emit('conversation:read', {
          targetId: activeConvRef.current.id,
          conversationType: activeConvRef.current.type
        });
      }
    });

    socket.on('disconnect', (reason) => {
      if (!isMounted) return;
      if (reason === 'io client disconnect') {
        setConnectionStatus('disconnected');
      } else {
        setConnectionStatus('reconnecting');
        attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
      }
    });

    socket.io.on('reconnect_attempt', () => {
      if (!isMounted) return;
      setConnectionStatus('reconnecting');
    });

    socket.on('connect_error', (err) => {
      if (!isMounted) return;
      setConnectionStatus((prev) => (prev === 'connected' ? 'reconnecting' : 'disconnected'));
      if (err.message === 'AUTH_USER_NOT_FOUND') {
        saveConnectionConfig({ explicitLogout: true, username: '' });
        localStorage.removeItem('lan_last_username');
        clearSavedSession();
        setSession(null);
        return;
      }
      if (err.message === 'AUTH_INVALID_TOKEN') {
        attemptAutoDiscoveryAndFailover({ enableSubnetSweep: false });
        return;
      }
      attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
    });

    /**
     * Global chat history pushed immediately when connecting to 'public-chat'
     */
    socket.on(
      'chat:history',
      async ({
        room = PUBLIC_CHAT_ROOM,
        messages = [],
        onlineCount: count,
        publicChatDeleted: pubDeleted,
        serverInfo: srvInfo
      } = {}) => {
        if (!isMounted) return;
        if (typeof count === 'number') {
          setOnlineCount(count);
        }
        if (typeof pubDeleted === 'boolean') {
          setPublicChatDeleted(pubDeleted);
        }
        if (srvInfo) {
          const cfg = saveConnectionConfig({
            serverUrl: targetServerUrl,
            username: session.user?.username,
            deviceId: session.user?.device_id,
            userId: session.user?.id,
            serverId: srvInfo.serverId,
            hostname: srvInfo.hostname,
            mdnsHost: srvInfo.mdnsHost,
            knownAddresses: srvInfo.addresses
          });
          if (cfg) saveCachedMeta('connectionConfig', cfg);
        }
        const convKey = getConvStateKey(room, 'group');
        await clearIndexedDbMessages(currentUserId, room, 'group');
        if (Array.isArray(messages) && messages.length > 0 && !pubDeleted) {
          setMessagesByConv((prev) => {
            const localPending = (prev[convKey] || []).filter(
              (m) => m.delivery_status === 'queued' || m.delivery_status === 'sending'
            );
            return {
              ...prev,
              [convKey]: mergeAndDeduplicateMessages(localPending, messages)
            };
          });
          await cacheMessages(currentUserId, messages);
          lastSyncTimestampRef.current = messages[messages.length - 1].timestamp;
        } else {
          setMessagesByConv((prev) => ({
            ...prev,
            [convKey]: []
          }));
        }
      }
    );

    socket.on('users:count', ({ onlineCount: count } = {}) => {
      if (!isMounted || typeof count !== 'number') return;
      setOnlineCount(count);
    });

    /**
     * Real-time incoming message handler with duplicate prevention and read/delivery acknowledgement.
     */
    socket.on('message:new', async (msg) => {
      if (!isMounted || !msg) return;
      lastSyncTimestampRef.current = msg.timestamp;

      const convTargetId =
        msg.receiver_id === PUBLIC_CHAT_ROOM || msg.receiver_id === 'group-lan-general'
          ? PUBLIC_CHAT_ROOM
          : msg.conversation_type === 'group'
          ? msg.receiver_id
          : msg.sender_id === currentUserId
          ? msg.receiver_id
          : msg.sender_id;

      const convKey = getConvStateKey(convTargetId, msg.conversation_type);
      const isCurrentlyOpen =
        getConvStateKey(activeConvRef.current.id, activeConvRef.current.type) === convKey;

      setMessagesByConv((prev) => ({
        ...prev,
        [convKey]: mergeAndDeduplicateMessages(prev[convKey] || [], [msg])
      }));

      await cacheMessages(currentUserId, [msg]);

      updateSummaryWithMessage(msg, currentUserId, isCurrentlyOpen);

      if (msg.file_metadata) {
        apiRequest('/api/files', {
          token: session.sessionToken,
          serverUrl: session.serverUrl
        })
          .then((filesRes) => {
            if (isMounted && filesRes?.ok && Array.isArray(filesRes.files)) {
              setSharedFiles(filesRes.files);
            }
          })
          .catch(() => {});
      }

      // Clear typing indicator for sender
      setTypingMap((prev) => {
        const convTypers = { ...(prev[convKey] || {}) };
        delete convTypers[msg.sender_id];
        return { ...prev, [convKey]: convTypers };
      });

      // Emit delivery or read confirmation if message is from another device
      if (msg.sender_id !== currentUserId) {
        if (isCurrentlyOpen) {
          socket.emit('conversation:read', {
            targetId: convTargetId,
            conversationType: msg.conversation_type
          });
        } else if (msg.conversation_type === 'direct') {
          socket.emit('message:delivered', { messageId: msg.id });
        }
      }
    });

    /**
     * Single message status update ('sent' -> 'delivered' -> 'read')
     */
    socket.on('message:status_update', (update) => {
      if (!isMounted || !update) return;
      setMessagesByConv((prev) => {
        const next = { ...prev };
        for (const [key, list] of Object.entries(next)) {
          let changed = false;
          const updatedList = list.map((m) => {
            if (
              (update.id && m.id === update.id) ||
              (update.client_msg_id && m.client_msg_id === update.client_msg_id)
            ) {
              changed = true;
              return {
                ...m,
                delivery_status: update.delivery_status,
                read_at: update.read_at || m.read_at
              };
            }
            return m;
          });
          if (changed) next[key] = updatedList;
        }
        return next;
      });
    });

    /**
     * Batch message status updates (e.g., when recipient reconnects or opens conversation)
     */
    socket.on('message:status_batch', ({ updates } = {}) => {
      if (!isMounted || !Array.isArray(updates) || updates.length === 0) return;
      const byId = new Map();
      const byClientId = new Map();
      for (const u of updates) {
        if (u.id) byId.set(u.id, u);
        if (u.client_msg_id) byClientId.set(u.client_msg_id, u);
      }

      setMessagesByConv((prev) => {
        const next = { ...prev };
        for (const [key, list] of Object.entries(next)) {
          let changed = false;
          const updatedList = list.map((m) => {
            const match = byId.get(m.id) || byClientId.get(m.client_msg_id);
            if (match) {
              changed = true;
              return {
                ...m,
                delivery_status: match.delivery_status,
                read_at: match.read_at || m.read_at
              };
            }
            return m;
          });
          if (changed) next[key] = updatedList;
        }
        return next;
      });
    });

    /**
     * Live online/offline presence updates
     */
    socket.on('user:presence', ({ userId, is_online, last_seen, user, onlineCount: count }) => {
      if (!isMounted) return;
      if (typeof count === 'number') {
        setOnlineCount(count);
      }
      setUsers((prev) => {
        const exists = prev.some((u) => u.id === userId);
        if (!exists && user) {
          return [...prev, user].sort((a, b) => a.username.localeCompare(b.username));
        }
        return prev.map((u) =>
          u.id === userId ? { ...u, is_online, last_seen: last_seen || u.last_seen } : u
        );
      });
    });

    socket.on('user:updated', (updatedUser) => {
      if (!isMounted || !updatedUser) return;
      setUsers((prev) => {
        const exists = prev.some((u) => u.id === updatedUser.id);
        const next = exists
          ? prev.map((u) => (u.id === updatedUser.id ? { ...u, ...updatedUser } : u))
          : [...prev, updatedUser];
        return next.sort((a, b) => a.username.localeCompare(b.username));
      });
      if (updatedUser.id === currentUserId) {
        setSession((prev) => {
          if (!prev) return prev;
          const updatedSession = {
            ...prev,
            user: { ...prev.user, ...updatedUser }
          };
          saveSession(updatedSession, prev.isTabIsolated);
          return updatedSession;
        });
      }
    });

    socket.on('group:created', (newGroup) => {
      if (!isMounted || !newGroup) return;
      if (newGroup.id === PUBLIC_CHAT_ROOM) {
        setPublicChatDeleted(false);
      }
      setGroups((prev) => {
        const exists = prev.some((g) => g.id === newGroup.id);
        if (exists) {
          return prev.map((g) => (g.id === newGroup.id ? newGroup : g));
        }
        return [...prev, newGroup];
      });
    });

    socket.on('chat:public_created', async ({ group } = {}) => {
      if (!isMounted) return;
      setPublicChatDeleted(false);
      await clearIndexedDbMessages(currentUserId, PUBLIC_CHAT_ROOM, 'group');
      const key = getConvStateKey(PUBLIC_CHAT_ROOM, 'group');
      setMessagesByConv((prev) => ({ ...prev, [key]: [] }));
      setSummaries((prev) => {
        const nextGroups = { ...prev.groups };
        delete nextGroups[PUBLIC_CHAT_ROOM];
        delete nextGroups['group-lan-general'];
        return { ...prev, groups: nextGroups };
      });
      if (group) {
        setGroups((prev) => {
          const exists = prev.some((g) => g.id === group.id);
          return exists ? prev.map((g) => (g.id === group.id ? group : g)) : [group, ...prev];
        });
      }
    });

    socket.on('chat:deleted', async ({ targetId, conversationType, isPublic, deletedGroup } = {}) => {
      if (!isMounted || !targetId) return;
      await clearIndexedDbMessages(currentUserId, targetId, conversationType || 'group');
      const key = getConvStateKey(targetId, conversationType || 'group');
      setMessagesByConv((prev) => ({ ...prev, [key]: [] }));

      setSummaries((prev) => {
        if (conversationType === 'group' || isPublic) {
          const nextGroups = { ...prev.groups };
          delete nextGroups[targetId];
          if (isPublic) {
            delete nextGroups[PUBLIC_CHAT_ROOM];
            delete nextGroups['group-lan-general'];
          }
          return { ...prev, groups: nextGroups };
        }
        const nextDirect = { ...prev.direct };
        delete nextDirect[targetId];
        return { ...prev, direct: nextDirect };
      });

      if (isPublic || targetId === PUBLIC_CHAT_ROOM) {
        setPublicChatDeleted(true);
        setGroups((prev) =>
          prev.filter((g) => g.id !== PUBLIC_CHAT_ROOM && g.id !== 'group-lan-general')
        );
      } else if (deletedGroup || conversationType === 'group') {
        setGroups((prev) => prev.filter((g) => g.id !== targetId));
      } else if (conversationType === 'direct') {
        setUsers((prev) => prev.filter((u) => u.id !== targetId));
      }
    });

    socket.on('user:deleted', ({ userId } = {}) => {
      if (!isMounted || !userId) return;
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (userId === currentUserId) {
        saveConnectionConfig({ explicitLogout: true, username: '' });
        localStorage.removeItem('lan_last_username');
        clearSavedSession();
        setSession(null);
      }
    });

    socket.on('group:updated', (updatedGroup) => {
      if (!isMounted || !updatedGroup) return;
      setGroups((prev) =>
        prev.map((g) => (g.id === updatedGroup.id ? updatedGroup : g))
      );
    });

    /**
     * Real-time typing indicators with auto-expiry timer
     */
    socket.on('typing:update', ({ userId, username, targetId, conversationType, isTyping }) => {
      if (!isMounted || userId === currentUserId) return;
      const convId = conversationType === 'group' ? targetId : userId;
      const convKey = getConvStateKey(convId, conversationType);
      const timerKey = `${convKey}:${userId}`;

      if (typingTimersRef.current[timerKey]) {
        clearTimeout(typingTimersRef.current[timerKey]);
        delete typingTimersRef.current[timerKey];
      }

      setTypingMap((prev) => {
        const convTypers = { ...(prev[convKey] || {}) };
        if (isTyping) {
          convTypers[userId] = username;
        } else {
          delete convTypers[userId];
        }
        return { ...prev, [convKey]: convTypers };
      });

      if (isTyping) {
        typingTimersRef.current[timerKey] = setTimeout(() => {
          setTypingMap((prev) => {
            const convTypers = { ...(prev[convKey] || {}) };
            delete convTypers[userId];
            return { ...prev, [convKey]: convTypers };
          });
        }, 4000);
      }
    });

    socket.on('history:cleared', async ({ targetId, conversationType }) => {
      if (!isMounted) return;
      await clearIndexedDbMessages(currentUserId, targetId, conversationType);
      if (targetId && conversationType) {
        const key = getConvStateKey(targetId, conversationType);
        setMessagesByConv((prev) => ({ ...prev, [key]: [] }));
        setSummaries((prev) => {
          if (conversationType === 'group') {
            const nextGroups = { ...prev.groups };
            delete nextGroups[targetId];
            return { ...prev, groups: nextGroups };
          }
          const nextDirect = { ...prev.direct };
          delete nextDirect[targetId];
          return { ...prev, direct: nextDirect };
        });
      } else {
        setMessagesByConv({});
      }
    });

    // Periodic background LAN discovery retry while disconnected + instant retry on browser 'online' event
    const retryInterval = setInterval(() => {
      if (socketRef.current && !socketRef.current.connected && !manualOfflineRef.current) {
        attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
      }
    }, 6000);

    const handleBrowserOnline = () => {
      if (!manualOfflineRef.current) {
        attemptAutoDiscoveryAndFailover({ enableSubnetSweep: true });
      }
    };
    window.addEventListener('online', handleBrowserOnline);

    return () => {
      isMounted = false;
      clearInterval(retryInterval);
      window.removeEventListener('online', handleBrowserOnline);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    session?.sessionToken,
    session?.user?.id,
    session?.serverUrl,
    serverUrl,
    flushOutbox,
    getConvStateKey,
    loadConversationMessages,
    updateSummaryWithMessage,
    attemptAutoDiscoveryAndFailover
  ]);

  /**
   * Logs in or creates a new local LAN session.
   */
  const login = useCallback(
    async ({ username = 'Anonymous', targetServerUrl, passcode = '', useTabIsolation = false }) => {
      const resolvedUsername = String(username || '').trim() || 'Anonymous';
      const cleanUrl = normalizeServerUrl(targetServerUrl || serverUrl);
      const probe = await probeServerConnection(cleanUrl, 4000);
      if (!probe.reachable) {
        const err = new Error(probe.message || 'Cannot reach LAN server');
        err.diagnostic = probe;
        throw err;
      }

      const deviceId = getOrCreateDeviceId(useTabIsolation);
      const res = await apiRequest('/api/auth/session', {
        method: 'POST',
        serverUrl: cleanUrl,
        body: {
          username: resolvedUsername,
          deviceId,
          passcode
        }
      });

      const newSession = {
        user: res.user,
        sessionToken: res.sessionToken,
        serverUrl: cleanUrl,
        serverInfo: res.serverInfo || probe.health || null,
        isTabIsolated: useTabIsolation
      };

      saveSession(newSession, useTabIsolation);
      const cfg = saveConnectionConfig({
        explicitLogout: false,
        serverUrl: cleanUrl,
        username: res.user.username,
        deviceId: res.user.device_id,
        userId: res.user.id,
        serverId: res.serverInfo?.serverId || probe.health?.serverId,
        serverName: res.serverInfo?.serverName || probe.health?.serverName,
        hostname: res.serverInfo?.hostname || probe.health?.hostname,
        mdnsHost: res.serverInfo?.mdnsHost || probe.health?.mdnsHost,
        port: res.serverInfo?.port || probe.health?.port,
        knownAddresses: res.serverInfo?.addresses || probe.health?.addresses
      });
      if (cfg) saveCachedMeta('connectionConfig', cfg);
      setServerUrl(cleanUrl);
      setUsers(res.users || []);
      setGroups(res.groups || []);
      setSummaries(res.summaries || { direct: {}, groups: {} });
      setServerInfo(res.serverInfo || null);
      setSession(newSession);
      return newSession;
    },
    [serverUrl]
  );

  const logout = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    saveConnectionConfig({ explicitLogout: true });
    clearSavedSession();
    setSession(null);
    setMessagesByConv({});
    setConnectionStatus('disconnected');
  }, []);

  /**
   * Sends a text or attachment message in the currently active conversation.
   * Implements optimistic UI rendering, IndexedDB outbox queuing when offline,
   * and client_msg_id duplicate prevention.
   */
  const sendMessage = useCallback(
    async ({ text = '', messageType = 'text', fileMetadata = null, overrideConversation = null }) => {
      const currentSession = sessionRef.current;
      if (!currentSession?.user) return;

      const targetConv = overrideConversation || activeConvRef.current || {
        id: PUBLIC_CHAT_ROOM,
        type: 'group'
      };
      const targetId = targetConv.id || PUBLIC_CHAT_ROOM;
      const targetType = targetConv.type || 'group';

      const cleanText = String(text ?? '');
      if (messageType === 'text' && !cleanText.trim()) return;

      const clientMsgId = generateClientMsgId();
      const nowIso = new Date().toISOString();
      const convKey = getConvStateKey(targetId, targetType);

      const optimisticMessage = {
        id: clientMsgId,
        client_msg_id: clientMsgId,
        sender_id: currentSession.user.id,
        sender_username: currentSession.user.username,
        sender_avatar_color: currentSession.user.avatar_color,
        receiver_id: targetId,
        conversation_type: targetType,
        message: cleanText,
        message_type: messageType,
        file_metadata: fileMetadata,
        timestamp: nowIso,
        delivery_status: 'queued',
        encrypted_at_rest: true
      };

      // Optimistically render immediately
      setMessagesByConv((prev) => ({
        ...prev,
        [convKey]: mergeAndDeduplicateMessages(prev[convKey] || [], [optimisticMessage])
      }));
      updateSummaryWithMessage(optimisticMessage, currentSession.user.id, true);

      // Persist in IndexedDB outbox until server acknowledges receipt
      await enqueueOutboxMessage(optimisticMessage);
      const socket = socketRef.current;

      if (!socket || !socket.connected || manualOfflineSimulated) {
        const queued = await getOutboxMessages();
        setOutboxCount(queued.length);
        return optimisticMessage;
      }

      return new Promise((resolve) => {
        socket.emit(
          'message:send',
          {
            clientMsgId,
            receiverId: targetId,
            conversationType: targetType,
            message: cleanText,
            messageType,
            fileMetadata
          },
          async (ack) => {
            if (ack && ack.ok && ack.message) {
              setMessagesByConv((prev) => ({
                ...prev,
                [convKey]: mergeAndDeduplicateMessages(prev[convKey] || [], [ack.message])
              }));
              await removeOutboxMessage(clientMsgId);
              await cacheMessages(currentSession.user.id, [ack.message]);
              updateSummaryWithMessage(ack.message, currentSession.user.id, true);
              const remaining = await getOutboxMessages();
              setOutboxCount(remaining.length);
              resolve(ack.message);
            } else {
              const remaining = await getOutboxMessages();
              setOutboxCount(remaining.length);
              resolve(optimisticMessage);
            }
          }
        );
      });
    },
    [getConvStateKey, manualOfflineSimulated, updateSummaryWithMessage]
  );

  /**
   * Uploads an image or document file over the LAN and sends it as a message.
   */
  const uploadAndSendFile = useCallback(
    async (file, caption = '') => {
      const currentSession = sessionRef.current;
      if (!currentSession || !file) return;

      const formData = new FormData();
      formData.append('file', file);

      const uploadRes = await apiRequest('/api/uploads', {
        method: 'POST',
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl,
        body: formData
      });

      if (uploadRes.ok) {
        const sent = await sendMessage({
          text: caption || uploadRes.fileMetadata.originalName,
          messageType: uploadRes.messageType,
          fileMetadata: uploadRes.fileMetadata
        });
        setTimeout(() => {
          apiRequest('/api/files', {
            token: currentSession.sessionToken,
            serverUrl: currentSession.serverUrl
          })
            .then((filesRes) => {
              if (filesRes?.ok && Array.isArray(filesRes.files)) {
                setSharedFiles(filesRes.files);
              }
            })
            .catch(() => {});
        }, 150);
        return sent;
      }
    },
    [sendMessage]
  );

  /**
   * Emits typing start/stop events for the active conversation.
   */
  const notifyTyping = useCallback((isTyping) => {
    const socket = socketRef.current;
    const conv = activeConvRef.current;
    if (!socket || !socket.connected || !conv?.id) return;

    socket.emit(isTyping ? 'typing:start' : 'typing:stop', {
      targetId: conv.id,
      conversationType: conv.type
    });
  }, []);

  /**
   * Creates a new LAN group conversation.
   */
  const createGroup = useCallback(
    async ({ groupName, description, memberIds }) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;

      const res = await apiRequest('/api/groups', {
        method: 'POST',
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl,
        body: { groupName, description, memberIds }
      });

      if (res.ok && res.group) {
        setGroups((prev) => {
          if (prev.some((g) => g.id === res.group.id)) return prev;
          return [...prev, res.group];
        });
        await selectConversation({ id: res.group.id, type: 'group' });
        return res.group;
      }
    },
    [selectConversation]
  );

  const joinGroup = useCallback(async (groupId) => {
    const currentSession = sessionRef.current;
    if (!currentSession) return;

    const res = await apiRequest(`/api/groups/${encodeURIComponent(groupId)}/join`, {
      method: 'POST',
      token: currentSession.sessionToken,
      serverUrl: currentSession.serverUrl
    });
    if (res.ok && res.group) {
      setGroups((prev) => prev.map((g) => (g.id === res.group.id ? res.group : g)));
    }
  }, []);

  /**
   * Updates the current user's username.
   */
  const updateUsername = useCallback(async (newUsername) => {
    const currentSession = sessionRef.current;
    if (!currentSession) return;

    const res = await apiRequest('/api/users/me', {
      method: 'PUT',
      token: currentSession.sessionToken,
      serverUrl: currentSession.serverUrl,
      body: { username: newUsername }
    });

    if (res.ok && res.user) {
      const updatedSession = {
        ...currentSession,
        user: res.user
      };
      saveSession(updatedSession, currentSession.isTabIsolated);
      setSession(updatedSession);
      return res.user;
    }
  }, []);

  /**
   * Clears chat history from SQLite and local IndexedDB cache.
   */
  const clearHistory = useCallback(
    async (onlyActiveConversation = true) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;

      const body = onlyActiveConversation
        ? {
            targetId: activeConvRef.current.id,
            conversationType: activeConvRef.current.type
          }
        : {};

      await apiRequest('/api/messages/history', {
        method: 'DELETE',
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl,
        body
      });

      await clearIndexedDbMessages(
        currentSession.user.id,
        body.targetId || null,
        body.conversationType || null
      );

      if (onlyActiveConversation) {
        const key = getConvStateKey(activeConvRef.current.id, activeConvRef.current.type);
        setMessagesByConv((prev) => ({ ...prev, [key]: [] }));
      } else {
        setMessagesByConv({});
      }
    },
    [getConvStateKey]
  );

  /**
   * Creates or recreates a fresh Public Local Chatroom ('public-chat').
   */
  const createPublicChat = useCallback(
    async ({ groupName = 'Public Local Chatroom', description = '' } = {}) => {
      const currentSession = sessionRef.current;
      if (!currentSession) return null;

      const res = await apiRequest('/api/chats/public', {
        method: 'POST',
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl,
        body: { groupName, description }
      });

      if (res.ok && res.group) {
        await clearIndexedDbMessages(currentSession.user.id, PUBLIC_CHAT_ROOM, 'group');
        const key = getConvStateKey(PUBLIC_CHAT_ROOM, 'group');
        setMessagesByConv((prev) => ({ ...prev, [key]: [] }));
        setPublicChatDeleted(false);
        setGroups((prev) => {
          const filtered = prev.filter(
            (g) => g.id !== PUBLIC_CHAT_ROOM && g.id !== 'group-lan-general'
          );
          return [res.group, ...filtered];
        });
        setSummaries((prev) => {
          const nextGroups = { ...prev.groups };
          delete nextGroups[PUBLIC_CHAT_ROOM];
          delete nextGroups['group-lan-general'];
          return { ...prev, groups: nextGroups };
        });
        setActiveConversation({ id: PUBLIC_CHAT_ROOM, type: 'group' });
        return res.group;
      }
      return null;
    },
    [getConvStateKey]
  );

  /**
   * Deletes an entire chat (Public Chatroom, Group Chat, or Direct Chat).
   */
  const deleteChat = useCallback(
    async (targetId, conversationType = 'group') => {
      const currentSession = sessionRef.current;
      if (!currentSession || !targetId) return;

      const isPublic = targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general';
      const normalizedId = isPublic ? PUBLIC_CHAT_ROOM : targetId;
      const normalizedType = isPublic ? 'group' : conversationType;

      await apiRequest('/api/chats', {
        method: 'DELETE',
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl,
        body: {
          targetId: normalizedId,
          conversationType: normalizedType
        }
      });

      await clearIndexedDbMessages(currentSession.user.id, normalizedId, normalizedType);
      const key = getConvStateKey(normalizedId, normalizedType);
      setMessagesByConv((prev) => ({ ...prev, [key]: [] }));

      setSummaries((prev) => {
        if (normalizedType === 'group') {
          const nextGroups = { ...prev.groups };
          delete nextGroups[normalizedId];
          if (isPublic) {
            delete nextGroups['group-lan-general'];
          }
          return { ...prev, groups: nextGroups };
        }
        const nextDirect = { ...prev.direct };
        delete nextDirect[normalizedId];
        return { ...prev, direct: nextDirect };
      });

      if (isPublic) {
        setPublicChatDeleted(true);
        setGroups((prev) =>
          prev.filter((g) => g.id !== PUBLIC_CHAT_ROOM && g.id !== 'group-lan-general')
        );
      } else if (normalizedType === 'group') {
        setGroups((prev) => prev.filter((g) => g.id !== normalizedId));
        if (activeConvRef.current?.id === normalizedId) {
          setActiveConversation({ id: PUBLIC_CHAT_ROOM, type: 'group' });
        }
      } else if (normalizedType === 'direct') {
        setUsers((prev) => prev.filter((u) => u.id !== normalizedId));
        if (normalizedId === currentSession.user.id) {
          saveConnectionConfig({ explicitLogout: true, username: '' });
          localStorage.removeItem('lan_last_username');
          clearSavedSession();
          setSession(null);
        } else if (activeConvRef.current?.id === normalizedId) {
          setActiveConversation({ id: PUBLIC_CHAT_ROOM, type: 'group' });
        }
      }
    },
    [getConvStateKey]
  );

  /**
   * Deletes the current user's profile from the server and clears local session.
   */
  const deleteCurrentUser = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (currentSession) {
      try {
        await apiRequest('/api/users/me', {
          method: 'DELETE',
          token: currentSession.sessionToken,
          serverUrl: currentSession.serverUrl
        });
      } catch {
        // Proceed with local cleanup even if server is offline
      }
    }
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    saveConnectionConfig({ explicitLogout: true, username: '' });
    localStorage.removeItem('lan_last_username');
    clearSavedSession();
    setSession(null);
    setMessagesByConv({});
    setConnectionStatus('disconnected');
  }, []);

  /**
   * Searches messages across all or current conversation.
   */
  const searchMessages = useCallback(async (query, scopeToActive = false) => {
    const currentSession = sessionRef.current;
    if (!currentSession || !String(query || '').trim()) return [];

    const params = new URLSearchParams({ q: String(query).trim() });
    if (scopeToActive && activeConvRef.current?.id) {
      params.set('targetId', activeConvRef.current.id);
      params.set('conversationType', activeConvRef.current.type);
    }

    const res = await apiRequest(`/api/messages/search?${params.toString()}`, {
      token: currentSession.sessionToken,
      serverUrl: currentSession.serverUrl
    });
    return res.results || [];
  }, []);

  /**
   * Allows toggling simulated Wi-Fi interruption to verify offline queuing and auto-reconnection.
   */
  const toggleSimulatedOffline = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;

    if (!manualOfflineSimulated) {
      setManualOfflineSimulated(true);
      socket.disconnect();
      setConnectionStatus('disconnected');
    } else {
      setManualOfflineSimulated(false);
      setConnectionStatus('reconnecting');
      socket.connect();
    }
  }, [manualOfflineSimulated]);

  /**
   * Refreshes the list of all shared files accessible on the LAN server.
   */
  const refreshSharedFiles = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (!currentSession) {
      setSharedFiles([]);
      return [];
    }
    try {
      const res = await apiRequest('/api/files', {
        token: currentSession.sessionToken,
        serverUrl: currentSession.serverUrl
      });
      if (res?.ok && Array.isArray(res.files)) {
        setSharedFiles(res.files);
        return res.files;
      }
    } catch {
      // ignore when offline
    }
    return [];
  }, []);

  useEffect(() => {
    if (session && connectionStatus === 'connected') {
      refreshSharedFiles();
    } else if (!session) {
      setSharedFiles([]);
    }
  }, [session, connectionStatus, refreshSharedFiles]);

  /**
   * Downloads ALL accessible shared files as a single ZIP archive (Ctrl + D).
   */
  const downloadAllFiles = useCallback(async () => {
    const currentSession = sessionRef.current;
    if (!currentSession) {
      return { ok: false, message: 'Connect to a LAN workspace first to download files.' };
    }
    if (isDownloadingAll) {
      return { ok: false, busy: true, message: 'Download already in progress...' };
    }

    setIsDownloadingAll(true);
    try {
      const baseUrl = normalizeServerUrl(currentSession.serverUrl || getDefaultServerUrl());
      const response = await fetch(`${baseUrl}/api/files/download-all`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${currentSession.sessionToken}`,
          'x-session-token': currentSession.sessionToken
        }
      });

      if (response.status === 404) {
        const data = await response.json().catch(() => ({}));
        return {
          ok: false,
          empty: true,
          message: data.error || 'No shared files found to download yet.'
        };
      }

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Failed to download files (HTTP ${response.status}).`);
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const filename = filenameMatch?.[1] || `pulselan-all-files-${Date.now()}.zip`;
      const countHeader = Number(response.headers.get('X-Files-Count') || 0);

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

      refreshSharedFiles();

      return {
        ok: true,
        count: countHeader || sharedFiles.length || 1,
        filename,
        size: blob.size
      };
    } catch (err) {
      return {
        ok: false,
        message: err?.message || 'Unable to download files from LAN server.'
      };
    } finally {
      setIsDownloadingAll(false);
    }
  }, [isDownloadingAll, refreshSharedFiles, sharedFiles.length]);

  const activeConvKey = getConvStateKey(activeConversation.id, activeConversation.type);
  const activeMessages = messagesByConv[activeConvKey] || [];
  const activeTypers = Object.values(typingMap[activeConvKey] || {});
  const computedOnlineCount =
    onlineCount > 0
      ? onlineCount
      : Math.max(
          users.filter((u) => u.is_online).length,
          connectionStatus === 'connected' ? 1 : 0
        );

  return {
    session,
    user: session?.user || null,
    serverUrl,
    setServerUrl,
    serverInfo,
    connectionStatus,
    connectionError,
    discoveryStatus,
    attemptAutoDiscoveryAndFailover,
    manualOfflineSimulated,
    toggleSimulatedOffline,
    users,
    onlineCount: computedOnlineCount,
    groups,
    summaries,
    publicChatDeleted,
    activeConversation,
    selectConversation,
    activeMessages,
    activeTypers,
    outboxCount,
    login,
    logout,
    sendMessage,
    uploadAndSendFile,
    notifyTyping,
    createGroup,
    createPublicChat,
    deleteChat,
    deleteCurrentUser,
    joinGroup,
    updateUsername,
    clearHistory,
    searchMessages,
    sharedFiles,
    isDownloadingAll,
    refreshSharedFiles,
    downloadAllFiles
  };
}
