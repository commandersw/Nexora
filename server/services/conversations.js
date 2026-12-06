'use strict';

const { getDb } = require('../db/database');
const { normalizeUsername } = require('../utils/crypto');

/**
 * Get or create a private conversation between two users.
 */
function getOrCreatePrivateConversation(userId1, userId2) {
  const db = getDb();
  if (userId1 === userId2) {
    // Saved Messages is already created at registration
    const saved = db.prepare(`
      SELECT c.id FROM conversations c
      JOIN conversation_members cm ON cm.conversation_id = c.id
      WHERE c.type = 'saved' AND cm.user_id = ?
    `).get(userId1);
    return saved ? saved.id : null;
  }

  // Look for existing private conversation between the two users
  const existing = db.prepare(`
    SELECT c.id
    FROM conversations c
    JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
    JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
    WHERE c.type = 'private'
    LIMIT 1
  `).get(userId1, userId2);

  if (existing) return existing.id;

  // Create new private conversation
  const result = db.prepare(`
    INSERT INTO conversations (type, owner_id) VALUES ('private', ?)
  `).run(userId1);

  const convId = result.lastInsertRowid;

  db.prepare(`
    INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')
  `).run(convId, userId1);

  db.prepare(`
    INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')
  `).run(convId, userId2);

  return convId;
}

/**
 * List conversations for a user with last message preview.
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
        SELECT content_type FROM messages m
        WHERE m.conversation_id = c.id AND m.is_deleted = 0
        ORDER BY m.created_at DESC LIMIT 1
      ) AS last_message_type,
      (
        SELECT COUNT(*) FROM messages m
        LEFT JOIN message_reads mr ON mr.message_id = m.id AND mr.user_id = ?
        WHERE m.conversation_id = c.id
          AND m.sender_id != ?
          AND m.is_deleted = 0
          AND mr.message_id IS NULL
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
      `).get(row.id, userId);

      if (other) {
        row.title = other.first_name + (other.last_name ? ' ' + other.last_name : '');
        row.peer = {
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
 * Check if user is a member of the conversation.
 */
function isMember(conversationId, userId) {
  const db = getDb();
  const row = db.prepare(`
    SELECT 1 FROM conversation_members
    WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, userId);
  return !!row;
}

/**
 * Get conversation details.
 */
function getConversation(conversationId, userId) {
  if (!isMember(conversationId, userId)) return null;

  const db = getDb();
  const conv = db.prepare(`
    SELECT id, type, title, username, bio, avatar_path, is_public, owner_id, created_at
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

    if (other) {
      conv.title = other.first_name + (other.last_name ? ' ' + other.last_name : '');
      conv.peer = other;
      conv.avatar_path = other.avatar_path;
    }
  } else if (conv.type === 'saved') {
    conv.title = 'Saved Messages';
  }

  return conv;
}

/**
 * Start a private chat by username.
 */
function startPrivateByUsername(currentUserId, targetUsername) {
  const db = getDb();
  const normalized = normalizeUsername(targetUsername);
  if (!normalized) return { error: 'Invalid username' };

  const target = db.prepare(`
    SELECT u.id, u.username, p.first_name, p.last_name
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
    WHERE u.username = ?
  `).get(normalized);

  if (!target) return { error: 'User not found' };
  if (target.id === currentUserId) {
    // Return Saved Messages
    const saved = db.prepare(`
      SELECT c.id FROM conversations c
      JOIN conversation_members cm ON cm.conversation_id = c.id
      WHERE c.type = 'saved' AND cm.user_id = ?
    `).get(currentUserId);
    return { conversationId: saved ? saved.id : null };
  }

  // Check if blocked
  const blocked = db.prepare(`
    SELECT 1 FROM blocked_users
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(currentUserId, target.id, target.id, currentUserId);

  if (blocked) return { error: 'Cannot start conversation' };

  const convId = getOrCreatePrivateConversation(currentUserId, target.id);
  return { conversationId: convId, peer: target };
}

module.exports = {
  getOrCreatePrivateConversation,
  listConversations,
  isMember,
  getConversation,
  startPrivateByUsername
};
