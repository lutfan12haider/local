const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { runMigrations } = require('./migrations');
const { encryptPayload, decryptPayload, hashToken } = require('./crypto');

const DEFAULT_DB_PATH = path.join(__dirname, 'messenger.db');
const PUBLIC_CHAT_ROOM = 'public-chat';
const DEFAULT_GROUP_ID = PUBLIC_CHAT_ROOM;

const AVATAR_COLORS = [
  '#2563eb', '#0891b2', '#059669', '#7c3aed',
  '#db2777', '#ea580c', '#4f46e5', '#0d9488'
];

function pickColorForDevice(deviceId) {
  let hash = 0;
  const str = String(deviceId || 'default');
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

class MessengerDatabase {
  constructor(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
    this.dbPath = dbPath;
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = new DatabaseSync(this.dbPath);

    // Ensure durable on-disk WAL configuration
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    runMigrations(this.db);
    if (this.getMeta('public_chat_deleted') !== 'true') {
      this.ensurePublicChatRoom();
    }
  }

  getMeta(key) {
    try {
      const row = this.db.prepare('SELECT value FROM ServerMeta WHERE key = ?').get(key);
      return row ? row.value : null;
    } catch {
      return null;
    }
  }

  setMeta(key, value) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ServerMeta (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(String(key), String(value), now);
  }

  isPublicChatDeleted() {
    return this.getMeta('public_chat_deleted') === 'true';
  }

  /**
   * Ensures the shared global chatroom ('public-chat') exists in the Groups table.
   */
  ensurePublicChatRoom({
    groupName = 'Public Local Chatroom',
    description = 'Global shared chatroom for all users connected to this local server',
    createdBy = 'system'
  } = {}) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO Groups (id, group_name, description, created_by, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(PUBLIC_CHAT_ROOM, groupName, description, createdBy, now);
    this.setMeta('public_chat_deleted', 'false');
    return this.getGroupById(PUBLIC_CHAT_ROOM);
  }

  /**
   * Creates or recreates a fresh global public chatroom ('public-chat'),
   * wiping any old public chat messages and enrolling all users.
   */
  createFreshPublicChat({
    groupName = 'Public Local Chatroom',
    description = 'Global shared chatroom for all users connected to this local server',
    createdBy = 'system'
  } = {}) {
    const cleanName = String(groupName || '').trim() || 'Public Local Chatroom';
    const cleanDesc =
      String(description || '').trim() ||
      'Global shared chatroom for all users connected to this local server';
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(`DELETE FROM Messages WHERE receiver_id IN ('public-chat', 'group-lan-general')`)
        .run();
      this.db
        .prepare(`DELETE FROM GroupMembers WHERE group_id IN ('public-chat', 'group-lan-general')`)
        .run();
      this.db
        .prepare(`DELETE FROM Groups WHERE id IN ('public-chat', 'group-lan-general')`)
        .run();

      this.db
        .prepare(
          `INSERT INTO Groups (id, group_name, description, created_by, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(PUBLIC_CHAT_ROOM, cleanName, cleanDesc, createdBy || 'system', now);

      const allUsers = this.db.prepare('SELECT id FROM Users').all();
      const insertMember = this.db.prepare(
        'INSERT OR IGNORE INTO GroupMembers (group_id, user_id, joined_at) VALUES (?, ?, ?)'
      );
      for (const u of allUsers) {
        insertMember.run(PUBLIC_CHAT_ROOM, u.id, now);
      }

      this.setMeta('public_chat_deleted', 'false');
      this.setMeta('public_chat_reset_at', now);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getGroupById(PUBLIC_CHAT_ROOM);
  }

  /**
   * Registers or updates a user by device_id, ensuring persistent identity across tab reloads.
   */
  upsertUser({ username, deviceId, avatarColor, sessionToken }) {
    const cleanUsername = String(username || '').trim();
    const cleanDeviceId = String(deviceId || '').trim();
    if (!cleanUsername || !cleanDeviceId) {
      throw new Error('Username and device_id are required');
    }

    const now = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT * FROM Users WHERE device_id = ?')
      .get(cleanDeviceId);

    const tokenHash = sessionToken ? hashToken(sessionToken) : existing?.session_token_hash || null;

    if (existing) {
      const color = avatarColor || existing.avatar_color || pickColorForDevice(cleanDeviceId);
      this.db
        .prepare(
          `UPDATE Users
           SET username = ?, avatar_color = ?, session_token_hash = COALESCE(?, session_token_hash), last_seen = ?
           WHERE id = ?`
        )
        .run(cleanUsername, color, tokenHash, now, existing.id);

      this.ensureUserInGroup(DEFAULT_GROUP_ID, existing.id);
      return this.getUserById(existing.id);
    }

    const userId = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const color = avatarColor || pickColorForDevice(cleanDeviceId);

    this.db
      .prepare(
        `INSERT INTO Users (id, username, device_id, avatar_color, session_token_hash, is_online, created_at, last_seen)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(userId, cleanUsername, cleanDeviceId, color, tokenHash, now, now);

    this.ensureUserInGroup(DEFAULT_GROUP_ID, userId);
    return this.getUserById(userId);
  }

  updateUserSessionToken(userId, sessionToken) {
    const tokenHash = hashToken(sessionToken);
    this.db
      .prepare('UPDATE Users SET session_token_hash = ?, last_seen = ? WHERE id = ?')
      .run(tokenHash, new Date().toISOString(), userId);
  }

  getUserById(userId) {
    const row = this.db
      .prepare(
        'SELECT id, username, device_id, avatar_color, is_online, created_at, last_seen FROM Users WHERE id = ?'
      )
      .get(userId);
    if (!row) return null;
    return {
      ...row,
      is_online: Boolean(row.is_online)
    };
  }

  getUserByDeviceId(deviceId) {
    const row = this.db
      .prepare(
        'SELECT id, username, device_id, avatar_color, is_online, created_at, last_seen FROM Users WHERE device_id = ?'
      )
      .get(deviceId);
    if (!row) return null;
    return {
      ...row,
      is_online: Boolean(row.is_online)
    };
  }

  updateUsername(userId, newUsername) {
    const clean = String(newUsername || '').trim();
    if (!clean) throw new Error('Username cannot be empty');
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE Users SET username = ?, last_seen = ? WHERE id = ?')
      .run(clean, now, userId);
    return this.getUserById(userId);
  }

  setUserOnlineStatus(userId, isOnline) {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE Users SET is_online = ?, last_seen = ? WHERE id = ?')
      .run(isOnline ? 1 : 0, now, userId);
    return this.getUserById(userId);
  }

  resetAllUsersOffline() {
    this.db.prepare('UPDATE Users SET is_online = 0').run();
  }

  getAllUsers() {
    const rows = this.db
      .prepare(
        'SELECT id, username, device_id, avatar_color, is_online, created_at, last_seen FROM Users ORDER BY username COLLATE NOCASE ASC'
      )
      .all();
    return rows.map((r) => ({
      ...r,
      is_online: Boolean(r.is_online)
    }));
  }

  ensureUserInGroup(groupId, userId) {
    if (!groupId || !userId) return;
    const groupExists = this.db.prepare('SELECT 1 FROM Groups WHERE id = ?').get(groupId);
    if (!groupExists) return;
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT OR IGNORE INTO GroupMembers (group_id, user_id, joined_at) VALUES (?, ?, ?)'
      )
      .run(groupId, userId, now);
  }

  /**
   * Creates a new group and adds the specified members (plus creator).
   */
  createGroup({ groupName, description = '', createdBy, memberIds = [] }) {
    const cleanName = String(groupName || '').trim();
    if (!cleanName) throw new Error('Group name is required');

    const groupId = `grp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          'INSERT INTO Groups (id, group_name, description, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(groupId, cleanName, String(description || '').trim(), createdBy || null, now);

      const uniqueMembers = new Set([...memberIds.filter(Boolean)]);
      if (createdBy) uniqueMembers.add(createdBy);

      const insertMember = this.db.prepare(
        'INSERT OR IGNORE INTO GroupMembers (group_id, user_id, joined_at) VALUES (?, ?, ?)'
      );
      for (const uid of uniqueMembers) {
        insertMember.run(groupId, uid, now);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getGroupById(groupId);
  }

  getGroupById(groupId) {
    const group = this.db
      .prepare('SELECT id, group_name, description, created_by, created_at FROM Groups WHERE id = ?')
      .get(groupId);
    if (!group) return null;

    const members = this.db
      .prepare(
        `SELECT u.id, u.username, u.avatar_color, u.is_online, u.last_seen, gm.joined_at
         FROM GroupMembers gm
         JOIN Users u ON u.id = gm.user_id
         WHERE gm.group_id = ?
         ORDER BY u.username COLLATE NOCASE ASC`
      )
      .all(groupId)
      .map((m) => ({ ...m, is_online: Boolean(m.is_online) }));

    return {
      ...group,
      members,
      member_ids: members.map((m) => m.id)
    };
  }

  getAllGroups(forUserId = null) {
    if (forUserId) {
      this.ensureUserInGroup(DEFAULT_GROUP_ID, forUserId);
    }
    const groups = this.db
      .prepare('SELECT id, group_name, description, created_by, created_at FROM Groups ORDER BY created_at ASC')
      .all();

    return groups.map((g) => this.getGroupById(g.id));
  }

  joinGroup(groupId, userId) {
    const group = this.getGroupById(groupId);
    if (!group) throw new Error('Group not found');
    this.ensureUserInGroup(groupId, userId);
    return this.getGroupById(groupId);
  }

  /**
   * Decrypts and formats a database Message row for API / Socket transmission.
   */
  formatMessageRow(row) {
    if (!row) return null;
    const decryptedText = decryptPayload(row.message, row.iv, row.auth_tag);
    let parsedFileMeta = null;
    if (row.file_metadata) {
      try {
        parsedFileMeta = JSON.parse(row.file_metadata);
      } catch {
        parsedFileMeta = null;
      }
    }
    return {
      id: row.id,
      client_msg_id: row.client_msg_id,
      sender_id: row.sender_id,
      sender_username: row.sender_username || undefined,
      sender_avatar_color: row.sender_avatar_color || undefined,
      receiver_id: row.receiver_id,
      conversation_type: row.conversation_type || 'direct',
      message: decryptedText,
      message_type: row.message_type || 'text',
      file_metadata: parsedFileMeta,
      timestamp: row.timestamp,
      delivery_status: row.delivery_status || 'sent',
      read_at: row.read_at || null,
      encrypted_at_rest: Boolean(row.iv && row.auth_tag)
    };
  }

  getMessageById(messageId) {
    const row = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE m.id = ?`
      )
      .get(messageId);
    return this.formatMessageRow(row);
  }

  getMessageByClientMsgId(clientMsgId) {
    if (!clientMsgId) return null;
    const row = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE m.client_msg_id = ?`
      )
      .get(clientMsgId);
    return this.formatMessageRow(row);
  }

  /**
   * Inserts a new message encrypted with AES-256-GCM.
   * Implements strict duplicate prevention via client_msg_id.
   */
  createMessage({
    id,
    clientMsgId,
    senderId,
    receiverId,
    conversationType = 'direct',
    message = '',
    messageType = 'text',
    fileMetadata = null,
    timestamp,
    deliveryStatus = 'sent'
  }) {
    const cleanClientMsgId = clientMsgId ? String(clientMsgId).trim() : null;

    // Duplicate prevention: if client_msg_id already exists, return existing record idempotently
    if (cleanClientMsgId) {
      const existing = this.getMessageByClientMsgId(cleanClientMsgId);
      if (existing) {
        return { message: existing, duplicate: true };
      }
    }

    const msgId = id || `msg_${crypto.randomUUID().replace(/-/g, '')}`;
    const msgTimestamp = timestamp || new Date().toISOString();
    const { ciphertext, iv, authTag } = encryptPayload(String(message ?? ''));
    const fileMetaStr = fileMetadata ? JSON.stringify(fileMetadata) : null;

    try {
      this.db
        .prepare(
          `INSERT INTO Messages (
            id, client_msg_id, sender_id, receiver_id, conversation_type,
            message, iv, auth_tag, message_type, file_metadata, timestamp, delivery_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          msgId,
          cleanClientMsgId,
          senderId,
          receiverId,
          conversationType,
          ciphertext,
          iv,
          authTag,
          messageType,
          fileMetaStr,
          msgTimestamp,
          deliveryStatus
        );
    } catch (err) {
      // Handle race condition on UNIQUE(client_msg_id)
      if (cleanClientMsgId && String(err.message).includes('UNIQUE')) {
        const existing = this.getMessageByClientMsgId(cleanClientMsgId);
        if (existing) {
          return { message: existing, duplicate: true };
        }
      }
      throw err;
    }

    return {
      message: this.getMessageById(msgId),
      duplicate: false
    };
  }

  /**
   * Fetches message history for the global public chatroom or a specific conversation.
   */
  getConversationMessages({ userId, targetId = PUBLIC_CHAT_ROOM, conversationType = 'group', limit = 200 } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 1000);
    let rows = [];

    if (!targetId || targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general') {
      rows = this.db
        .prepare(
          `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
           FROM Messages m
           LEFT JOIN Users u ON u.id = m.sender_id
           WHERE m.receiver_id IN ('public-chat', 'group-lan-general')
           ORDER BY m.timestamp ASC
           LIMIT ?`
        )
        .all(safeLimit);
    } else if (conversationType === 'group') {
      rows = this.db
        .prepare(
          `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
           FROM Messages m
           LEFT JOIN Users u ON u.id = m.sender_id
           WHERE m.conversation_type = 'group' AND m.receiver_id = ?
           ORDER BY m.timestamp ASC
           LIMIT ?`
        )
        .all(targetId, safeLimit);
    } else {
      rows = this.db
        .prepare(
          `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
           FROM Messages m
           LEFT JOIN Users u ON u.id = m.sender_id
           WHERE m.conversation_type = 'direct'
             AND ((m.sender_id = ? AND m.receiver_id = ?)
               OR (m.sender_id = ? AND m.receiver_id = ?))
           ORDER BY m.timestamp ASC
           LIMIT ?`
        )
        .all(userId, targetId, targetId, userId, safeLimit);
    }

    return rows.map((r) => this.formatMessageRow(r));
  }

  /**
   * Fetches all messages involving userId (direct or user's groups) since a given ISO timestamp.
   * Used for seamless synchronization after a network drop/reconnection.
   */
  getMessagesForUserSince({ userId, sinceTimestamp }) {
    const rows = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE (
           m.receiver_id IN ('public-chat', 'group-lan-general')
           OR m.conversation_type = 'group'
           OR (m.conversation_type = 'direct' AND (m.sender_id = ? OR m.receiver_id = ?))
         )
         AND (? IS NULL OR m.timestamp >= ?)
         ORDER BY m.timestamp ASC
         LIMIT 500`
      )
      .all(userId, userId, sinceTimestamp || null, sinceTimestamp || null);

    return rows.map((r) => this.formatMessageRow(r));
  }

  /**
   * Updates a single message delivery_status ('sent' -> 'delivered' -> 'read').
   */
  updateMessageStatus(messageId, newStatus) {
    const current = this.db
      .prepare('SELECT id, delivery_status, read_at FROM Messages WHERE id = ?')
      .get(messageId);
    if (!current) return null;

    const rank = { sent: 1, delivered: 2, read: 3 };
    if ((rank[newStatus] || 0) <= (rank[current.delivery_status] || 0)) {
      return this.getMessageById(messageId);
    }

    const readAt = newStatus === 'read' ? new Date().toISOString() : current.read_at;
    this.db
      .prepare('UPDATE Messages SET delivery_status = ?, read_at = ? WHERE id = ?')
      .run(newStatus, readAt, messageId);

    return this.getMessageById(messageId);
  }

  /**
   * Marks all 'sent' direct messages addressed to receiverId as 'delivered'.
   * Returns the list of updated messages so senders can be notified in real time.
   */
  markPendingMessagesDelivered(receiverId) {
    const pending = this.db
      .prepare(
        `SELECT id FROM Messages
         WHERE conversation_type = 'direct'
           AND receiver_id = ?
           AND delivery_status = 'sent'`
      )
      .all(receiverId);

    if (pending.length === 0) return [];

    const updateStmt = this.db.prepare(
      `UPDATE Messages SET delivery_status = 'delivered' WHERE id = ?`
    );
    const updated = [];
    for (const row of pending) {
      updateStmt.run(row.id);
      updated.push(this.getMessageById(row.id));
    }
    return updated;
  }

  /**
   * Marks all messages in a conversation as 'read' by readerId.
   * Returns updated messages so senders receive immediate read receipts.
   */
  markConversationRead({ readerId, targetId, conversationType = 'direct' }) {
    const now = new Date().toISOString();
    let toUpdate = [];

    if (conversationType === 'direct') {
      toUpdate = this.db
        .prepare(
          `SELECT id FROM Messages
           WHERE conversation_type = 'direct'
             AND sender_id = ?
             AND receiver_id = ?
             AND delivery_status != 'read'`
        )
        .all(targetId, readerId);
    } else {
      toUpdate = this.db
        .prepare(
          `SELECT id FROM Messages
           WHERE conversation_type = 'group'
             AND receiver_id = ?
             AND sender_id != ?
             AND delivery_status != 'read'`
        )
        .all(targetId, readerId);
    }

    if (toUpdate.length === 0) return [];

    const stmt = this.db.prepare(
      `UPDATE Messages SET delivery_status = 'read', read_at = ? WHERE id = ?`
    );
    const updated = [];
    for (const row of toUpdate) {
      stmt.run(now, row.id);
      updated.push(this.getMessageById(row.id));
    }
    return updated;
  }

  /**
   * Searches messages across all conversations accessible to userId.
   * Since payloads are AES-256-GCM encrypted at rest, we decrypt accessible rows in memory
   * and filter by the query substring.
   */
  searchMessages({ userId, query, targetId = null, conversationType = null }) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];

    const rows = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE (
           m.receiver_id IN ('public-chat', 'group-lan-general')
           OR m.conversation_type = 'group'
           OR (m.conversation_type = 'direct' AND (m.sender_id = ? OR m.receiver_id = ?))
         )
         ORDER BY m.timestamp DESC
         LIMIT 1000`
      )
      .all(userId, userId);

    const results = [];
    for (const row of rows) {
      if (conversationType && row.conversation_type !== conversationType) continue;
      if (targetId) {
        if (row.conversation_type === 'group' && row.receiver_id !== targetId) continue;
        if (
          row.conversation_type === 'direct' &&
          !(
            (row.sender_id === userId && row.receiver_id === targetId) ||
            (row.sender_id === targetId && row.receiver_id === userId)
          )
        ) {
          continue;
        }
      }
      const formatted = this.formatMessageRow(row);
      const textMatch = formatted.message && formatted.message.toLowerCase().includes(q);
      const fileMatch =
        formatted.file_metadata?.originalName &&
        formatted.file_metadata.originalName.toLowerCase().includes(q);

      if (textMatch || fileMatch) {
        results.push(formatted);
      }
    }

    return results;
  }

  /**
   * Returns summary metadata (last message & unread count) for all direct & group conversations of a user.
   */
  getConversationSummaries(userId) {
    const directRows = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE m.conversation_type = 'direct'
           AND (m.sender_id = ? OR m.receiver_id = ?)
         ORDER BY m.timestamp DESC`
      )
      .all(userId, userId);

    const directSummaries = {};
    for (const row of directRows) {
      const peerId = row.sender_id === userId ? row.receiver_id : row.sender_id;
      if (!directSummaries[peerId]) {
        directSummaries[peerId] = {
          peerId,
          lastMessage: this.formatMessageRow(row),
          unreadCount: 0
        };
      }
      if (row.receiver_id === userId && row.delivery_status !== 'read') {
        directSummaries[peerId].unreadCount += 1;
      }
    }

    const groupRows = this.db
      .prepare(
        `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
         FROM Messages m
         LEFT JOIN Users u ON u.id = m.sender_id
         WHERE m.conversation_type = 'group'
         ORDER BY m.timestamp DESC`
      )
      .all();

    const groupSummaries = {};
    for (const row of groupRows) {
      const gid = row.receiver_id;
      if (!groupSummaries[gid]) {
        groupSummaries[gid] = {
          groupId: gid,
          lastMessage: this.formatMessageRow(row),
          unreadCount: 0
        };
      }
      if (row.sender_id !== userId && row.delivery_status !== 'read') {
        groupSummaries[gid].unreadCount += 1;
      }
    }

    return {
      direct: directSummaries,
      groups: groupSummaries
    };
  }

  /**
   * Clears message history for a specific conversation or all conversations of the requesting user.
   */
  clearChatHistory({ userId, targetId = null, conversationType = null }) {
    if (targetId && conversationType === 'direct') {
      const info = this.db
        .prepare(
          `DELETE FROM Messages
           WHERE conversation_type = 'direct'
             AND ((sender_id = ? AND receiver_id = ?)
               OR (sender_id = ? AND receiver_id = ?))`
        )
        .run(userId, targetId, targetId, userId);
      return { deletedCount: info.changes };
    }

    if (targetId && (conversationType === 'group' || targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general')) {
      if (targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general') {
        const info = this.db
          .prepare(
            `DELETE FROM Messages
             WHERE receiver_id IN ('public-chat', 'group-lan-general')`
          )
          .run();
        return { deletedCount: info.changes };
      }
      const info = this.db
        .prepare(
          `DELETE FROM Messages
           WHERE conversation_type = 'group' AND receiver_id = ?`
        )
        .run(targetId);
      return { deletedCount: info.changes };
    }

    // Clear all direct messages involving this user
    const info = this.db
      .prepare(
        `DELETE FROM Messages
         WHERE (conversation_type = 'direct' AND (sender_id = ? OR receiver_id = ?))
            OR (conversation_type = 'group' AND sender_id = ?)`
      )
      .run(userId, userId, userId);
    return { deletedCount: info.changes };
  }

  /**
   * Deletes an entire chat (Public Chatroom, Group Chat, or Direct Chat history).
   * When deleting Public Chatroom or a Group Chat, removes the group record, members, and all messages.
   */
  deleteChat({ userId, targetId, conversationType = 'group' }) {
    if (!targetId) {
      throw new Error('targetId is required to delete a chat');
    }

    const isPublic = targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general';
    const now = new Date().toISOString();

    if (isPublic) {
      let deletedMessages = 0;
      this.db.exec('BEGIN');
      try {
        const msgInfo = this.db
          .prepare(`DELETE FROM Messages WHERE receiver_id IN ('public-chat', 'group-lan-general')`)
          .run();
        deletedMessages = msgInfo.changes;
        this.db
          .prepare(`DELETE FROM GroupMembers WHERE group_id IN ('public-chat', 'group-lan-general')`)
          .run();
        this.db
          .prepare(`DELETE FROM Groups WHERE id IN ('public-chat', 'group-lan-general')`)
          .run();
        this.setMeta('public_chat_deleted', 'true');
        this.setMeta('public_chat_reset_at', now);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }

      return {
        deletedCount: deletedMessages,
        deletedGroup: true,
        isPublic: true,
        targetId: PUBLIC_CHAT_ROOM,
        conversationType: 'group',
        resetAt: now
      };
    }

    if (conversationType === 'group') {
      let deletedMessages = 0;
      this.db.exec('BEGIN');
      try {
        const msgInfo = this.db
          .prepare(`DELETE FROM Messages WHERE conversation_type = 'group' AND receiver_id = ?`)
          .run(targetId);
        deletedMessages = msgInfo.changes;
        this.db.prepare(`DELETE FROM GroupMembers WHERE group_id = ?`).run(targetId);
        this.db.prepare(`DELETE FROM Groups WHERE id = ?`).run(targetId);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }

      return {
        deletedCount: deletedMessages,
        deletedGroup: true,
        isPublic: false,
        targetId,
        conversationType: 'group',
        resetAt: now
      };
    }

    // Direct chat deletion: delete direct messages and remove peer user if offline/requested
    const info = this.db
      .prepare(
        `DELETE FROM Messages
         WHERE conversation_type = 'direct'
           AND ((sender_id = ? AND receiver_id = ?)
             OR (sender_id = ? AND receiver_id = ?))`
      )
      .run(userId, targetId, targetId, userId);

    this.db.prepare('DELETE FROM GroupMembers WHERE user_id = ?').run(targetId);
    this.db.prepare('DELETE FROM Users WHERE id = ?').run(targetId);

    return {
      deletedCount: info.changes,
      deletedGroup: false,
      deletedUser: true,
      isPublic: false,
      targetId,
      conversationType: 'direct',
      resetAt: now
    };
  }

  deleteUser(userId) {
    if (!userId) return { deleted: false };
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('DELETE FROM Messages WHERE sender_id = ? OR receiver_id = ?')
        .run(userId, userId);
      this.db.prepare('DELETE FROM GroupMembers WHERE user_id = ?').run(userId);
      const info = this.db.prepare('DELETE FROM Users WHERE id = ?').run(userId);
      this.db.exec('COMMIT');
      return { deleted: info.changes > 0, userId };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  getSharedFilesForUser({ userId, targetId = null, conversationType = null } = {}) {
    let rows = [];
    if (targetId && conversationType === 'direct') {
      rows = this.db
        .prepare(
          `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
           FROM Messages m
           LEFT JOIN Users u ON u.id = m.sender_id
           WHERE m.file_metadata IS NOT NULL
             AND m.conversation_type = 'direct'
             AND ((m.sender_id = ? AND m.receiver_id = ?)
               OR (m.sender_id = ? AND m.receiver_id = ?))
           ORDER BY m.timestamp DESC`
        )
        .all(userId, targetId, targetId, userId);
    } else if (targetId && (conversationType === 'group' || targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general')) {
      const isPublic = targetId === PUBLIC_CHAT_ROOM || targetId === 'group-lan-general';
      rows = isPublic
        ? this.db
            .prepare(
              `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
               FROM Messages m
               LEFT JOIN Users u ON u.id = m.sender_id
               WHERE m.file_metadata IS NOT NULL
                 AND m.receiver_id IN ('public-chat', 'group-lan-general')
               ORDER BY m.timestamp DESC`
            )
            .all()
        : this.db
            .prepare(
              `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
               FROM Messages m
               LEFT JOIN Users u ON u.id = m.sender_id
               WHERE m.file_metadata IS NOT NULL
                 AND m.conversation_type = 'group'
                 AND m.receiver_id = ?
               ORDER BY m.timestamp DESC`
            )
            .all(targetId);
    } else {
      rows = this.db
        .prepare(
          `SELECT m.*, u.username AS sender_username, u.avatar_color AS sender_avatar_color
           FROM Messages m
           LEFT JOIN Users u ON u.id = m.sender_id
           WHERE m.file_metadata IS NOT NULL
             AND (
               m.receiver_id IN ('public-chat', 'group-lan-general')
               OR m.conversation_type = 'group'
               OR (m.conversation_type = 'direct' AND (m.sender_id = ? OR m.receiver_id = ?))
             )
           ORDER BY m.timestamp DESC`
        )
        .all(userId, userId);
    }

    return rows.map((r) => this.formatMessageRow(r)).filter((m) => m && m.file_metadata);
  }

  getPrivateDirectFilenamesNotForUser(userId) {
    const rows = this.db
      .prepare(
        `SELECT file_metadata FROM Messages
         WHERE file_metadata IS NOT NULL
           AND conversation_type = 'direct'
           AND sender_id != ?
           AND receiver_id != ?`
      )
      .all(userId, userId);
    const blocked = new Set();
    for (const row of rows) {
      try {
        const meta = JSON.parse(row.file_metadata);
        if (meta?.filename) blocked.add(meta.filename);
      } catch {
        // ignore malformed metadata
      }
    }
    return blocked;
  }

  getStats() {
    const userCount = this.db.prepare('SELECT COUNT(*) as c FROM Users').get().c;
    const messageCount = this.db.prepare('SELECT COUNT(*) as c FROM Messages').get().c;
    const groupCount = this.db.prepare('SELECT COUNT(*) as c FROM Groups').get().c;
    return {
      dbPath: this.dbPath,
      userCount,
      messageCount,
      groupCount,
      encryption: 'AES-256-GCM'
    };
  }

  close() {
    if (this.db) {
      this.db.close();
    }
  }
}

module.exports = {
  MessengerDatabase,
  DEFAULT_GROUP_ID,
  PUBLIC_CHAT_ROOM
};
