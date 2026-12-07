-- Non-destructive: banner, pin, per-user message hide

-- banner_path on profiles (ignore error if exists)
-- SQLite has no IF NOT EXISTS for columns; migration runner records success once.

CREATE TABLE IF NOT EXISTS message_deletions (
  message_id INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_deletions_user ON message_deletions(user_id);
