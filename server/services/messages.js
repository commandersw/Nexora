'use strict';

const { getDb } = require('../db/database');
const { isMember } = require('./conversations');

/**
 * Send a text message.
 */
function sendMessage({ conversationId, senderId, content, replyToId = null, contentType = 'text' }) {
  if (!isMember(conversationId, senderId)) {
    return { error: 'Not a member of this conversation' };
  }

  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    return { error: 'Message content is required' };
  }

  if (content.length > 4000) {
    return { error: 'Message too long' };
  }

  const db = getDb();

  // Validate reply_to if present
  if (replyToId) {
    const replyMsg = db.prepare(`
      SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND is_deleted = 0
    `).get(replyToId, conversationId);
    if (!replyMsg) {
      return { error: 'Reply target not found' };
    }
  }

  const result = db.prepare(`
    INSERT INTO messages (conversation_id, sender_id, content, content_type, reply_to_id, status)
    VALUES (?, ?, ?, ?, ?, 'sent')
  `).run(conversationId, senderId, content.trim(), contentType, replyToId);

  const messageId = result.lastInsertRowid;

  // Update conversation updated_at
  db.prepare(`
    UPDATE conversations SET updated_at = datetime('now') WHERE id = ?
  `).run(conversationId);

  // Fetch the full message
  const message = getMessageById(messageId);

  return { message };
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
      SELECT m.id, m.content, m.content_type, m.sender_id,
             u.username AS sender_username, p.first_name AS sender_first_name
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE m.id = ?
    `).get(msg.reply_to_id);
    msg.reply_to = reply || null;
  }

  return msg;
}

/**
 * Get messages for a conversation (paginated).
 */
function getMessages(conversationId, userId, { limit = 50, beforeId = null } = {}) {
  if (!isMember(conversationId, userId)) {
    return { error: 'Not a member' };
  }

  const db = getDb();
  let rows;

  if (beforeId) {
    rows = db.prepare(`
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
        m.id,
        m.conversation_id,
        m.sender_id,
        m.content,
        m.content_type,
        m.status,
        m.reply_to_id,
        m.is_deleted,
        m.created_at,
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
        SELECT m.id, m.content, m.content_type, m.sender_id,
               u.username AS sender_username, p.first_name AS sender_first_name
        FROM messages m
        LEFT JOIN users u ON u.id = m.sender_id
        LEFT JOIN user_profiles p ON p.user_id = m.sender_id
        WHERE m.id = ?
      `).get(msg.reply_to_id);
      msg.reply_to = reply || null;
    }
  }

  // Return in chronological order
  return { messages: rows.reverse() };
}

/**
 * Mark messages as read.
 */
function markAsRead(conversationId, userId, upToMessageId = null) {
  if (!isMember(conversationId, userId)) return { error: 'Not a member' };

  const db = getDb();

  let messages;
  if (upToMessageId) {
    messages = db.prepare(`
      SELECT id FROM messages
      WHERE conversation_id = ? AND sender_id != ? AND is_deleted = 0 AND id <= ?
    `).all(conversationId, userId, upToMessageId);
  } else {
    messages = db.prepare(`
      SELECT id FROM messages
      WHERE conversation_id = ? AND sender_id != ? AND is_deleted = 0
    `).all(conversationId, userId);
  }

  const insert = db.prepare(`
    INSERT OR IGNORE INTO message_reads (message_id, user_id) VALUES (?, ?)
  `);

  for (const m of messages) {
    insert.run(m.id, userId);
  }

  // Update status of those messages to 'read' for the sender side
  if (messages.length > 0) {
    const ids = messages.map(m => m.id);
    // Simple approach: mark as read
    db.prepare(`
      UPDATE messages SET status = 'read'
      WHERE id IN (${ids.map(() => '?').join(',')}) AND status != 'read'
    `).run(...ids);
  }

  return { marked: messages.length };
}

/**
 * Soft-delete a message.
 */
function deleteMessage(messageId, userId) {
  const db = getDb();
  const msg = db.prepare(`
    SELECT id, conversation_id, sender_id FROM messages WHERE id = ? AND is_deleted = 0
  `).get(messageId);

  if (!msg) return { error: 'Message not found' };

  // Only sender can delete for now (full permission system later)
  if (msg.sender_id !== userId) {
    return { error: 'Permission denied' };
  }

  db.prepare(`
    UPDATE messages SET is_deleted = 1, deleted_at = datetime('now'), content = NULL
    WHERE id = ?
  `).run(messageId);

  return { success: true, conversationId: msg.conversation_id };
}

module.exports = {
  sendMessage,
  getMessageById,
  getMessages,
  markAsRead,
  deleteMessage
};
