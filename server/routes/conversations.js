'use strict';

const express = require('express');
const { authRequired } = require('../middleware/auth');
const conversationService = require('../services/conversations');
const messageService = require('../services/messages');

const router = express.Router();

// GET /api/conversations — chat list
router.get('/', authRequired, (req, res) => {
  try {
    const list = conversationService.listConversations(req.user.id);
    res.json({ conversations: list });
  } catch (err) {
    console.error('listConversations error:', err);
    res.status(500).json({ error: 'Failed to load conversations' });
  }
});

// GET /api/conversations/saved/me — open Saved Messages (must be before :id)
router.get('/saved/me', authRequired, (req, res) => {
  try {
    const conversationId = conversationService.getSavedMessagesConversation(req.user.id);
    const conv = conversationService.getConversation(conversationId, req.user.id);
    res.json({ conversation: conv });
  } catch (err) {
    console.error('savedMessages error:', err);
    res.status(500).json({ error: 'Failed to open Saved Messages' });
  }
});

// POST /api/conversations/private — start or open private chat with a username
router.post('/private', authRequired, (req, res) => {
  try {
    const { username } = req.body;
    if (!username) return res.status(400).json({ error: 'Username is required' });

    const target = conversationService.findUserByUsername(username);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'Cannot start a chat with yourself' });
    }

    const conversationId = conversationService.getOrCreatePrivateConversation(
      req.user.id,
      target.id
    );

    const conv = conversationService.getConversation(conversationId, req.user.id);
    res.json({ conversation: conv });
  } catch (err) {
    console.error('createPrivate error:', err);
    res.status(500).json({ error: err.message || 'Failed to create conversation' });
  }
});

// GET /api/conversations/:id
router.get('/:id', authRequired, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid conversation id' });

    const conv = conversationService.getConversation(id, req.user.id);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    res.json({ conversation: conv });
  } catch (err) {
    console.error('getConversation error:', err);
    res.status(500).json({ error: 'Failed to load conversation' });
  }
});

// GET /api/conversations/:id/messages
router.get('/:id/messages', authRequired, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid conversation id' });

    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const beforeId = req.query.before ? parseInt(req.query.before, 10) : null;

    const messages = messageService.getMessages(id, req.user.id, { limit, beforeId });

    // Mark as read
    if (messages.length > 0) {
      const lastId = messages[messages.length - 1].id;
      messageService.markAsRead(id, req.user.id, lastId);
    }

    res.json({ messages });
  } catch (err) {
    console.error('getMessages error:', err);
    res.status(err.message === 'Not a member of this conversation' ? 403 : 500)
      .json({ error: err.message || 'Failed to load messages' });
  }
});

// POST /api/conversations/:id/messages — send text message (REST fallback)
router.post('/:id/messages', authRequired, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid conversation id' });

    const { content, reply_to_id } = req.body;
    const message = messageService.sendTextMessage({
      conversationId: id,
      senderId: req.user.id,
      content,
      replyToId: reply_to_id || null
    });

    // Emit via Socket.IO if available
    const io = req.app.get('io');
    if (io) {
      io.to(`conv:${id}`).emit('new_message', message);
    }

    res.status(201).json({ message });
  } catch (err) {
    console.error('sendMessage error:', err);
    const status = err.message.includes('Not a member') ? 403 : 400;
    res.status(status).json({ error: err.message || 'Failed to send message' });
  }
});

// DELETE /api/conversations/:id/messages/:messageId?scope=me|everyone
router.delete('/:id/messages/:messageId', authRequired, (req, res) => {
  try {
    const messageId = parseInt(req.params.messageId, 10);
    if (isNaN(messageId)) return res.status(400).json({ error: 'Invalid message id' });
    const scope = (req.query.scope || req.body?.scope || 'everyone') === 'me' ? 'me' : 'everyone';

    const result = messageService.deleteMessage(messageId, req.user.id, scope);

    const io = req.app.get('io');
    if (io && result.scope === 'everyone') {
      io.to(`conv:${result.conversation_id}`).emit('message_deleted', {
        id: result.id,
        conversation_id: result.conversation_id,
        scope: 'everyone'
      });
    }

    res.json({ success: true, id: result.id, scope: result.scope });
  } catch (err) {
    console.error('deleteMessage error:', err);
    res.status(err.message.includes('Not allowed') || err.message.includes('not found') ? 403 : 500)
      .json({ error: err.message || 'Failed to delete message' });
  }
});

// POST /api/conversations/:id/messages/:messageId/pin
router.post('/:id/messages/:messageId/pin', authRequired, (req, res) => {
  try {
    const messageId = parseInt(req.params.messageId, 10);
    const pinned = req.body?.pinned !== false;
    const result = messageService.pinMessage(messageId, req.user.id, pinned);
    const io = req.app.get('io');
    if (io) {
      io.to(`conv:${result.conversation_id}`).emit('message_pinned', result);
    }
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message || 'Pin failed' });
  }
});

module.exports = router;
