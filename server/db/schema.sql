-- Nexora Database Schema
-- SQLite with foreign keys enabled

PRAGMA foreign_keys = ON;

-- ============================================================
-- USERS & AUTH
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id            INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  first_name         TEXT NOT NULL,
  last_name          TEXT,
  bio                TEXT,
  birthday           TEXT, -- YYYY-MM-DD
  avatar_path        TEXT,
  personal_channel_id INTEGER, -- FK to conversations later
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id             TEXT PRIMARY KEY, -- uuid
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash     TEXT NOT NULL,
  device_name    TEXT,
  user_agent     TEXT,
  ip_address     TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  last_activity  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at     TEXT NOT NULL,
  revoked        INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS privacy_settings (
  user_id         INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen       TEXT NOT NULL DEFAULT 'everybody' CHECK(last_seen IN ('everybody','nobody')),
  profile         TEXT NOT NULL DEFAULT 'everybody' CHECK(profile IN ('everybody','nobody')),
  bio             TEXT NOT NULL DEFAULT 'everybody' CHECK(bio IN ('everybody','nobody')),
  birthday        TEXT NOT NULL DEFAULT 'everybody' CHECK(birthday IN ('everybody','nobody')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id != blocked_id)
);

-- ============================================================
-- GLOBAL USERNAME NAMESPACE
-- ============================================================

CREATE TABLE IF NOT EXISTS usernames (
  username     TEXT PRIMARY KEY COLLATE NOCASE,
  entity_type  TEXT NOT NULL CHECK(entity_type IN ('user','group','channel')),
  entity_id    INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_usernames_entity ON usernames(entity_type, entity_id);

-- ============================================================
-- CONVERSATIONS (private, group, channel, saved)
-- ============================================================

CREATE TABLE IF NOT EXISTS conversations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  type          TEXT NOT NULL CHECK(type IN ('private','group','channel','saved')),
  title         TEXT, -- for groups/channels
  username      TEXT COLLATE NOCASE, -- public username if any
  bio           TEXT,
  avatar_path   TEXT,
  is_public     INTEGER NOT NULL DEFAULT 0,
  owner_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_conversations_type ON conversations(type);
CREATE INDEX IF NOT EXISTS idx_conversations_username ON conversations(username);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role             TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','member')),
  custom_title     TEXT,
  joined_at        TEXT NOT NULL DEFAULT (datetime('now')),
  muted_until      TEXT,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_members_user ON conversation_members(user_id);

-- ============================================================
-- INVITATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS invitations (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  token            TEXT NOT NULL UNIQUE,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  max_uses         INTEGER,
  uses_count       INTEGER NOT NULL DEFAULT 0,
  expires_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  revoked          INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_invitations_token ON invitations(token);

-- ============================================================
-- ADMINISTRATOR PERMISSIONS (for groups & channels)
-- ============================================================

CREATE TABLE IF NOT EXISTS admin_permissions (
  conversation_id  INTEGER NOT NULL,
  user_id          INTEGER NOT NULL,
  can_change_info  INTEGER NOT NULL DEFAULT 0,
  can_delete_messages INTEGER NOT NULL DEFAULT 0,
  can_ban_users    INTEGER NOT NULL DEFAULT 0,
  can_invite_users INTEGER NOT NULL DEFAULT 1,
  can_pin_messages INTEGER NOT NULL DEFAULT 0,
  can_manage_admins INTEGER NOT NULL DEFAULT 0,
  can_post_messages INTEGER NOT NULL DEFAULT 1, -- especially for channels
  PRIMARY KEY (conversation_id, user_id),
  FOREIGN KEY (conversation_id, user_id) REFERENCES conversation_members(conversation_id, user_id) ON DELETE CASCADE
);

-- ============================================================
-- MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS messages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id  INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reply_to_id      INTEGER REFERENCES messages(id) ON DELETE SET NULL,
  content          TEXT,
  content_type     TEXT NOT NULL DEFAULT 'text' CHECK(content_type IN ('text','image','video','audio','voice','file','system')),
  status           TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sending','sent','delivered','read')),
  is_deleted       INTEGER NOT NULL DEFAULT 0,
  deleted_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id);

CREATE TABLE IF NOT EXISTS message_attachments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id    INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  file_path     TEXT NOT NULL,
  original_name TEXT,
  mime_type     TEXT,
  size_bytes    INTEGER,
  width         INTEGER,
  height        INTEGER,
  duration      REAL, -- for audio/video
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_reads (
  message_id   INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at      TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (message_id, user_id)
);

-- ============================================================
-- USER PREFERENCES & CHAT BACKGROUNDS
-- ============================================================

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id              INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  chat_background      TEXT DEFAULT 'default', -- 'default' or path
  theme                TEXT DEFAULT 'dark',
  language             TEXT DEFAULT 'en',
  notifications_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- NOTIFICATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS notifications (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT,
  data_json     TEXT,
  is_read       INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);

-- ============================================================
-- MIGRATION TRACKING
-- ============================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
