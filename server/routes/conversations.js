'use strict';

const express = require('express');
const { authRequired } = require('../middleware/auth');
const convService = require('../services/conversations');
const msgService = require('../services/messages');

const router = express.Router();

// GET /api/conversations
router.get('/', authRequired, (req, res) => {
  try {
    const list = convService.listConversations(req.user.id);
    res.json({ conversations: list });
  } catch (err) {
    console.error('List conversations error:', err);
    res.status(500).json({ error: 'Failed to load conversations' });
  }
});

// POST /api/conversations/private  { username }
router.post('/private', authRequired, (req, res) => {
  try {
    const { username } = req.body;
    if (!username) {
      return res.status(400).json({ error: 'Username is required' });
    }
    const result = convService.startPrivateByUsername(req.user.id, username);
    if (result.error) {
      return res.status(404).json({ error: result.error });
    }
    const conv = convService.getConversation(result.conversationId, req.user.id);
    res.json({ conversation: conv });
  } catch (err) {
    console.error('Start private chat error:', err);
    res.status(500).json({ error: 'Failed to start conversation' });
  }
});

// GET /api/conversations/:id
router.get('/:id', authRequired, (req, res) => {
  try {
    const conv = convService.getConversation(Number(req.params.id), req.user.id);
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    res.json({ conversation: conv });
  } catch (err) {
    console.error('Get conversation error:', err);
    res.status(500).json({ error: 'Failed to load conversation' });
  }
});

// GET /api/conversations/:id/messages
router.get('/:id/messages', authRequired, (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const beforeId = req.query.before ? Number(req.query.before) : null;

    const result = msgService.getMessages(conversationId, req.user.id, { limit, beforeId });
    if (result.error) {
      return res.status(403).json({ error: result.error });
    }
    res.json(result);
  } catch (err) {
    console.error('Get messages error:', err);
    res.status(500).json({ error: 'Failed to load messages' });
  }
});

// POST /api/conversations/:id/messages
router.post('/:id/messages', authRequired, (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const { content, replyToId, contentType } = req.body;

    const result = msgService.sendMessage({
      conversationId,
      senderId: req.user.id,
      content,
      replyToId: replyToId || null,
      contentType: contentType || 'text'
    });

    if (result.error) {
      return res.status(400).json({ error: result.error });
    }

    // Emit via Socket.IO to other members
    const io = req.app.get('io');
    if (io) {
      io.to(`conv:${conversationId}`).emit('new_message', result.message);
    }

    res.status(201).json({ message: result.message });
  } catch (err) {
    console.error('Send message error:', err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// POST /api/conversations/:id/read
router.post('/:id/read', authRequired, (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const { upToMessageId } = req.body;
    const result = msgService.markAsRead(conversationId, req.user.id, upToMessageId);
    if (result.error) {
      return res.status(403).json({ error: result.error });
    }
    res.json(result);
  } catch (err) {
    console.error('Mark read error:', err);
    res.status(500).json({ error: 'Failed to mark as read' });
  }
});

// DELETE /api/messages/:id
router.delete('/messages/:id', authRequired, (req, res) => {
  try {
    const result = msgService.deleteMessage(Number(req.params.id), req.user.id);
    if (result.error) {
      return res.status(result.error === 'Permission denied' ? 403 : 404).json({ error: result.error });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`conv:${result.conversationId}`).emit('message_deleted', {
        messageId: Number(req.params.id),
        conversationId: result.conversationId
      });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Delete message error:', err);
    res.status(500).json({ error: 'Failed to delete message' });
  }
});

module.exports = router;
