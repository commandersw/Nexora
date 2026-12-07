'use strict';

const { getDb } = require('../db/database');

function sendTextMessage({ conversationId, senderId, content, replyToId = null }) {
  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    throw new Error('Message content is required');
  }
  if (content.length > 4000) {
    throw new Error('Message is too long');
  }

  const db = getDb();

  const member = db.prepare(`
    SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, senderId);
  if (!member) {
    throw new Error('Not a member of this conversation');
  }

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

  const messageId = Number(result.lastInsertRowid);

  db.prepare(`
    UPDATE conversations SET updated_at = datetime('now') WHERE id = ?
  `).run(conversationId);

  return getMessageById(messageId);
}

function getMessageById(messageId) {
  const db = getDb();
  const msg = db.prepare(`
    SELECT
      m.id, m.conversation_id, m.sender_id, m.content, m.content_type, m.status,
      m.reply_to_id, m.is_deleted, m.is_pinned, m.created_at, m.updated_at,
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
    msg.reply_to = reply || null;
  }

  return msg;
}

function getMessages(conversationId, userId, { limit = 50, beforeId = null } = {}) {
  const db = getDb();

  const member = db.prepare(`
    SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(conversationId, userId);
  if (!member) {
    throw new Error('Not a member of this conversation');
  }

  let rows;
  const baseWhere = `
    m.conversation_id = ? AND m.is_deleted = 0
    AND m.id NOT IN (SELECT message_id FROM message_deletions WHERE user_id = ?)
  `;

  if (beforeId) {
    rows = db.prepare(`
      SELECT
        m.id, m.conversation_id, m.sender_id, m.content, m.content_type, m.status,
        m.reply_to_id, m.is_deleted, m.is_pinned, m.created_at, m.updated_at,
        u.username AS sender_username,
        p.first_name AS sender_first_name,
        p.last_name AS sender_last_name,
        p.avatar_path AS sender_avatar
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE ${baseWhere} AND m.id < ?
      ORDER BY m.created_at DESC
      LIMIT ?
    `).all(conversationId, userId, beforeId, limit);
  } else {
    rows = db.prepare(`
      SELECT
        m.id, m.conversation_id, m.sender_id, m.content, m.content_type, m.status,
        m.reply_to_id, m.is_deleted, m.is_pinned, m.created_at, m.updated_at,
        u.username AS sender_username,
        p.first_name AS sender_first_name,
        p.last_name AS sender_last_name,
        p.avatar_path AS sender_avatar
      FROM messages m
      LEFT JOIN users u ON u.id = m.sender_id
      LEFT JOIN user_profiles p ON p.user_id = m.sender_id
      WHERE ${baseWhere}
      ORDER BY m.created_at DESC
      LIMIT ?
    `).all(conversationId, userId, limit);
  }

  for (const msg of rows) {
    if (msg.reply_to_id) {
      const reply = db.prepare(`
        SELECT m.id, m.content, m.sender_id, u.username AS sender_username, p.first_name AS sender_first_name
        FROM messages m
        LEFT JOIN users u ON u.id = m.sender_id
        LEFT JOIN user_profiles p ON p.user_id = m.sender_id
        WHERE m.id = ?
      `).get(msg.reply_to_id);
      msg.reply_to = reply || null;
    }
  }

  return rows.reverse();
}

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
 * scope: 'me' | 'everyone'
 */
function deleteMessage(messageId, userId, scope = 'everyone') {
  const db = getDb();
  const msg = db.prepare(`
    SELECT id, sender_id, conversation_id, is_deleted FROM messages WHERE id = ?
  `).get(messageId);

  if (!msg || msg.is_deleted) {
    throw new Error('Message not found');
  }

  if (scope === 'me') {
    db.prepare(`
      INSERT OR IGNORE INTO message_deletions (message_id, user_id) VALUES (?, ?)
    `).run(messageId, userId);
    return { id: messageId, conversation_id: msg.conversation_id, scope: 'me' };
  }

  // everyone — only sender for now (admin rights later)
  if (msg.sender_id !== userId) {
    throw new Error('Not allowed to delete this message for everyone');
  }

  db.prepare(`
    UPDATE messages SET is_deleted = 1, deleted_at = datetime('now'), content = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).run(messageId);

  return { id: messageId, conversation_id: msg.conversation_id, scope: 'everyone' };
}

function pinMessage(messageId, userId, pinned = true) {
  const db = getDb();
  const msg = db.prepare(`
    SELECT id, conversation_id, sender_id, is_deleted FROM messages WHERE id = ?
  `).get(messageId);

  if (!msg || msg.is_deleted) throw new Error('Message not found');

  const member = db.prepare(`
    SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?
  `).get(msg.conversation_id, userId);
  if (!member) throw new Error('Not a member');

  // Owner/admin or sender can pin for now
  const canPin = member.role === 'owner' || member.role === 'admin' || msg.sender_id === userId;
  if (!canPin) throw new Error('Not allowed to pin');

  db.prepare(`UPDATE messages SET is_pinned = ? WHERE id = ?`).run(pinned ? 1 : 0, messageId);
  return { id: messageId, conversation_id: msg.conversation_id, is_pinned: pinned ? 1 : 0 };
}

module.exports = {
  sendTextMessage,
  getMessageById,
  getMessages,
  markAsRead,
  deleteMessage,
  pinMessage
};
