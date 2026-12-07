'use strict';

require('dotenv').config();

const express = require('express');
const http = require('http');
const path = require('path');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

const { getDb, closeDb } = require('./db/database');
const { runMigrations } = require('./db/migrate');
const { hashToken } = require('./utils/crypto');

const authRoutes = require('./routes/auth');
const conversationRoutes = require('./routes/conversations');
const profileRoutes = require('./routes/profile');
const searchRoutes = require('./routes/search');
const groupRoutes = require('./routes/groups');
const channelRoutes = require('./routes/channels');

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false
}));

app.use(express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(path.join(__dirname, '../data/uploads')));

app.use('/api/auth', authRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/channels', channelRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', name: 'Nexora', time: new Date().toISOString() });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true
  }
});

io.use((socket, next) => {
  let token = socket.handshake.auth?.token;
  if (!token && socket.handshake.headers?.cookie) {
    const match = socket.handshake.headers.cookie.match(/nexora_session=([^;]+)/);
    if (match) token = match[1];
  }

  if (!token) {
    socket.user = null;
    return next();
  }

  try {
    const db = getDb();
    const tokenHash = hashToken(token);
    const session = db.prepare(`
      SELECT s.user_id, u.username
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.revoked = 0 AND s.expires_at > datetime('now')
    `).get(tokenHash);

    if (session) {
      socket.user = { id: session.user_id, username: session.username };
    } else {
      socket.user = null;
    }
  } catch (e) {
    socket.user = null;
  }
  next();
});

io.on('connection', (socket) => {
  if (socket.user) {
    socket.join(`user:${socket.user.id}`);
    console.log(`Socket connected: user ${socket.user.username} (${socket.id})`);
  } else {
    console.log(`Socket connected: anonymous (${socket.id})`);
  }

  socket.on('join_conversation', (conversationId) => {
    if (!socket.user) return;
    const id = Number(conversationId);
    if (!id) return;
    socket.join(`conv:${id}`);
  });

  socket.on('leave_conversation', (conversationId) => {
    socket.leave(`conv:${Number(conversationId)}`);
  });

  socket.on('send_message', (payload, ack) => {
    if (!socket.user) {
      if (typeof ack === 'function') ack({ error: 'Unauthorized' });
      return;
    }
    try {
      const { conversation_id, content, reply_to_id } = payload || {};
      const messageService = require('./services/messages');
      const message = messageService.sendTextMessage({
        conversationId: Number(conversation_id),
        senderId: socket.user.id,
        content,
        replyToId: reply_to_id || null
      });

      io.to(`conv:${message.conversation_id}`).emit('new_message', message);
      // Also notify the other user room for chat list updates
      io.to(`user:${socket.user.id}`).emit('conversation_updated', { conversation_id: message.conversation_id });

      if (typeof ack === 'function') ack({ message });
    } catch (err) {
      if (typeof ack === 'function') ack({ error: err.message || 'Failed to send' });
    }
  });

  socket.on('disconnect', () => {
    // optional logging
  });
});

app.set('io', io);

async function start() {
  try {
    console.log('Running database migrations...');
    runMigrations();

    const fs = require('fs');
    const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../data/uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    server.listen(PORT, HOST, () => {
      console.log(`\n  Nexora is running`);
      console.log(`  Local:   http://${HOST}:${PORT}`);
      console.log(`  Network: set HOST=0.0.0.0 to allow LAN access`);
      console.log(`\n  Press Ctrl+C to stop\n`);
    });
  } catch (err) {
    console.error('Failed to start:', err);
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  console.log('\nShutting down...');
  closeDb();
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  closeDb();
  server.close(() => process.exit(0));
});

start();
