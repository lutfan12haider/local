/**
 * SQLite Database Migrations for Offline LAN Messenger
 * Ensures schema upgrades and persistence on disk across restarts.
 */

const MIGRATIONS = [
  {
    version: 1,
    name: '001_initial_schema',
    up: `
      CREATE TABLE IF NOT EXISTS Users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        device_id TEXT NOT NULL UNIQUE,
        avatar_color TEXT DEFAULT '#2563eb',
        session_token_hash TEXT,
        is_online INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        last_seen TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS Messages (
        id TEXT PRIMARY KEY,
        client_msg_id TEXT UNIQUE,
        sender_id TEXT NOT NULL,
        receiver_id TEXT NOT NULL,
        conversation_type TEXT NOT NULL DEFAULT 'direct',
        message TEXT NOT NULL,
        iv TEXT,
        auth_tag TEXT,
        message_type TEXT NOT NULL DEFAULT 'text',
        file_metadata TEXT,
        timestamp TEXT NOT NULL,
        delivery_status TEXT NOT NULL DEFAULT 'sent',
        read_at TEXT
      );

      CREATE TABLE IF NOT EXISTS Groups (
        id TEXT PRIMARY KEY,
        group_name TEXT NOT NULL,
        description TEXT DEFAULT '',
        created_by TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS GroupMembers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        joined_at TEXT NOT NULL,
        UNIQUE(group_id, user_id),
        FOREIGN KEY (group_id) REFERENCES Groups(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
      );
    `
  },
  {
    version: 2,
    name: '002_indexes_and_default_group',
    up: `
      CREATE INDEX IF NOT EXISTS idx_messages_sender_receiver_time
        ON Messages(sender_id, receiver_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_messages_receiver_status
        ON Messages(receiver_id, delivery_status);
      CREATE INDEX IF NOT EXISTS idx_messages_timestamp
        ON Messages(timestamp);
      CREATE INDEX IF NOT EXISTS idx_group_members_group
        ON GroupMembers(group_id);
      CREATE INDEX IF NOT EXISTS idx_group_members_user
        ON GroupMembers(user_id);
      CREATE INDEX IF NOT EXISTS idx_users_device_id
        ON Users(device_id);

      INSERT OR IGNORE INTO Groups (id, group_name, description, created_by, created_at)
      VALUES (
        'group-lan-general',
        'General LAN Lobby',
        'Default shared channel for all devices connected to this local network',
        'system',
        datetime('now')
      );
    `
  },
  {
    version: 3,
    name: '003_server_meta_table',
    up: `
      CREATE TABLE IF NOT EXISTS ServerMeta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `
  }
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations ORDER BY version ASC').all();
  const appliedVersions = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (!appliedVersions.has(migration.version)) {
      db.exec('BEGIN');
      try {
        db.exec(migration.up);
        db.prepare(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
        ).run(migration.version, migration.name, new Date().toISOString());
        db.exec('COMMIT');
        console.log(`[Database] Applied migration v${migration.version}: ${migration.name}`);
      } catch (err) {
        db.exec('ROLLBACK');
        console.error(`[Database] Failed migration v${migration.version}:`, err);
        throw err;
      }
    }
  }
}

module.exports = {
  runMigrations,
  MIGRATIONS
};
