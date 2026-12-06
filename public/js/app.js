'use strict';

const App = {
  user: null,
  socket: null,
  currentConversation: null,

  async init() {
    this.bindAuth();
    this.bindNavigation();
    this.bindMenu();
    this.bindConversation();
    this.bindSearch();

    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
      } else {
        this.showAuth();
      }
    } catch (e) {
      this.showAuth();
    }
  },

  showAuth() {
    document.getElementById('auth-screen').classList.add('active');
    document.getElementById('main-screen').classList.remove('active');
    document.getElementById('conversation-screen').classList.remove('active');
  },

  showMain() {
    document.getElementById('auth-screen').classList.remove('active');
    document.getElementById('main-screen').classList.add('active');
    document.getElementById('conversation-screen').classList.remove('active');
    this.updateProfileUI();
  },

  showConversation() {
    document.getElementById('conversation-screen').classList.add('active');
  },

  bindAuth() {
    document.querySelectorAll('.auth-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(tab.dataset.tab + '-form').classList.add('active');
      });
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const errorEl = document.getElementById('login-error');
      errorEl.textContent = '';

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            username: form.username.value.trim(),
            password: form.password.value
          })
        });
        const data = await res.json();
        if (!res.ok) {
          errorEl.textContent = data.error || 'Login failed';
          return;
        }
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
      } catch (err) {
        errorEl.textContent = 'Network error';
      }
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const errorEl = document.getElementById('register-error');
      errorEl.textContent = '';

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            username: form.username.value.trim(),
            firstName: form.firstName.value.trim(),
            password: form.password.value
          })
        });
        const data = await res.json();
        if (!res.ok) {
          errorEl.textContent = data.error || 'Registration failed';
          return;
        }
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
      } catch (err) {
        errorEl.textContent = 'Network error';
      }
    });
  },

  bindNavigation() {
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const tab = item.dataset.tab;
        document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
        document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
        item.classList.add('active');
        document.getElementById(tab + '-view').classList.add('active');

        const titles = { chats: 'Chats', profile: 'Profile', settings: 'Settings' };
        document.getElementById('current-view-title').textContent = titles[tab] || 'Nexora';
      });
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      this.user = null;
      if (this.socket) this.socket.disconnect();
      this.showAuth();
    });
  },

  bindMenu() {
    const menuBtn = document.getElementById('menu-btn');
    const menu = document.getElementById('top-menu');

    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.toggle('hidden');
    });

    document.addEventListener('click', () => menu.classList.add('hidden'));

    menu.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.action;
        menu.classList.add('hidden');

        if (action === 'saved') {
          // Open Saved Messages
          try {
            const res = await fetch('/api/conversations', { credentials: 'include' });
            const data = await res.json();
            const saved = (data.conversations || []).find(c => c.type === 'saved');
            if (saved) {
              await this.openConversation(saved.id);
            }
          } catch (e) {
            console.error(e);
          }
        } else if (action === 'new-group' || action === 'new-channel') {
          // Placeholder for next stage – will be implemented next
          alert(action === 'new-group' ? 'Group creation will be available in the next stage.' : 'Channel creation will be available in the next stage.');
        }
      });
    });
  },

  bindSearch() {
    const search = document.getElementById('chat-search');
    let timer;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const q = search.value.trim().toLowerCase();
        document.querySelectorAll('.chat-item').forEach(item => {
          const name = (item.dataset.name || '').toLowerCase();
          item.style.display = !q || name.includes(q) ? '' : 'none';
        });
      }, 150);
    });

    // Long-press or special: start chat by typing @username in search and Enter
    search.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        const val = search.value.trim();
        if (val.startsWith('@') || val.length > 2) {
          const username = val.replace(/^@/, '');
          try {
            const res = await fetch('/api/conversations/private', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ username })
            });
            const data = await res.json();
            if (res.ok && data.conversation) {
              search.value = '';
              await this.openConversation(data.conversation.id);
              await this.loadChats();
            } else {
              alert(data.error || 'User not found');
            }
          } catch (err) {
            console.error(err);
          }
        }
      }
    });
  },

  bindConversation() {
    document.getElementById('back-btn').addEventListener('click', () => {
      document.getElementById('conversation-screen').classList.remove('active');
      this.currentConversation = null;
      this.loadChats();
    });

    const input = document.getElementById('message-input');
    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 120) + 'px';
    });

    document.getElementById('send-btn').addEventListener('click', () => this.sendMessage());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });
  },

  updateProfileUI() {
    if (!this.user) return;
    const name = this.user.first_name + (this.user.last_name ? ' ' + this.user.last_name : '');
    document.getElementById('profile-name').textContent = name;
    document.getElementById('profile-username').textContent = '@' + this.user.username;
    document.getElementById('profile-bio').textContent = this.user.bio || '';
    const initials = (this.user.first_name?.[0] || this.user.username[0]).toUpperCase();
    document.getElementById('avatar-initials').textContent = initials;
  },

  connectSocket() {
    if (this.socket) this.socket.disconnect();

    this.socket = io({
      withCredentials: true
    });

    this.socket.on('connect', () => {
      console.log('Socket connected');
      if (this.currentConversation) {
        this.socket.emit('join_conversation', this.currentConversation.id);
      }
    });

    this.socket.on('new_message', (msg) => {
      if (this.currentConversation && msg.conversation_id === this.currentConversation.id) {
        this.appendMessage(msg);
      }
      this.loadChats();
    });

    this.socket.on('message_deleted', (data) => {
      if (this.currentConversation && data.conversationId === this.currentConversation.id) {
        const el = document.querySelector(`[data-msg-id="${data.messageId}"]`);
        if (el) el.remove();
      }
      this.loadChats();
    });
  },

  async loadChats() {
    const list = document.getElementById('chat-list');
    const empty = document.getElementById('empty-chats');

    try {
      const res = await fetch('/api/conversations', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      const convs = data.conversations || [];

      list.innerHTML = '';

      if (convs.length === 0) {
        empty.style.display = 'flex';
        return;
      }

      empty.style.display = 'none';

      for (const c of convs) {
        const item = document.createElement('div');
        item.className = 'chat-item';
        item.dataset.id = c.id;
        item.dataset.name = c.title || c.username || '';

        const initials = (c.title || c.username || '?')[0].toUpperCase();
        const preview = c.last_message || (c.type === 'saved' ? 'Saved messages' : 'No messages yet');
        const time = c.last_message_at
          ? new Date(c.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';

        item.innerHTML = `
          <div class="chat-item-avatar">${initials}</div>
          <div class="chat-item-body">
            <div class="chat-item-top">
              <span class="chat-item-name">${this.escapeHtml(c.title || '@' + (c.username || ''))}</span>
              <span class="chat-item-time">${time}</span>
            </div>
            <div class="chat-item-preview">${this.escapeHtml(preview)}</div>
          </div>
        `;

        item.addEventListener('click', () => this.openConversation(c.id));
        list.appendChild(item);
      }
    } catch (e) {
      console.error('Load chats failed', e);
      empty.style.display = 'flex';
    }
  },

  async openConversation(conversationId) {
    try {
      const res = await fetch(`/api/conversations/${conversationId}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Not found');
      const data = await res.json();
      this.currentConversation = data.conversation;

      document.getElementById('chat-title').textContent = data.conversation.title || 'Chat';
      document.getElementById('chat-status').textContent = data.conversation.type === 'private' ? '' : data.conversation.type;
      const avatar = document.getElementById('chat-avatar');
      avatar.textContent = (data.conversation.title || '?')[0].toUpperCase();

      const msgRes = await fetch(`/api/conversations/${conversationId}/messages?limit=80`, { credentials: 'include' });
      const msgData = await msgRes.json();

      const container = document.getElementById('messages-container');
      container.innerHTML = '';

      if (msgData.messages) {
        for (const m of msgData.messages) {
          this.appendMessage(m, false);
        }
      }

      container.scrollTop = container.scrollHeight;

      // Mark as read
      fetch(`/api/conversations/${conversationId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: '{}'
      }).catch(() => {});

      if (this.socket) {
        this.socket.emit('join_conversation', conversationId);
      }

      this.showConversation();
    } catch (e) {
      console.error('Open conversation failed', e);
    }
  },

  async sendMessage() {
    const input = document.getElementById('message-input');
    const text = input.value.trim();
    if (!text || !this.currentConversation) return;

    input.value = '';
    input.style.height = 'auto';

    try {
      const res = await fetch(`/api/conversations/${this.currentConversation.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content: text })
      });

      const data = await res.json();
      if (!res.ok) {
        console.error(data.error);
        return;
      }

      // Message will also arrive via socket, but append optimistically if needed
      // The socket event will handle it for other clients; for self we can append here
      this.appendMessage(data.message);
    } catch (e) {
      console.error('Send failed', e);
    }
  },

  appendMessage(msg, scroll = true) {
    const container = document.getElementById('messages-container');
    // Avoid duplicates
    if (document.querySelector(`[data-msg-id="${msg.id}"]`)) return;

    const div = document.createElement('div');
    div.className = 'message ' + (msg.sender_id === this.user?.id ? 'outgoing' : 'incoming');
    div.dataset.msgId = msg.id;

    const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let contentHtml = this.escapeHtml(msg.content || '');

    // Simple link coloring for usernames
    contentHtml = contentHtml.replace(/@([a-zA-Z][a-zA-Z0-9_]{2,31})/g, '<span class="msg-link-user">@$1</span>');

    let replyHtml = '';
    if (msg.reply_to) {
      const replyText = (msg.reply_to.content || '').slice(0, 60);
      replyHtml = `<div style="font-size:12px;opacity:0.7;border-left:2px solid rgba(255,255,255,0.2);padding-left:8px;margin-bottom:4px;">${this.escapeHtml(replyText)}</div>`;
    }

    div.innerHTML = `${replyHtml}<div>${contentHtml}</div><div class="time">${time}</div>`;
    container.appendChild(div);

    if (scroll) {
      container.scrollTop = container.scrollHeight;
    }
  },

  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
