const express = require('express');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { createSessionToken, SERVER_ID } = require('../database/crypto');
const { getLocalNetworkInterfaces, getMdnsHostname } = require('../sockets/udpDiscovery');
const { createZipBuffer } = require('../utils/zip');
const {
  validateUsername,
  validateMessageInput,
  createAuthMiddleware,
  uploadMiddleware,
  classifyUploadedFile,
  UPLOADS_DIR
} = require('../middleware/auth');

function createApiRouter({ db, io, udpService, socketManager, serverConfig }) {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(db);

  /**
   * Public health & LAN diagnostics endpoint.
   * Used by clients to verify direct LAN reachability, detect Wi-Fi Client Isolation,
   * and discover the host's LAN IP addresses.
   */
  router.get('/health', (_req, res) => {
    const interfaces = getLocalNetworkInterfaces();
    const addresses = interfaces.map((i) => i.address);
    const stats = db.getStats();
    const mdnsHost = getMdnsHostname();

    res.json({
      ok: true,
      app: 'OfflineLANMessenger',
      version: '1.0.0',
      serverId: SERVER_ID,
      serverName: serverConfig.serverName || `${os.hostname()} LAN Hub`,
      hostname: os.hostname(),
      mdnsHost,
      mdnsUrl: `http://${mdnsHost}:${serverConfig.port}`,
      port: serverConfig.port,
      udpDiscoveryPort: udpService?.udpPort || 41234,
      addresses: addresses.length > 0 ? addresses : ['127.0.0.1'],
      interfaces,
      requiresPasscode: Boolean(serverConfig.passcode),
      encryption: stats.encryption,
      onlineCount: socketManager ? socketManager.getOnlineUserCount() : 0,
      stats: {
        users: stats.userCount,
        messages: stats.messageCount,
        groups: stats.groupCount
      },
      timestamp: new Date().toISOString()
    });
  });

  /**
   * Triggers a live UDP broadcast discovery scan across the local network
   * and returns all discovered Offline LAN Messenger servers.
   */
  router.get('/discovery/servers', async (_req, res) => {
    try {
      const servers = udpService ? await udpService.scanLanServers(350) : [];
      const interfaces = getLocalNetworkInterfaces();
      res.json({
        ok: true,
        servers,
        localInterfaces: interfaces,
        udpPort: udpService?.udpPort || 41234,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: 'UDP discovery scan failed',
        details: err.message
      });
    }
  });

  /**
   * Creates or resumes a local user session without requiring internet access.
   */
  router.post('/auth/session', (req, res) => {
    try {
      const { username, deviceId, avatarColor, passcode } = req.body || {};

      if (serverConfig.passcode && passcode !== serverConfig.passcode) {
        return res.status(403).json({
          error: 'Invalid LAN session passcode.',
          code: 'INVALID_PASSCODE'
        });
      }

      const resolvedRawName =
        username === undefined || username === null || String(username).trim() === ''
          ? 'Anonymous'
          : username;
      const usernameCheck = validateUsername(resolvedRawName);
      if (!usernameCheck.valid) {
        return res.status(400).json({ error: usernameCheck.error });
      }

      const cleanDeviceId = String(deviceId || '').trim();
      if (!cleanDeviceId || cleanDeviceId.length < 6 || cleanDeviceId.length > 128) {
        return res.status(400).json({ error: 'A valid unique device_id is required.' });
      }

      const user = db.upsertUser({
        username: usernameCheck.username,
        deviceId: cleanDeviceId,
        avatarColor
      });

      const sessionToken = createSessionToken(user.id, user.device_id);
      db.updateUserSessionToken(user.id, sessionToken);

      // Broadcast to existing LAN peers that a user joined or updated profile
      const updatedUser = db.getUserById(user.id);
      io.emit('user:updated', updatedUser);
      const pubGroup = db.getGroupById('public-chat');
      if (pubGroup) {
        io.emit('group:updated', pubGroup);
      }

      const interfaces = getLocalNetworkInterfaces();
      const mdnsHost = getMdnsHostname();
      res.json({
        ok: true,
        user: updatedUser,
        sessionToken,
        users: db.getAllUsers(),
        groups: db.getAllGroups(updatedUser.id),
        summaries: db.getConversationSummaries(updatedUser.id),
        publicChatDeleted: db.isPublicChatDeleted(),
        serverInfo: {
          serverId: SERVER_ID,
          serverName: serverConfig.serverName || `${os.hostname()} LAN Hub`,
          hostname: os.hostname(),
          mdnsHost,
          mdnsUrl: `http://${mdnsHost}:${serverConfig.port}`,
          port: serverConfig.port,
          addresses: interfaces.map((i) => i.address),
          encryption: 'AES-256-GCM'
        }
      });
    } catch (err) {
      console.error('[API /auth/session] Error:', err);
      res.status(500).json({ error: err.message || 'Failed to initialize session' });
    }
  });

  /**
   * Returns current bootstrap data for an already authenticated session.
   */
  router.get('/bootstrap', requireAuth, (req, res) => {
    const interfaces = getLocalNetworkInterfaces();
    const mdnsHost = getMdnsHostname();
    res.json({
      ok: true,
      user: req.user,
      users: db.getAllUsers(),
      groups: db.getAllGroups(req.user.id),
      summaries: db.getConversationSummaries(req.user.id),
      publicChatDeleted: db.isPublicChatDeleted(),
      serverInfo: {
        serverId: SERVER_ID,
        serverName: serverConfig.serverName || `${os.hostname()} LAN Hub`,
        hostname: os.hostname(),
        mdnsHost,
        mdnsUrl: `http://${mdnsHost}:${serverConfig.port}`,
        port: serverConfig.port,
        addresses: interfaces.map((i) => i.address),
        encryption: 'AES-256-GCM'
      }
    });
  });

  /**
   * Updates current user's username.
   */
  router.put('/users/me', requireAuth, (req, res) => {
    try {
      const check = validateUsername(req.body?.username);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      const updated = db.updateUsername(req.user.id, check.username);
      io.emit('user:updated', updated);
      res.json({ ok: true, user: updated });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Deletes current user's profile and session from the server.
   */
  router.delete('/users/me', requireAuth, (req, res) => {
    try {
      const userId = req.user.id;
      const result = db.deleteUser(userId);
      io.emit('user:deleted', { userId });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  router.get('/users', requireAuth, (_req, res) => {
    res.json({
      ok: true,
      users: db.getAllUsers()
    });
  });

  /**
   * Lists all groups on the LAN server.
   */
  router.get('/groups', requireAuth, (req, res) => {
    res.json({
      ok: true,
      groups: db.getAllGroups(req.user.id)
    });
  });

  /**
   * Creates a new group conversation.
   */
  router.post('/groups', requireAuth, (req, res) => {
    try {
      const { groupName, description, memberIds } = req.body || {};
      const cleanName = String(groupName || '').trim();
      if (cleanName.length < 2 || cleanName.length > 50) {
        return res.status(400).json({
          error: 'Group name must be between 2 and 50 characters.'
        });
      }

      const group = db.createGroup({
        groupName: cleanName,
        description: String(description || '').trim().slice(0, 200),
        createdBy: req.user.id,
        memberIds: Array.isArray(memberIds) ? memberIds : []
      });

      // Subscribe online group members' sockets to the new group room
      if (socketManager) {
        for (const memberId of group.member_ids) {
          socketManager.joinUserToGroupRoom(memberId, group.id);
        }
      }

      io.emit('group:created', group);
      res.status(201).json({ ok: true, group });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Joins an existing LAN group.
   */
  router.post('/groups/:groupId/join', requireAuth, (req, res) => {
    try {
      const group = db.joinGroup(req.params.groupId, req.user.id);
      if (socketManager) {
        socketManager.joinUserToGroupRoom(req.user.id, group.id);
      }
      io.emit('group:updated', group);
      res.json({ ok: true, group });
    } catch (err) {
      res.status(404).json({ error: err.message });
    }
  });

  /**
   * Fetches message history for the global public chatroom (default) or a specific conversation.
   */
  router.get('/messages', requireAuth, (req, res) => {
    try {
      const { targetId = 'public-chat', conversationType = 'group', limit = 300 } = req.query;
      const messages = db.getConversationMessages({
        userId: req.user.id,
        targetId: String(targetId || 'public-chat'),
        conversationType:
          targetId === 'public-chat' || conversationType === 'group' ? 'group' : 'direct',
        limit: Number(limit) || 300
      });
      res.json({
        ok: true,
        room: targetId || 'public-chat',
        messages,
        onlineCount: socketManager ? socketManager.getOnlineUserCount() : 0
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Fetches delta messages since a given timestamp (for post-reconnection synchronization).
   */
  router.get('/messages/sync', requireAuth, (req, res) => {
    try {
      const { since } = req.query;
      const messages = db.getMessagesForUserSince({
        userId: req.user.id,
        sinceTimestamp: since ? String(since) : null
      });
      res.json({
        ok: true,
        messages,
        users: db.getAllUsers(),
        groups: db.getAllGroups(req.user.id),
        summaries: db.getConversationSummaries(req.user.id)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Searches messages across all or a specific conversation.
   */
  router.get('/messages/search', requireAuth, (req, res) => {
    try {
      const { q, targetId, conversationType } = req.query;
      const results = db.searchMessages({
        userId: req.user.id,
        query: q || '',
        targetId: targetId || null,
        conversationType: conversationType || null
      });
      res.json({ ok: true, results });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Sends a message via HTTP REST (defaults to global 'public-chat' room).
   */
  router.post('/messages', requireAuth, (req, res) => {
    try {
      const {
        clientMsgId,
        receiverId = 'public-chat',
        conversationType = 'group',
        message,
        messageType = 'text',
        fileMetadata = null
      } = req.body || {};

      const check = validateMessageInput({
        message,
        messageType,
        receiverId,
        fileMetadata
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }

      const targetReceiverId = check.receiverId || 'public-chat';
      const isPublicGlobal =
        targetReceiverId === 'public-chat' || targetReceiverId === 'group-lan-general';
      const isGroup = isPublicGlobal || conversationType === 'group';

      const isRecipientOnline = isPublicGlobal
        ? socketManager && socketManager.getOnlineUserCount() > 1
        : !isGroup && socketManager && socketManager.isUserOnline(targetReceiverId);

      const initialStatus = isRecipientOnline ? 'delivered' : 'sent';

      const { message: savedMsg, duplicate } = db.createMessage({
        clientMsgId,
        senderId: req.user.id,
        receiverId: targetReceiverId,
        conversationType: isGroup ? 'group' : 'direct',
        message: check.cleanMessage,
        messageType: check.messageType,
        fileMetadata: check.fileMetadata,
        deliveryStatus: initialStatus
      });

      if (!duplicate) {
        if (isPublicGlobal) {
          io.to('public-chat').emit('message:new', savedMsg);
        } else if (isGroup) {
          io.to(`group:${targetReceiverId}`).emit('message:new', savedMsg);
        } else {
          io.to(`user:${targetReceiverId}`).emit('message:new', savedMsg);
          io.to(`user:${req.user.id}`).emit('message:new', savedMsg);
        }
      }

      res.status(duplicate ? 200 : 201).json({
        ok: true,
        message: savedMsg,
        duplicate
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Uploads an image or document over the local network.
   */
  router.post('/uploads', requireAuth, (req, res) => {
    uploadMiddleware.single('file')(req, res, (err) => {
      if (err) {
        return res.status(400).json({
          error: err.message || 'File upload failed.'
        });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'No file provided.' });
      }

      const messageType = classifyUploadedFile(req.file);
      const fileMetadata = {
        url: `/uploads/${req.file.filename}`,
        filename: req.file.filename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size
      };

      res.status(201).json({
        ok: true,
        messageType,
        fileMetadata
      });
    });
  });

  /**
   * Helper that gathers all accessible uploaded files for the current user.
   */
  function collectAccessibleFiles(userId, { targetId = null, conversationType = null } = {}) {
    const fileMessages = db.getSharedFilesForUser({
      userId,
      targetId: targetId || null,
      conversationType: conversationType || null
    });

    const seenFilenames = new Set();
    const collected = [];

    for (const msg of fileMessages) {
      const meta = msg.file_metadata;
      if (!meta || !meta.filename) continue;
      const safeFilename = path.basename(String(meta.filename));
      if (seenFilenames.has(safeFilename)) continue;
      const diskPath = path.join(UPLOADS_DIR, safeFilename);
      if (!fs.existsSync(diskPath)) continue;

      let stat;
      try {
        stat = fs.statSync(diskPath);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }

      seenFilenames.add(safeFilename);
      collected.push({
        id: msg.id,
        filename: safeFilename,
        originalName: meta.originalName || safeFilename,
        mimeType: meta.mimeType || 'application/octet-stream',
        size: stat.size,
        url: meta.url || `/uploads/${safeFilename}`,
        messageType: msg.message_type || 'document',
        senderId: msg.sender_id,
        senderUsername: msg.sender_username || 'Peer',
        conversationType: msg.conversation_type,
        receiverId: msg.receiver_id,
        timestamp: msg.timestamp || stat.mtime.toISOString(),
        diskPath,
        mtime: stat.mtime
      });
    }

    // When requesting ALL files (no specific conversation filter), also include
    // any non-private files present directly in UPLOADS_DIR.
    if (!targetId && fs.existsSync(UPLOADS_DIR)) {
      const privateBlocked = db.getPrivateDirectFilenamesNotForUser(userId);
      let diskEntries = [];
      try {
        diskEntries = fs.readdirSync(UPLOADS_DIR);
      } catch {
        diskEntries = [];
      }
      for (const name of diskEntries) {
        if (seenFilenames.has(name) || privateBlocked.has(name)) continue;
        const diskPath = path.join(UPLOADS_DIR, name);
        let stat;
        try {
          stat = fs.statSync(diskPath);
          if (!stat.isFile()) continue;
        } catch {
          continue;
        }
        seenFilenames.add(name);
        const ext = path.extname(name).toLowerCase();
        const isImg = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(ext);
        collected.push({
          id: `disk_${name}`,
          filename: name,
          originalName: name,
          mimeType: isImg ? `image/${ext.slice(1) || 'png'}` : 'application/octet-stream',
          size: stat.size,
          url: `/uploads/${name}`,
          messageType: isImg ? 'image' : 'document',
          senderId: null,
          senderUsername: 'Workspace',
          conversationType: 'group',
          receiverId: 'public-chat',
          timestamp: stat.mtime.toISOString(),
          diskPath,
          mtime: stat.mtime
        });
      }
    }

    return collected;
  }

  /**
   * Lists all shared files accessible to the authenticated user.
   */
  router.get('/files', requireAuth, (req, res) => {
    try {
      const { targetId, conversationType } = req.query || {};
      const files = collectAccessibleFiles(req.user.id, {
        targetId: targetId ? String(targetId) : null,
        conversationType: conversationType ? String(conversationType) : null
      }).map(({ diskPath, mtime, ...publicFile }) => publicFile);

      res.json({
        ok: true,
        count: files.length,
        files
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to list shared files.' });
    }
  });

  /**
   * Bundles and downloads ALL accessible uploaded files as a single ZIP archive.
   * Triggered by Ctrl+D in the VS Code-styled frontend or via the Download All button.
   */
  router.get('/files/download-all', requireAuth, (req, res) => {
    try {
      const { targetId, conversationType } = req.query || {};
      const files = collectAccessibleFiles(req.user.id, {
        targetId: targetId ? String(targetId) : null,
        conversationType: conversationType ? String(conversationType) : null
      });

      if (files.length === 0) {
        return res.status(404).json({
          ok: false,
          code: 'NO_FILES',
          error: 'No shared files found to download.'
        });
      }

      const zipEntries = files.map((file) => ({
        name: file.originalName || file.filename,
        data: fs.readFileSync(file.diskPath),
        mtime: file.mtime
      }));

      const zipBuffer = createZipBuffer(zipEntries);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const archiveName = `pulselan-all-files-${stamp}.zip`;

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${archiveName}"`);
      res.setHeader('X-Files-Count', String(files.length));
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      console.error('[API /files/download-all] Error:', err);
      res.status(500).json({ error: err.message || 'Failed to package files for download.' });
    }
  });

  /**
   * Clears message history for a specific conversation or user's conversations.
   */
  router.delete('/messages/history', requireAuth, (req, res) => {
    try {
      const { targetId, conversationType } = req.body || req.query || {};
      const result = db.clearChatHistory({
        userId: req.user.id,
        targetId: targetId || null,
        conversationType: conversationType || null
      });

      io.to(`user:${req.user.id}`).emit('history:cleared', {
        userId: req.user.id,
        targetId: targetId || null,
        conversationType: conversationType || null
      });
      if (targetId && conversationType === 'direct') {
        io.to(`user:${targetId}`).emit('history:cleared', {
          userId: req.user.id,
          targetId: req.user.id,
          conversationType: 'direct'
        });
      } else if (targetId && (conversationType === 'group' || targetId === 'public-chat' || targetId === 'group-lan-general')) {
        if (targetId === 'public-chat' || targetId === 'group-lan-general') {
          io.emit('history:cleared', {
            userId: req.user.id,
            targetId: 'public-chat',
            conversationType: 'group'
          });
        } else {
          io.to(`group:${targetId}`).emit('history:cleared', {
            userId: req.user.id,
            targetId,
            conversationType: 'group'
          });
        }
      }

      res.json({
        ok: true,
        deletedCount: result.deletedCount
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Creates or recreates a fresh Public Local Chatroom ('public-chat').
   */
  router.post('/chats/public', requireAuth, (req, res) => {
    try {
      const { groupName, description } = req.body || {};
      const cleanName = String(groupName || '').trim() || 'Public Local Chatroom';
      const cleanDesc =
        String(description || '').trim() ||
        'Global shared chatroom for all users connected to this local server';

      const group = db.createFreshPublicChat({
        groupName: cleanName.slice(0, 50),
        description: cleanDesc.slice(0, 200),
        createdBy: req.user.id
      });

      if (socketManager && group) {
        for (const memberId of group.member_ids || []) {
          socketManager.joinUserToGroupRoom(memberId, 'public-chat');
        }
      }

      io.emit('history:cleared', {
        userId: req.user.id,
        targetId: 'public-chat',
        conversationType: 'group'
      });
      io.emit('chat:public_created', { group });
      io.emit('group:created', group);

      res.status(201).json({
        ok: true,
        group
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * Deletes a chat (Public Chatroom, Group Chat, or Direct Chat).
   */
  router.delete('/chats', requireAuth, (req, res) => {
    try {
      const { targetId, conversationType = 'group' } = {
        ...(req.query || {}),
        ...(req.body || {})
      };
      if (!targetId) {
        return res.status(400).json({ error: 'targetId is required to delete a chat.' });
      }

      const result = db.deleteChat({
        userId: req.user.id,
        targetId: String(targetId),
        conversationType: String(conversationType || 'group')
      });

      if (result.isPublic || result.conversationType === 'group') {
        io.emit('history:cleared', {
          userId: req.user.id,
          targetId: result.targetId,
          conversationType: 'group'
        });
        io.emit('chat:deleted', {
          userId: req.user.id,
          targetId: result.targetId,
          conversationType: 'group',
          isPublic: result.isPublic,
          deletedGroup: result.deletedGroup,
          resetAt: result.resetAt
        });
      } else {
        io.emit('user:deleted', { userId: result.targetId });
        io.to(`user:${req.user.id}`).emit('history:cleared', {
          userId: req.user.id,
          targetId: result.targetId,
          conversationType: 'direct'
        });
        io.to(`user:${req.user.id}`).emit('chat:deleted', {
          userId: req.user.id,
          targetId: result.targetId,
          conversationType: 'direct',
          isPublic: false,
          deletedGroup: false,
          deletedUser: true,
          resetAt: result.resetAt
        });
      }

      res.json({
        ok: true,
        ...result
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = {
  createApiRouter
};
