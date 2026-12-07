'use strict';

const { getDb } = require('./database');

function columnExists(table, column) {
  const db = getDb();
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return rows.some(r => r.name === column);
}

function ensureColumns() {
  const db = getDb();

  if (!columnExists('user_profiles', 'banner_path')) {
    db.exec('ALTER TABLE user_profiles ADD COLUMN banner_path TEXT');
    console.log('Added user_profiles.banner_path');
  }

  if (!columnExists('messages', 'is_pinned')) {
    db.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
    console.log('Added messages.is_pinned');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS message_deletions (
      message_id INTEGER NOT NULL,
      user_id    INTEGER NOT NULL,
      deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (message_id, user_id)
    )
  `);
}

module.exports = { ensureColumns };
