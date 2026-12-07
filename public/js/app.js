'use strict';

const App = {
  user: null,
  socket: null,
  currentConversation: null,
  replyTo: null,

  async init() {
    this.bindAuth();
    this.bindNavigation();
    this.bindMenu();
    this.bindConversation();
    this.bindProfile();
    this.bindModal();
    this.bindSearch();

    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
        this.fillProfileForm();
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
  },

  showConversation() {
    document.getElementById('conversation-screen').classList.add('active');
  },

  /* ---------- Auth ---------- */
  bindAuth() {
    document.querySelectorAll('.switch-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.switch-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(btn.dataset.tab + '-form').classList.add('active');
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
        if (!res.ok) { errorEl.textContent = data.error || 'Login failed'; return; }
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
        this.fillProfileForm();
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
        if (!res.ok) { errorEl.textContent = data.error || 'Registration failed'; return; }
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        await this.loadChats();
        this.fillProfileForm();
      } catch (err) {
        errorEl.textContent = 'Network error';
      }
    });
  },

  /* ---------- Navigation ---------- */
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
        if (tab === 'profile') this.fillProfileForm();
      });
    });
  },

  /* ---------- Menu ---------- */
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
        if (action === 'saved') await this.openSavedMessages();
        else if (action === 'new-chat') this.openNewChatModal();
        else if (action === 'new-group' || action === 'new-channel') {
          const isChannel = action === 'new-channel';
          const name = prompt((isChannel ? 'Channel' : 'Group') + ' name:');
          if (!name || !name.trim()) return;
          const isPublic = confirm('Make it public? (OK = Public, Cancel = Private)');
          let username = null;
          if (isPublic) {
            username = prompt('Public username (without @):');
            if (!username) return;
          }
          const endpoint = isChannel ? '/api/channels' : '/api/groups';
          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({
                name: name.trim(),
                isPublic: !!isPublic,
                username: username || undefined
              })
            });
            const data = await res.json();
            if (!res.ok) {
              this.showToast(data.error || 'Creation failed');
              return;
            }
            this.showToast((isChannel ? 'Channel' : 'Group') + ' created');
            await this.loadChats();
            const id = (data.group || data.channel || {}).id;
            if (id) await this.openConversation(id);
          } catch (err) {
            this.showToast('Network error');
          }
        }
      });
    });

    const startBtn = document.getElementById('start-chat-btn');
    if (startBtn) startBtn.addEventListener('click', () => this.openNewChatModal());
  },

  /* ---------- Profile (direct edit) ---------- */
  bindProfile() {
    document.getElementById('logout-btn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      this.user = null;
      if (this.socket) this.socket.disconnect();
      this.showAuth();
    });

    document.getElementById('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('save-profile-btn');
      btn.disabled = true;
      btn.textContent = 'Saving…';

      const payload = {
        firstName: document.getElementById('pf-first-name').value.trim(),
        lastName: document.getElementById('pf-last-name').value.trim(),
        username: document.getElementById('pf-username').value.trim(),
        bio: document.getElementById('pf-bio').value.trim(),
        birthday: document.getElementById('pf-birthday').value || null
      };

      try {
        const res = await fetch('/api/profile/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) {
          this.showToast(data.error || 'Could not save profile');
          return;
        }
        this.user = { ...this.user, ...data.profile };
        this.fillProfileForm();
        this.showToast('Profile saved');
      } catch (err) {
        this.showToast('Could not save profile');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Changes';
      }
    });
  },

  fillProfileForm() {
    if (!this.user) return;
    document.getElementById('pf-first-name').value = this.user.first_name || '';
    document.getElementById('pf-last-name').value = this.user.last_name || '';
    document.getElementById('pf-username').value = this.user.username || '';
    document.getElementById('pf-bio').value = this.user.bio || '';
    document.getElementById('pf-birthday').value = this.user.birthday || '';
    const initials = (this.user.first_name?.[0] || this.user.username?.[0] || '?').toUpperCase();
    document.getElementById('avatar-initials').textContent = initials;
  },

  /* ---------- Modal ---------- */
  
  bindSearch() {
    const btn = document.getElementById('search-btn');
    const overlay = document.getElementById('search-overlay');
    const input = document.getElementById('global-search-input');
    const closeBtn = document.getElementById('search-close');
    const resultsEl = document.getElementById('search-results');
    const emptyEl = document.getElementById('search-empty');
    if (!btn || !overlay) return;

    let timer = null;

    const open = () => {
      overlay.classList.remove('hidden');
      setTimeout(() => input.focus(), 50);
    };
    const close = () => {
      overlay.classList.add('hidden');
      input.value = '';
      resultsEl.innerHTML = '';
      emptyEl.classList.add('hidden');
    };

    btn.addEventListener('click', (e) => { e.stopPropagation(); open(); });
    closeBtn?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 1) {
        resultsEl.innerHTML = '';
        emptyEl.classList.add('hidden');
        return;
      }
      timer = setTimeout(async () => {
        try {
          const res = await fetch('/api/search?q=' + encodeURIComponent(q), { credentials: 'include' });
          const data = await res.json();
          const results = data.results || [];
          resultsEl.innerHTML = '';
          if (results.length === 0) {
            emptyEl.classList.remove('hidden');
            return;
          }
          emptyEl.classList.add('hidden');
          for (const r of results) {
            const item = document.createElement('div');
            item.className = 'search-result-item';
            const name = r.name || r.username || 'Unknown';
            const initial = name[0].toUpperCase();
            const typeLabel = r.type === 'user' ? 'User' : r.type === 'group' ? 'Group' : 'Channel';
            item.innerHTML = `
              <div class="search-result-avatar">${this.escapeHtml(initial)}</div>
              <div class="search-result-body">
                <div class="search-result-name">${this.escapeHtml(name)}</div>
                <div class="search-result-meta">@${this.escapeHtml(r.username || '')} ${r.bio ? '· ' + this.escapeHtml(r.bio.slice(0, 40)) : ''}</div>
              </div>
              <span class="search-result-type">${typeLabel}</span>
            `;
            item.addEventListener('click', async () => {
              close();
              if (r.type === 'user') {
                await this.startPrivateChat(r.username);
              } else {
                // Open group/channel conversation
                await this.openConversation(r.id);
              }
            });
            resultsEl.appendChild(item);
          }
        } catch (err) {
          console.error(err);
          this.showToast('Search failed');
        }
      }, 220);
    });
  },

  bindModal() {
    const overlay = document.getElementById('modal-overlay');
    document.getElementById('modal-cancel').addEventListener('click', () => {
      overlay.classList.add('hidden');
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.add('hidden');
    });
    document.getElementById('modal-confirm').addEventListener('click', async () => {
      const username = document.getElementById('modal-input').value.trim().replace(/^@/, '');
      const errEl = document.getElementById('modal-error');
      errEl.textContent = '';
      if (!username) {
        errEl.textContent = 'Enter a username';
        return;
      }
      await this.startPrivateChat(username);
      overlay.classList.add('hidden');
    });
    document.getElementById('modal-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('modal-confirm').click();
    });
  },

  openNewChatModal() {
    document.getElementById('modal-input').value = '';
    document.getElementById('modal-error').textContent = '';
    document.getElementById('modal-overlay').classList.remove('hidden');
    setTimeout(() => document.getElementById('modal-input').focus(), 100);
  },

  /* ---------- Conversation ---------- */
  bindConversation() {
    document.getElementById('back-btn').addEventListener('click', () => {
      if (this.currentConversation) {
        this.socket?.emit('leave_conversation', this.currentConversation.id);
      }
      document.getElementById('conversation-screen').classList.remove('active');
      this.currentConversation = null;
      this.replyTo = null;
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

  connectSocket() {
    if (this.socket) this.socket.disconnect();
    this.socket = io({ withCredentials: true });

    this.socket.on('connect', () => console.log('Socket connected'));

    this.socket.on('new_message', (msg) => {
      if (this.currentConversation && msg.conversation_id === this.currentConversation.id) {
        this.appendMessage(msg);
      }
      this.loadChats();
    });

    this.socket.on('message_deleted', (data) => {
      if (this.currentConversation && data.conversation_id === this.currentConversation.id) {
        const el = document.querySelector('[data-msg-id="' + data.id + '"]');
        if (el) {
          el.classList.add('deleting');
          setTimeout(() => el.remove(), 300);
        }
      }
    });

    this.socket.on('conversation_updated', () => this.loadChats());
  },

  async loadChats() {
    const list = document.getElementById('chat-list');
    const empty = document.getElementById('empty-chats');
    try {
      const res = await fetch('/api/conversations', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      const conversations = data.conversations || [];
      list.innerHTML = '';

      if (conversations.length === 0) {
        empty.style.display = 'flex';
        return;
      }
      empty.style.display = 'none';

      for (const c of conversations) {
        const item = document.createElement('div');
        item.className = 'chat-item';
        item.dataset.id = c.id;
        const initials = (c.title || c.username || '?')[0].toUpperCase();
        const timeStr = c.last_message_at
          ? new Date(c.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';
        const preview = c.last_message
          ? this.escapeHtml(c.last_message).slice(0, 60)
          : '<span style="opacity:0.55">No messages yet</span>';
        const unread = c.unread_count > 0
          ? '<span class="unread-badge">' + (c.unread_count > 99 ? '99+' : c.unread_count) + '</span>'
          : '';

        item.innerHTML =
          '<div class="chat-item-avatar">' + initials + '</div>' +
          '<div class="chat-item-body">' +
            '<div class="chat-item-top">' +
              '<span class="chat-item-name">' + this.escapeHtml(c.title || 'Chat') + '</span>' +
              '<span class="chat-item-time">' + timeStr + '</span>' +
            '</div>' +
            '<div class="chat-item-preview">' + preview + '</div>' +
          '</div>' + unread;

        item.addEventListener('click', () => this.openConversation(c.id));
        list.appendChild(item);
      }
    } catch (err) {
      console.error(err);
      empty.style.display = 'flex';
    }
  },

  async openConversation(conversationId) {
    try {
      const res = await fetch('/api/conversations/' + conversationId, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      this.currentConversation = data.conversation;

      const title = data.conversation.title || data.conversation.username || 'Chat';
      document.getElementById('chat-title').textContent = title;
      document.getElementById('chat-avatar').textContent = title[0].toUpperCase();
      document.getElementById('chat-status').textContent =
        data.conversation.type === 'saved' ? 'Saved Messages' :
        data.conversation.type === 'private' ? '@' + (data.conversation.other_user?.username || '') : '';

      this.socket?.emit('join_conversation', conversationId);

      const msgRes = await fetch('/api/conversations/' + conversationId + '/messages?limit=80', {
        credentials: 'include'
      });
      const msgData = await msgRes.json();
      const container = document.getElementById('messages-area') || document.getElementById('messages-container');
      container.innerHTML = '';
      (msgData.messages || []).forEach(m => this.appendMessage(m, false));
      container.scrollTop = container.scrollHeight;

      this.showConversation();
    } catch (err) {
      console.error(err);
      this.showToast('Could not open conversation');
    }
  },

  async openSavedMessages() {
    try {
      const res = await fetch('/api/conversations/saved/me', { credentials: 'include' });
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      await this.openConversation(data.conversation.id);
    } catch (err) {
      this.showToast('Could not open Saved Messages');
    }
  },

  async startPrivateChat(username) {
    try {
      const res = await fetch('/api/conversations/private', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username })
      });
      const data = await res.json();
      if (!res.ok) {
        this.showToast(data.error || 'User not found');
        return;
      }
      await this.openConversation(data.conversation.id);
    } catch (err) {
      this.showToast('Failed to start chat');
    }
  },

  sendMessage() {
    const input = document.getElementById('message-input');
    const text = input.value.trim();
    if (!text || !this.currentConversation) return;
    input.value = '';
    input.style.height = 'auto';

    if (this.socket && this.socket.connected) {
      this.socket.emit('send_message', {
        conversation_id: this.currentConversation.id,
        content: text,
        reply_to_id: this.replyTo?.id || null
      }, (ack) => {
        if (ack?.error) {
          this.showToast(ack.error);
          input.value = text;
        } else if (ack?.message) {
          this.appendMessage(ack.message);
        }
      });
    } else {
      fetch('/api/conversations/' + this.currentConversation.id + '/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content: text, reply_to_id: this.replyTo?.id || null })
      })
        .then(r => r.json())
        .then(data => {
          if (data.message) this.appendMessage(data.message);
          else this.showToast(data.error || 'Failed to send');
        })
        .catch(() => this.showToast('Network error'));
    }
    this.replyTo = null;
  },

  appendMessage(msg, animate) {
    if (animate === undefined) animate = true;
    const container = document.getElementById('messages-area') || document.getElementById('messages-container');
    const isOutgoing = msg.sender_id === this.user?.id;
    const div = document.createElement('div');
    div.className = 'message ' + (isOutgoing ? 'outgoing' : 'incoming');
    if (!animate) div.style.animation = 'none';
    div.dataset.msgId = msg.id;

    const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let replyHtml = '';
    if (msg.reply_to) {
      const replyName = msg.reply_to.sender_first_name || msg.reply_to.sender_username || '';
      replyHtml = '<div class="reply-preview"><strong>' + this.escapeHtml(replyName) + '</strong><span>' +
        this.escapeHtml((msg.reply_to.content || '').slice(0, 80)) + '</span></div>';
    }

    div.innerHTML = replyHtml +
      '<div class="msg-content">' + this.linkify(this.escapeHtml(msg.content || '')) + '</div>' +
      '<div class="time">' + time + '</div>';

    if (isOutgoing) {
      div.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (confirm('Delete this message?')) this.deleteMessage(msg.id);
      });
    }

    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  },

  async deleteMessage(messageId) {
    try {
      const res = await fetch(
        '/api/conversations/' + this.currentConversation.id + '/messages/' + messageId,
        { method: 'DELETE', credentials: 'include' }
      );
      if (!res.ok) {
        const data = await res.json();
        this.showToast(data.error || 'Delete failed');
      }
    } catch (e) {
      this.showToast('Delete failed');
    }
  },

  linkify(text) {
    return text
      .replace(/@([a-z][a-z0-9_]{2,31})/gi, '<span class="msg-link-user">@$1</span>')
      .replace(/(https?:\/\/[^\s]+)/gi, '<span class="msg-link-external">$1</span>');
  },

  escapeHtml(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  },

  showToast(msg) {
    let toast = document.getElementById('toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = '1';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.style.opacity = '0'; }, 2800);
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
