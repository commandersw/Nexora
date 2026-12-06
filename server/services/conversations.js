'use strict';

const { getDb } = require('../db/database');
const { normalizeUsername, isValidUsername } = require('../utils/crypto');

/**
 * Get or create a private conversation between two users.
 */
function getOrCreatePrivateConversation(userId1, userId2) {
  if (userId1 === userId2) {
    throw new Error('Cannot create private chat with yourself');
  }

  const db = getDb();
  const a = Math.min(userId1, userId2);
  const b = Math.max(userId1, userId2);

  // Look for existing private conversation between these two users
  const existing = db.prepare(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
    JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
    WHERE c.type = 'private'
    LIMIT 1
  `).get(a, b);

  if (existing) return existing.id;

  // Create new private conversation
  const result = db.transaction(() => {
    const conv = db.prepare(`
      INSERT INTO conversations (type, owner_id) VALUES ('private', ?)
    `).run(userId1);

    const convId = conv.lastInsertRowid;

    db.prepare(`
      INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')
    `).run(convId, userId1);

    db.prepare(`
      INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')
    `).run(convId, userId2);

    return convId;
  })();

  return result;
}

/**
 * Get the Saved Messages conversation for a user.
 */
function getSavedMessagesConversation(userId) {
  const db = getDb();
  const row = db.prepare(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members m ON m.conversation_id = c.id
    WHERE c.type = 'saved' AND m.user_id = ?
    LIMIT 1
  `).get(userId);

  if (row) return row.id;

  // Should already exist from registration, but create if missing
  const result = db.transaction(() => {
    const conv = db.prepare(`
      INSERT INTO conversations (type, title, owner_id) VALUES ('saved', 'Saved Messages', ?)
    `).run(userId);
    const convId = conv.lastInsertRowid;
    db.prepare(`
      INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'owner')
    `).run(convId, userId);
    return convId;
  })();

  return result;
}

/**
 * List conversations for a user (chat list).
 */
function listConversations(userId) {
  const db = getDb();

  const rows = db.prepare(`
    SELECT
      c.id,
      c.type,
      c.title,
      c.username,
      c.avatar_path,
      c.is_public,
      c.updated_at,
      (
        SELECT content FROM messages m
        WHERE m.conversation_id = c.id AND m.is_deleted = 0
        ORDER BY m.created_at DESC LIMIT 1
      ) AS last_message,
      (
        SELECT created_at FROM messages m
        WHERE m.conversation_id = c.id AND m.is_deleted = 0
        ORDER BY m.created_at DESC LIMIT 1
      ) AS last_message_at,
      (
        SELECT COUNT(*) FROM messages m
        WHERE m.conversation_id = c.id
          AND m.is_deleted = 0
          AND m.sender_id != ?
          AND m.id NOT IN (
            SELECT message_id FROM message_reads WHERE user_id = ?
          )
      ) AS unread_count
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
    ORDER BY COALESCE(last_message_at, c.updated_at) DESC
  `).all(userId, userId, userId);

  // Enrich private chats with the other user's info
  return rows.map(row => {
    if (row.type === 'private') {
      const other = db.prepare(`
        SELECT u.id, u.username, p.first_name, p.last_name, p.avatar_path
        FROM conversation_members cm
        JOIN users u ON u.id = cm.user_id
        JOIN user_profiles p ON p.user_id = u.id
        WHERE cm.conversation_id = ? AND cm.user_id != ?
        LIMIT 1
      `).get(row.id, userId);

      if (other) {
        row.title = other.first_name + (other.last_name ? ' ' + other.last_name : '');
        row.other_user = {
          id: other.id,
          username: other.username,
          first_name: other.first_name,
          last_name: other.last_name,
          avatar_path: other.avatar_path
        };
        row.avatar_path = other.avatar_path;
      }
    } else if (row.type === 'saved') {
      row.title = 'Saved Messages';
    }
    return row;
  });
}

/**
 * Get conversation details if user is a member.
 */
function getConversation(conversationId, userId) {
  const db = getDb();
  const membership = db.prepare(`
    SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, userId);

  if (!membership) return null;

  const conv = db.prepare(`
    SELECT id, type, title, username, bio, avatar_path, is_public, owner_id, created_at, updated_at
    FROM conversations WHERE id = ?
  `).get(conversationId);

  if (!conv) return null;

  if (conv.type === 'private') {
    const other = db.prepare(`
      SELECT u.id, u.username, p.first_name, p.last_name, p.avatar_path, p.bio
      FROM conversation_members cm
      JOIN users u ON u.id = cm.user_id
      JOIN user_profiles p ON p.user_id = u.id
      WHERE cm.conversation_id = ? AND cm.user_id != ?
    `).get(conversationId, userId);
    conv.other_user = other;
    if (other) {
      conv.title = other.first_name + (other.last_name ? ' ' + other.last_name : '');
    }
  }

  return conv;
}

/**
 * Find user by username for starting a chat.
 */
function findUserByUsername(username) {
  const normalized = normalizeUsername(username);
  if (!normalized || !isValidUsername(normalized)) return null;

  const db = getDb();
  return db.prepare(`
    SELECT u.id, u.username, p.first_name, p.last_name, p.avatar_path, p.bio
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
    WHERE u.username = ?
  `).get(normalized);
}

module.exports = {
  getOrCreatePrivateConversation,
  getSavedMessagesConversation,
  listConversations,
  getConversation,
  findUserByUsername
};
