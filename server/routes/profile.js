'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { authRequired } = require('../middleware/auth');
const { getDb } = require('../db/database');
const { normalizeUsername, isValidUsername } = require('../utils/crypto');

const router = express.Router();

const uploadDir = path.join(__dirname, '../../data/uploads/avatars');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    cb(null, `avatar_${req.user.id}_${Date.now()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPEG, PNG, WEBP and GIF images are allowed'));
  }
});

// GET /api/profile/me
router.get('/me', authRequired, (req, res) => {
  const db = getDb();
  const profile = db.prepare(`
    SELECT u.id, u.username, u.created_at,
           p.first_name, p.last_name, p.bio, p.birthday, p.avatar_path, p.banner_path, p.personal_channel_id
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
    WHERE u.id = ?
  `).get(req.user.id);

  if (!profile) return res.status(404).json({ error: 'Profile not found' });
  res.json({ profile });
});

// PATCH /api/profile/me
router.patch('/me', authRequired, (req, res) => {
  try {
    const { firstName, lastName, bio, birthday, username } = req.body;
    const db = getDb();

    if (firstName !== undefined) {
      if (!firstName || firstName.trim().length < 1 || firstName.trim().length > 64) {
        return res.status(400).json({ error: 'First name must be 1-64 characters' });
      }
    }

    if (username !== undefined) {
      const normalized = normalizeUsername(username);
      if (!isValidUsername(normalized)) {
        return res.status(400).json({ error: 'Invalid username format' });
      }
      // Check uniqueness excluding self
      const taken = db.prepare(`
        SELECT entity_id FROM usernames WHERE username = ? AND NOT (entity_type = 'user' AND entity_id = ?)
      `).get(normalized, req.user.id);
      if (taken) {
        return res.status(409).json({ error: 'Username is already taken' });
      }

      // Update username in users and usernames tables
      db.prepare('UPDATE users SET username = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run(normalized, req.user.id);
      db.prepare('UPDATE usernames SET username = ? WHERE entity_type = \'user\' AND entity_id = ?')
        .run(normalized, req.user.id);
    }

    const updates = [];
    const values = [];

    if (firstName !== undefined) {
      updates.push('first_name = ?');
      values.push(firstName.trim());
    }
    if (lastName !== undefined) {
      updates.push('last_name = ?');
      values.push(lastName ? lastName.trim() : null);
    }
    if (bio !== undefined) {
      updates.push('bio = ?');
      values.push(bio ? bio.trim().slice(0, 300) : null);
    }
    if (birthday !== undefined) {
      updates.push('birthday = ?');
      values.push(birthday || null);
    }

    if (updates.length > 0) {
      updates.push('updated_at = datetime(\'now\')');
      values.push(req.user.id);
      db.prepare(`UPDATE user_profiles SET ${updates.join(', ')} WHERE user_id = ?`).run(...values);
    }

    const profile = db.prepare(`
      SELECT u.id, u.username, u.created_at,
             p.first_name, p.last_name, p.bio, p.birthday, p.avatar_path, p.banner_path, p.personal_channel_id
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ?
    `).get(req.user.id);

    res.json({ profile, message: 'Profile updated' });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// POST /api/profile/avatar
router.post('/avatar', authRequired, (req, res) => {
  upload.single('avatar')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    try {
      const db = getDb();
      const relativePath = `/uploads/avatars/${req.file.filename}`;

      // Remove old avatar if exists
      const old = db.prepare('SELECT avatar_path FROM user_profiles WHERE user_id = ?').get(req.user.id);
      if (old && old.avatar_path) {
        const oldPath = path.join(__dirname, '../../data', old.avatar_path.replace(/^\//, ''));
        if (fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch (e) {}
        }
      }

      db.prepare(`
        UPDATE user_profiles SET avatar_path = ?, updated_at = datetime('now') WHERE user_id = ?
      `).run(relativePath, req.user.id);

      res.json({ avatar_path: relativePath, message: 'Avatar updated' });
    } catch (e) {
      console.error('Avatar save error:', e);
      res.status(500).json({ error: 'Failed to save avatar' });
    }
  });
});


// POST /api/profile/banner
router.post('/banner', authRequired, (req, res) => {
  const bannerDir = path.join(__dirname, '../../data/uploads/banners');
  if (!fs.existsSync(bannerDir)) fs.mkdirSync(bannerDir, { recursive: true });

  const bannerStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, bannerDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
      cb(null, `banner_${req.user.id}_${Date.now()}${ext}`);
    }
  });
  const bannerUpload = multer({
    storage: bannerStorage,
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      if (allowed.includes(file.mimetype)) cb(null, true);
      else cb(new Error('Only JPEG, PNG, WEBP, GIF allowed'));
    }
  });

  bannerUpload.single('banner')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    try {
      const db = getDb();
      const relativePath = `/uploads/banners/${req.file.filename}`;
      const old = db.prepare('SELECT banner_path FROM user_profiles WHERE user_id = ?').get(req.user.id);
      if (old && old.banner_path) {
        const oldPath = path.join(__dirname, '../../data', old.banner_path.replace(/^\//, ''));
        if (fs.existsSync(oldPath)) { try { fs.unlinkSync(oldPath); } catch (e) {} }
      }
      db.prepare(`UPDATE user_profiles SET banner_path = ?, updated_at = datetime('now') WHERE user_id = ?`)
        .run(relativePath, req.user.id);
      res.json({ banner_path: relativePath, message: 'Banner updated' });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to save banner' });
    }
  });
});

// DELETE /api/profile/banner
router.delete('/banner', authRequired, (req, res) => {
  try {
    const db = getDb();
    const old = db.prepare('SELECT banner_path FROM user_profiles WHERE user_id = ?').get(req.user.id);
    if (old && old.banner_path) {
      const oldPath = path.join(__dirname, '../../data', old.banner_path.replace(/^\//, ''));
      if (fs.existsSync(oldPath)) { try { fs.unlinkSync(oldPath); } catch (e) {} }
    }
    db.prepare(`UPDATE user_profiles SET banner_path = NULL, updated_at = datetime('now') WHERE user_id = ?`)
      .run(req.user.id);
    res.json({ message: 'Banner removed' });
  } catch (e) {
    res.status(500).json({ error: 'Failed to remove banner' });
  }
});


// GET /api/profile/:username — public profile (respects privacy later)
router.get('/:username', authRequired, (req, res) => {
  const db = getDb();
  const normalized = normalizeUsername(req.params.username);
  const profile = db.prepare(`
    SELECT u.id, u.username, u.created_at,
           p.first_name, p.last_name, p.bio, p.birthday, p.avatar_path, p.banner_path
    FROM users u
    JOIN user_profiles p ON p.user_id = u.id
    WHERE u.username = ?
  `).get(normalized);

  if (!profile) return res.status(404).json({ error: 'User not found' });
  res.json({ profile });
});

module.exports = router;
