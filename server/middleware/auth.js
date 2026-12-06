'use strict';

const { getDb } = require('../db/database');
const { hashToken } = require('../utils/crypto');

function authRequired(req, res, next) {
  const token = req.cookies?.nexora_session || req.headers['x-session-token'];

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const db = getDb();
  const tokenHash = hashToken(token);

  const session = db.prepare(`
    SELECT s.*, u.username, u.id as user_id
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.revoked = 0 AND s.expires_at > datetime('now')
  `).get(tokenHash);

  if (!session) {
    res.clearCookie('nexora_session');
    return res.status(401).json({ error: 'Invalid or expired session' });
  }

  // Update last activity
  db.prepare(`
    UPDATE sessions SET last_activity = datetime('now') WHERE id = ?
  `).run(session.id);

  req.user = {
    id: session.user_id,
    username: session.username,
    sessionId: session.id
  };
  req.sessionToken = token;

  next();
}

function optionalAuth(req, res, next) {
  const token = req.cookies?.nexora_session || req.headers['x-session-token'];
  if (!token) return next();

  try {
    const db = getDb();
    const tokenHash = hashToken(token);
    const session = db.prepare(`
      SELECT s.*, u.username, u.id as user_id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.revoked = 0 AND s.expires_at > datetime('now')
    `).get(tokenHash);

    if (session) {
      req.user = {
        id: session.user_id,
        username: session.username,
        sessionId: session.id
      };
    }
  } catch (e) {
    // ignore
  }
  next();
}

module.exports = { authRequired, optionalAuth };
