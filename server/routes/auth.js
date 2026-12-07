'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { getDb } = require('../db/database');
const {
  hashPassword,
  verifyPassword,
  generateToken,
  hashToken,
  normalizeUsername,
  isValidUsername
} = require('../utils/crypto');
const { authRequired } = require('../middleware/auth');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many attempts, please try again later' },
  standardHeaders: true,
  legacyHeaders: false
});

// POST /api/auth/register
router.post('/register', authLimiter, async (req, res) => {
  try {
    const { username, firstName, password } = req.body;

    if (!username || !firstName || !password) {
      return res.status(400).json({ error: 'Username, first name and password are required' });
    }

    const normalized = normalizeUsername(username);
    if (!isValidUsername(normalized)) {
      return res.status(400).json({
        error: 'Username must be 3-32 characters, start with a letter, and contain only letters, numbers and underscores'
      });
    }

    if (firstName.trim().length < 1 || firstName.trim().length > 64) {
      return res.status(400).json({ error: 'First name must be between 1 and 64 characters' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const db = getDb();

    const existing = db.prepare('SELECT 1 FROM usernames WHERE username = ?').get(normalized);
    if (existing) {
      return res.status(409).json({ error: 'Username is already taken' });
    }

    const passwordHash = await hashPassword(password);

    let userId;
    db.exec('BEGIN');
    try {
      const userResult = db.prepare(`
        INSERT INTO users (username, password_hash) VALUES (?, ?)
      `).run(normalized, passwordHash);

      userId = Number(userResult.lastInsertRowid);

      db.prepare(`
        INSERT INTO user_profiles (user_id, first_name) VALUES (?, ?)
      `).run(userId, firstName.trim());

      db.prepare(`
        INSERT INTO privacy_settings (user_id) VALUES (?)
      `).run(userId);

      db.prepare(`
        INSERT INTO user_preferences (user_id) VALUES (?)
      `).run(userId);

      db.prepare(`
        INSERT INTO usernames (username, entity_type, entity_id) VALUES (?, 'user', ?)
      `).run(normalized, userId);

      const convResult = db.prepare(`
        INSERT INTO conversations (type, title, owner_id) VALUES ('saved', 'Saved Messages', ?)
      `).run(userId);

      db.prepare(`
        INSERT INTO conversation_members (conversation_id, user_id, role)
        VALUES (?, ?, 'owner')
      `).run(Number(convResult.lastInsertRowid), userId);

      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const sessionToken = generateToken(32);
    const sessionId = generateToken(16);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, device_name, user_agent, ip_address, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      userId,
      hashToken(sessionToken),
      req.headers['x-device-name'] || 'Unknown Device',
      req.headers['user-agent'] || '',
      req.ip || '',
      expiresAt
    );

    res.cookie('nexora_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    const profile = db.prepare(`
      SELECT u.id, u.username, p.first_name, p.last_name, p.bio, p.avatar_path
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ?
    `).get(userId);

    res.status(201).json({
      user: profile,
      message: 'Registration successful'
    });
  } catch (err) {
    console.error('Register error:', err);
    const msg = String(err && err.message || '');
    if (msg.includes('UNIQUE') || msg.includes('unique')) {
      return res.status(409).json({ error: 'Username is already taken' });
    }
    res.status(500).json({ error: 'Registration failed: ' + (msg.slice(0, 120) || 'server error') });
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const normalized = normalizeUsername(username);
    const db = getDb();

    const user = db.prepare(`
      SELECT u.id, u.username, u.password_hash, p.first_name, p.last_name, p.bio, p.avatar_path
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.username = ?
    `).get(normalized);

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const sessionToken = generateToken(32);
    const sessionId = generateToken(16);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, device_name, user_agent, ip_address, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      user.id,
      hashToken(sessionToken),
      req.headers['x-device-name'] || 'Unknown Device',
      req.headers['user-agent'] || '',
      req.ip || '',
      expiresAt
    );

    res.cookie('nexora_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    const { password_hash, ...safeUser } = user;

    res.json({
      user: safeUser,
      message: 'Login successful'
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed: ' + String(err.message || 'server error').slice(0, 120) });
  }
});

// POST /api/auth/logout
router.post('/logout', authRequired, (req, res) => {
  const db = getDb();
  db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(req.user.sessionId);
  res.clearCookie('nexora_session');
  res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get('/me', authRequired, (req, res) => {
  const db = getDb();
  const profile = db.prepare(`
    SELECT u.id, u.username, p.first_name, p.last_name, p.bio, p.birthday, p.avatar_path,
           p.personal_channel_id, u.created_at
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
    WHERE u.id = ?
  `).get(req.user.id);

  res.json({ user: profile });
});

// POST /api/auth/logout-all
router.post('/logout-all', authRequired, (req, res) => {
  const db = getDb();
  db.prepare(`
    UPDATE sessions SET revoked = 1
    WHERE user_id = ? AND id != ?
  `).run(req.user.id, req.user.sessionId);
  res.json({ message: 'All other sessions terminated' });
});

module.exports = router;
