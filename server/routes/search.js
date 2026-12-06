'use strict';

const express = require('express');
const { authRequired } = require('../middleware/auth');
const { getDb } = require('../db/database');
const { normalizeUsername } = require('../utils/crypto');

const router = express.Router();

// GET /api/search?q=...
router.get('/', authRequired, (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (q.length < 1) {
      return res.json({ results: [] });
    }

    const db = getDb();
    const like = `%${q}%`;
    const exact = normalizeUsername(q) || q.toLowerCase();

    // Users
    const users = db.prepare(`
      SELECT u.id, u.username, p.first_name, p.last_name, p.bio, p.avatar_path,
             'user' AS type
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.username LIKE ? COLLATE NOCASE
         OR p.first_name LIKE ? COLLATE NOCASE
         OR p.last_name LIKE ? COLLATE NOCASE
         OR (p.first_name || ' ' || COALESCE(p.last_name, '')) LIKE ? COLLATE NOCASE
      ORDER BY
        CASE WHEN u.username = ? COLLATE NOCASE THEN 0 ELSE 1 END,
        u.username
      LIMIT 20
    `).all(like, like, like, like, exact);

    // Public groups & channels
    const groupsChannels = db.prepare(`
      SELECT c.id, c.title AS name, c.username, c.bio, c.avatar_path, c.type,
             c.is_public
      FROM conversations c
      WHERE c.type IN ('group', 'channel')
        AND c.is_public = 1
        AND (
          c.title LIKE ? COLLATE NOCASE
          OR c.username LIKE ? COLLATE NOCASE
          OR c.bio LIKE ? COLLATE NOCASE
        )
      ORDER BY
        CASE WHEN c.username = ? COLLATE NOCASE THEN 0 ELSE 1 END,
        c.title
      LIMIT 15
    `).all(like, like, like, exact);

    const results = [
      ...users.map(u => ({
        type: 'user',
        id: u.id,
        username: u.username,
        name: [u.first_name, u.last_name].filter(Boolean).join(' '),
        bio: u.bio,
        avatar_path: u.avatar_path
      })),
      ...groupsChannels.map(g => ({
        type: g.type,
        id: g.id,
        username: g.username,
        name: g.name,
        bio: g.bio,
        avatar_path: g.avatar_path,
        is_public: !!g.is_public
      }))
    ];

    res.json({ results, query: q });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

module.exports = router;
