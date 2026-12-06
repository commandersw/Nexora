'use strict';

const express = require('express');
const { authRequired } = require('../middleware/auth');
const { getDb } = require('../db/database');
const { normalizeUsername, isValidUsername, generateInviteToken } = require('../utils/crypto');

const router = express.Router();

// POST /api/groups — create group
router.post('/', authRequired, (req, res) => {
  try {
    const { name, bio, isPublic, username } = req.body;

    if (!name || name.trim().length < 1 || name.trim().length > 128) {
      return res.status(400).json({ error: 'Group name is required (1-128 characters)' });
    }

    const db = getDb();
    const publicFlag = isPublic ? 1 : 0;
    let normalizedUsername = null;

    if (publicFlag) {
      if (!username) {
        return res.status(400).json({ error: 'Public groups require a username' });
      }
      normalizedUsername = normalizeUsername(username);
      if (!isValidUsername(normalizedUsername)) {
        return res.status(400).json({ error: 'Invalid username format' });
      }
      const taken = db.prepare('SELECT 1 FROM usernames WHERE username = ?').get(normalizedUsername);
      if (taken) {
        return res.status(409).json({ error: 'Username is already taken' });
      }
    }

    db.exec('BEGIN');
    try {
      const convResult = db.prepare(`
        INSERT INTO conversations (type, title, username, bio, is_public, owner_id)
        VALUES ('group', ?, ?, ?, ?, ?)
      `).run(
        name.trim(),
        normalizedUsername,
        bio ? bio.trim().slice(0, 500) : null,
        publicFlag,
        req.user.id
      );

      const convId = Number(convResult.lastInsertRowid);

      // Creator as owner
      db.prepare(`
        INSERT INTO conversation_members (conversation_id, user_id, role)
        VALUES (?, ?, 'owner')
      `).run(convId, req.user.id);

      // Full admin permissions for owner
      db.prepare(`
        INSERT INTO admin_permissions (
          conversation_id, user_id,
          can_change_info, can_delete_messages, can_ban_users,
          can_invite_users, can_pin_messages, can_manage_admins, can_post_messages
        ) VALUES (?, ?, 1, 1, 1, 1, 1, 1, 1)
      `).run(convId, req.user.id);

      if (normalizedUsername) {
        db.prepare(`
          INSERT INTO usernames (username, entity_type, entity_id)
          VALUES (?, 'group', ?)
        `).run(normalizedUsername, convId);
      }

      // Private invite token
      let inviteToken = null;
      if (!publicFlag) {
        inviteToken = generateInviteToken();
        db.prepare(`
          INSERT INTO invitations (conversation_id, token, created_by)
          VALUES (?, ?, ?)
        `).run(convId, inviteToken, req.user.id);
      }

      db.exec('COMMIT');

      const group = db.prepare(`
        SELECT id, type, title, username, bio, avatar_path, is_public, owner_id, created_at
        FROM conversations WHERE id = ?
      `).get(convId);

      res.status(201).json({
        group,
        invite_token: inviteToken,
        invite_url: inviteToken ? `/invite/${inviteToken}` : null
      });
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ error: err.message || 'Failed to create group' });
  }
});

// GET /api/groups/check-username?username=...
router.get('/check-username', authRequired, (req, res) => {
  const username = normalizeUsername(req.query.username || '');
  if (!username || !isValidUsername(username)) {
    return res.json({ available: false, reason: 'invalid' });
  }
  const db = getDb();
  const taken = db.prepare('SELECT 1 FROM usernames WHERE username = ?').get(username);
  res.json({ available: !taken, username });
});

module.exports = router;
