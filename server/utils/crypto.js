'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 12;

async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function generateInviteToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeUsername(username) {
  if (!username || typeof username !== 'string') return null;
  return username.trim().toLowerCase().replace(/^@/, '');
}

function isValidUsername(username) {
  if (!username) return false;
  // 3-32 chars, alphanumeric + underscore, must start with letter
  return /^[a-z][a-z0-9_]{2,31}$/.test(username);
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  generateInviteToken,
  hashToken,
  normalizeUsername,
  isValidUsername
};
