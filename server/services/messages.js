'use strict';

const { getDb } = require('../db/database');

/**
 * Send a text message to a conversation.
 * Returns the created message object.
 */
function sendTextMessage({ conversationId, senderId, content, replyToId = null }) {
  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    throw new Error('Message content is required');
  }
  if (content.length > 4000) {
    throw new Error('Message is too long');
  }

  const db = getDb();

  // Verify membership
  const member = db.prepare(`
    SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, senderId);
  if (!member) {
    throw new Error('Not a member of this conversation');
  }

  // Validate reply_to if present
  if (replyToId) {
    const replyMsg = db.prepare(`
      SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND is_deleted = 0
    `).get(replyToId, conversationId);
    if (!replyMsg) {
      throw new Error('Reply target not found');
    }
  }

  const result = db.prepare(`
    INSERT INTO messages (conversation_id, sender_id, content, content_type, reply_to_id, status)
    VALUES (?, ?, ?, 'text', ?, 'sent')
  `).run(conversationId, senderId, content.trim(), replyToId);

  const messageId = result.lastInsertRowid;

  // Update conversation updated_at
  db.prepare(`
    UPDATE conversations SET updated_at = datetime('now') WHERE id = ?
  `).run(conversationId);

  // Mark as read by sender
  db.prepare(`
    INSERT OR IGNORE INTO message_reads (message_id, user_id) VALUES (?, ?)
  `).run(messageId, senderId);

  return getMessageById(messageId);
}

/**
 * Get a single message with sender info and reply preview.
 */
function getMessageById(messageId) {
  const db = getDb();
  const msg = db.prepare(`
    SELECT
      m.id,
      m.conversation_id,
      m.sender_id,
      m.content,
      m.content_type,
      m.status,
      m.reply_to_id,
      m.is_deleted,
      m.created_at,
      m.updated_at,
      u.username AS sender_username,
      p.first_name AS sender_first_name,
      p.last_name AS sender_last_name,
      p.avatar_path AS sender_avatar
    FROM messages m
    LEFT JOIN users u ON u.id = m.sender_id
    LEFT JOIN user_profiles p ON p.user_id = m.sender_id
    WHERE m.id = ?
  `).get(messageId);

  if (!msg) return null;

  if (msg.reply_to_id) {
    const reply = db.prepare(`
      SELECT m.id, m.content, m.sender_id, u.username AS sender_username, p.first_name AS sender_first_name
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE m.id = ?
    `).get(msg.reply_to_id);
    msg.reply_to = reply;
  }

  return msg;
}

/**
 * Load messages for a conversation (paginated, newest first or chronological).
 */
function getMessages(conversationId, userId, { limit = 50, beforeId = null } = {}) {
  const db = getDb();

  // Verify membership
  const member = db.prepare(`
    SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, userId);
  if (!member) {
    throw new Error('Not a member of this conversation');
  }

  let rows;
  if (beforeId) {
    rows = db.prepare(`
      SELECT
        m.id, m.conversation_id, m.sender_id, m.content, m.content_type, m.status,
        m.reply_to_id, m.is_deleted, m.created_at, m.updated_at,
        u.username AS sender_username,
        p.first_name AS sender_first_name,
        p.last_name AS sender_last_name,
        p.avatar_path AS sender_avatar
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE m.conversation_id = ? AND m.is_deleted = 0 AND m.id < ?
      ORDER BY m.created_at DESC
      LIMIT ?
    `).all(conversationId, beforeId, limit);
  } else {
    rows = db.prepare(`
      SELECT
        m.id, m.conversation_id, m.sender_id, m.content, m.content_type, m.status,
        m.reply_to_id, m.is_deleted, m.created_at, m.updated_at,
        u.username AS sender_username,
        p.first_name AS sender_first_name,
        p.last_name AS sender_last_name,
        p.avatar_path AS sender_avatar
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE m.conversation_id = ? AND m.is_deleted = 0
      ORDER BY m.created_at DESC
      LIMIT ?
    `).all(conversationId, limit);
  }

  // Attach reply previews
  for (const msg of rows) {
    if (msg.reply_to_id) {
      const reply = db.prepare(`
        SELECT m.id, m.content, m.sender_id, u.username AS sender_username, p.first_name AS sender_first_name
        FROM messages m
        LEFT JOIN users u ON u.id = m.sender_id
        LEFT JOIN user_profiles p ON p.user_id = m.sender_id
        WHERE m.id = ?
      `).get(msg.reply_to_id);
      msg.reply_to = reply;
    }
  }

  // Return chronological order (oldest first for display)
  return rows.reverse();
}

/**
 * Mark messages as read up to a certain message.
 */
function markAsRead(conversationId, userId, upToMessageId = null) {
  const db = getDb();

  if (upToMessageId) {
    db.prepare(`
      INSERT OR IGNORE INTO message_reads (message_id, user_id)
      SELECT id, ? FROM messages
      WHERE conversation_id = ? AND id <= ? AND sender_id != ? AND is_deleted = 0
    `).run(userId, conversationId, upToMessageId, userId);
  } else {
    db.prepare(`
      INSERT OR IGNORE INTO message_reads (message_id, user_id)
      SELECT id, ? FROM messages
      WHERE conversation_id = ? AND sender_id != ? AND is_deleted = 0
    `).run(userId, conversationId, userId);
  }
}

/**
 * Soft-delete a message (only sender or authorized can delete).
 */
function deleteMessage(messageId, userId) {
  const db = getDb();
  const msg = db.prepare(`
    SELECT id, sender_id, conversation_id FROM messages WHERE id = ? AND is_deleted = 0
  `).get(messageId);

  if (!msg) {
    throw new Error('Message not found');
  }

  // For now: only the sender can delete (will expand for admin rights later)
  if (msg.sender_id !== userId) {
    throw new Error('Not allowed to delete this message');
  }

  db.prepare(`
    UPDATE messages SET is_deleted = 1, deleted_at = datetime('now'), content = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).run(messageId);

  return { id: messageId, conversation_id: msg.conversation_id };
}

module.exports = {
  sendTextMessage,
  getMessageById,
  getMessages,
  markAsRead,
  deleteMessage
};
