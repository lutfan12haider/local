const os = require('node:os');
const { verifySessionToken, SERVER_ID } = require('../database/crypto');
const { validateMessageInput } = require('../middleware/auth');
const { PUBLIC_CHAT_ROOM } = require('../database/db');
const { getLocalNetworkInterfaces, getMdnsHostname } = require('./udpDiscovery');

/**
 * Manages real-time Socket.IO connections, presence, delivery receipts, read receipts,
 * typing indicators, and duplicate-safe message broadcasting over the LAN.
 * All connected users automatically join the shared 'public-chat' room.
 */
function setupSocketHandlers(io, db) {
  // Map<userId, Set<socketId>> to support multiple open tabs per user
  const userSockets = new Map();

  // Reset stale online flags on fresh server start
  db.resetAllUsersOffline();

  function getOnlineUserCount() {
    return userSockets.size;
  }

  function addSocketForUser(userId, socketId) {
    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId).add(socketId);
  }

  function removeSocketForUser(userId, socketId) {
    const set = userSockets.get(userId);
    if (!set) return 0;
    set.delete(socketId);
    if (set.size === 0) {
      userSockets.delete(userId);
      return 0;
    }
    return set.size;
  }

  function isUserOnline(userId) {
    const set = userSockets.get(userId);
    return Boolean(set && set.size > 0);
  }

  function joinUserToGroupRoom(userId, groupId) {
    const set = userSockets.get(userId);
    if (!set) return;
    for (const socketId of set) {
      const sock = io.sockets.sockets.get(socketId);
      if (sock) {
        sock.join(`group:${groupId}`);
        if (groupId === PUBLIC_CHAT_ROOM) {
          sock.join(PUBLIC_CHAT_ROOM);
        }
      }
    }
  }

  // Authenticate every Socket.IO connection using the local HMAC session token
  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.['x-session-token'] ||
      socket.handshake.query?.token;

    const verified = verifySessionToken(token);
    if (!verified.valid) {
      return next(new Error('AUTH_INVALID_TOKEN'));
    }

    const user = db.getUserById(verified.userId);
    if (!user || user.device_id !== verified.deviceId) {
      return next(new Error('AUTH_USER_NOT_FOUND'));
    }

    socket.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    addSocketForUser(userId, socket.id);

    // Join shared global room 'public-chat', personal room, and all group rooms
    socket.join(PUBLIC_CHAT_ROOM);
    socket.join(`group:${PUBLIC_CHAT_ROOM}`);
    socket.join(`user:${userId}`);
    db.ensureUserInGroup(PUBLIC_CHAT_ROOM, userId);

    const groups = db.getAllGroups(userId);
    for (const grp of groups) {
      if (grp.member_ids.includes(userId)) {
        socket.join(`group:${grp.id}`);
      }
    }

    // Mark user online in SQLite and broadcast presence + connected user count to all LAN peers
    const updatedUser = db.setUserOnlineStatus(userId, true);
    const onlineCount = getOnlineUserCount();
    io.emit('user:presence', {
      userId,
      is_online: true,
      last_seen: updatedUser.last_seen,
      user: updatedUser,
      onlineCount
    });
    io.to(PUBLIC_CHAT_ROOM).emit('users:count', { onlineCount });

    // Send existing global chat history and server discovery metadata to the newly connected user
    const globalHistory = db.getConversationMessages({
      userId,
      targetId: PUBLIC_CHAT_ROOM,
      conversationType: 'group',
      limit: 400
    });
    const interfaces = getLocalNetworkInterfaces();
    const mdnsHost = getMdnsHostname();
    socket.emit('chat:history', {
      room: PUBLIC_CHAT_ROOM,
      messages: globalHistory,
      onlineCount,
      publicChatDeleted: db.isPublicChatDeleted(),
      serverInfo: {
        serverId: SERVER_ID,
        hostname: os.hostname(),
        mdnsHost,
        addresses: interfaces.map((i) => i.address)
      }
    });

    // Automatically upgrade any pending 'sent' direct messages for this user to 'delivered'
    const newlyDelivered = db.markPendingMessagesDelivered(userId);
    if (newlyDelivered.length > 0) {
      const bySender = new Map();
      for (const msg of newlyDelivered) {
        if (!bySender.has(msg.sender_id)) {
          bySender.set(msg.sender_id, []);
        }
        bySender.get(msg.sender_id).push({
          id: msg.id,
          client_msg_id: msg.client_msg_id,
          delivery_status: 'delivered',
          receiver_id: msg.receiver_id,
          conversation_type: msg.conversation_type
        });
      }
      for (const [senderId, updates] of bySender.entries()) {
        io.to(`user:${senderId}`).emit('message:status_batch', { updates });
      }
    }

    /**
     * Real-time message sending with acknowledgement callback and idempotency.
     * Defaults to broadcasting to all users in the global 'public-chat' room.
     */
    socket.on('message:send', (payload, ack) => {
      try {
        const {
          clientMsgId,
          receiverId = PUBLIC_CHAT_ROOM,
          conversationType = 'group',
          message,
          messageType = 'text',
          fileMetadata = null
        } = payload || {};

        const check = validateMessageInput({
          message,
          messageType,
          receiverId,
          fileMetadata
        });

        if (!check.valid) {
          if (typeof ack === 'function') {
            ack({ ok: false, error: check.error });
          }
          return;
        }

        const targetReceiverId = check.receiverId || PUBLIC_CHAT_ROOM;
        const isPublicGlobal =
          targetReceiverId === PUBLIC_CHAT_ROOM || targetReceiverId === 'group-lan-general';
        const isGroup = isPublicGlobal || conversationType === 'group';

        if (isGroup) {
          db.ensureUserInGroup(targetReceiverId, userId);
          socket.join(isPublicGlobal ? PUBLIC_CHAT_ROOM : `group:${targetReceiverId}`);
        }

        // Mark delivered when peers are connected in the room or recipient is online
        const recipientOnline = isPublicGlobal
          ? getOnlineUserCount() > 1
          : !isGroup && isUserOnline(targetReceiverId);
        const initialStatus = recipientOnline ? 'delivered' : 'sent';

        const { message: savedMsg, duplicate } = db.createMessage({
          clientMsgId,
          senderId: userId,
          receiverId: targetReceiverId,
          conversationType: isGroup ? 'group' : 'direct',
          message: check.cleanMessage,
          messageType: check.messageType,
          fileMetadata: check.fileMetadata,
          deliveryStatus: initialStatus
        });

        if (!duplicate) {
          if (isPublicGlobal) {
            io.to(PUBLIC_CHAT_ROOM).emit('message:new', savedMsg);
          } else if (isGroup) {
            io.to(`group:${targetReceiverId}`).emit('message:new', savedMsg);
          } else {
            io.to(`user:${targetReceiverId}`).emit('message:new', savedMsg);
            io.to(`user:${userId}`).emit('message:new', savedMsg);
          }
        }

        if (typeof ack === 'function') {
          ack({
            ok: true,
            message: savedMsg,
            duplicate
          });
        }
      } catch (err) {
        console.error('[Socket message:send] Error:', err);
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message || 'Failed to send message' });
        }
      }
    });

    /**
     * Client confirms a specific message was received -> upgrade status to 'delivered'.
     */
    socket.on('message:delivered', ({ messageId }) => {
      if (!messageId) return;
      const updated = db.updateMessageStatus(messageId, 'delivered');
      if (updated) {
        io.to(`user:${updated.sender_id}`).emit('message:status_update', {
          id: updated.id,
          client_msg_id: updated.client_msg_id,
          delivery_status: updated.delivery_status,
          read_at: updated.read_at,
          receiver_id: updated.receiver_id,
          conversation_type: updated.conversation_type
        });
      }
    });

    /**
     * Client opens/reads a conversation -> mark messages as 'read' and emit read receipts.
     */
    socket.on('conversation:read', ({ targetId, conversationType = 'direct' }, ack) => {
      if (!targetId) return;
      const updatedMessages = db.markConversationRead({
        readerId: userId,
        targetId,
        conversationType
      });

      if (updatedMessages.length > 0) {
        const updates = updatedMessages.map((m) => ({
          id: m.id,
          client_msg_id: m.client_msg_id,
          delivery_status: 'read',
          read_at: m.read_at,
          receiver_id: m.receiver_id,
          conversation_type: m.conversation_type
        }));

        if (conversationType === 'group') {
          io.to(`group:${targetId}`).emit('message:status_batch', { updates });
        } else {
          io.to(`user:${targetId}`).emit('message:status_batch', { updates });
          io.to(`user:${userId}`).emit('message:status_batch', { updates });
        }
      }

      if (typeof ack === 'function') {
        ack({ ok: true, count: updatedMessages.length });
      }
    });

    /**
     * Typing indicators for global public-chat, group, and 1-to-1 chats.
     */
    socket.on('typing:start', ({ targetId = PUBLIC_CHAT_ROOM, conversationType = 'group' } = {}) => {
      const currentUser = db.getUserById(userId) || socket.user;
      const eventData = {
        userId,
        username: currentUser.username,
        targetId,
        conversationType,
        isTyping: true
      };
      if (targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general') {
        socket.to(PUBLIC_CHAT_ROOM).emit('typing:update', eventData);
      } else if (conversationType === 'group') {
        socket.to(`group:${targetId}`).emit('typing:update', eventData);
      } else {
        socket.to(`user:${targetId}`).emit('typing:update', eventData);
      }
    });

    socket.on('typing:stop', ({ targetId = PUBLIC_CHAT_ROOM, conversationType = 'group' } = {}) => {
      const currentUser = db.getUserById(userId) || socket.user;
      const eventData = {
        userId,
        username: currentUser.username,
        targetId,
        conversationType,
        isTyping: false
      };
      if (targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general') {
        socket.to(PUBLIC_CHAT_ROOM).emit('typing:update', eventData);
      } else if (conversationType === 'group') {
        socket.to(`group:${targetId}`).emit('typing:update', eventData);
      } else {
        socket.to(`user:${targetId}`).emit('typing:update', eventData);
      }
    });

    /**
     * Post-reconnection synchronization request.
     */
    socket.on('sync:request', ({ sinceTimestamp } = {}, ack) => {
      try {
        const messages = db.getMessagesForUserSince({
          userId,
          sinceTimestamp: sinceTimestamp || null
        });
        const newlyDeliveredOnSync = db.markPendingMessagesDelivered(userId);
        if (newlyDeliveredOnSync.length > 0) {
          const updates = newlyDeliveredOnSync.map((m) => ({
            id: m.id,
            client_msg_id: m.client_msg_id,
            delivery_status: 'delivered',
            receiver_id: m.receiver_id,
            conversation_type: m.conversation_type
          }));
          io.emit('message:status_batch', { updates });
        }

        if (typeof ack === 'function') {
          ack({
            ok: true,
            messages,
            users: db.getAllUsers(),
            groups: db.getAllGroups(userId),
            summaries: db.getConversationSummaries(userId)
          });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message });
        }
      }
    });

    /**
     * Handle disconnection and update presence if user has no remaining open tabs.
     */
    socket.on('disconnect', () => {
      const remaining = removeSocketForUser(userId, socket.id);
      const currentOnlineCount = getOnlineUserCount();
      if (remaining === 0) {
        const offlineUser = db.setUserOnlineStatus(userId, false);
        io.emit('user:presence', {
          userId,
          is_online: false,
          last_seen: offlineUser?.last_seen || new Date().toISOString(),
          user: offlineUser,
          onlineCount: currentOnlineCount
        });
      }
      io.to(PUBLIC_CHAT_ROOM).emit('users:count', { onlineCount: currentOnlineCount });
    });
  });

  return {
    isUserOnline,
    getOnlineUserCount,
    joinUserToGroupRoom,
    userSockets
  };
}

module.exports = {
  setupSocketHandlers
};
