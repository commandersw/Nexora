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
    this.bindContextMenu();
    this.bindCreateModal();
    this.bindReplyBar();

    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        this.user = data.user;
        this.showMain();
        this.connectSocket();
        try { this.connectSocket(); } catch (e) { console.warn(e); }
        try { await this.loadChats(); } catch (e) { console.warn('loadChats', e); }
        try { this.fillProfileForm(); } catch (e) {}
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
      const btn = form.querySelector('button[type="submit"]');
      errorEl.textContent = '';
      if (btn) { btn.disabled = true; btn.dataset._t = btn.textContent; btn.textContent = 'Signing in…'; }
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
        let data = {};
        try { data = await res.json(); } catch (e) { data = { error: 'Invalid server response (' + res.status + ')' }; }
        if (!res.ok) { errorEl.textContent = data.error || ('Login failed (' + res.status + ')'); return; }
        this.user = data.user;
        this.showMain();
        try { this.connectSocket(); } catch (e) {}
        try { await this.loadChats(); } catch (e) { console.warn(e); }
        try { this.fillProfileForm(); } catch (e) {}
      } catch (err) {
        console.error('Login error:', err);
        errorEl.textContent = err.name === 'TypeError' ? 'Cannot reach server' : ('Error: ' + (err.message || 'Network error'));
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset._t || 'Sign In'; }
      }
    });

    document.getElementById('register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const errorEl = document.getElementById('register-error');
      const btn = form.querySelector('button[type="submit"]');
      errorEl.textContent = '';
      if (btn) { btn.disabled = true; btn.dataset._t = btn.textContent; btn.textContent = 'Creating…'; }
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
        let data = {};
        try { data = await res.json(); } catch (e) { data = { error: 'Invalid server response (' + res.status + ')' }; }
        if (!res.ok) { errorEl.textContent = data.error || ('Registration failed (' + res.status + ')'); return; }
        this.user = data.user;
        this.showMain();
        try { this.connectSocket(); } catch (e) {}
        try { await this.loadChats(); } catch (e) { console.warn(e); }
        try { this.fillProfileForm(); } catch (e) {}
      } catch (err) {
        console.error('Register error:', err);
        errorEl.textContent = err.name === 'TypeError' ? 'Cannot reach server' : ('Error: ' + (err.message || 'Network error'));
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset._t || 'Create Account'; }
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
    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      this.user = null;
      if (this.socket) this.socket.disconnect();
      this.showAuth();
    });

    document.getElementById('profile-form')?.addEventListener('submit', async (e) => {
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

    // Avatar upload
    const avBtn = document.getElementById('change-avatar-btn');
    const avInput = document.getElementById('avatar-file-input');
    avBtn?.addEventListener('click', () => avInput?.click());
    avInput?.addEventListener('change', async () => {
      const file = avInput.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        this.showToast('Image must be under 5MB');
        return;
      }
      // Preview
      const url = URL.createObjectURL(file);
      const av = document.getElementById('profile-avatar');
      if (av) {
        av.innerHTML = '<img src="' + url + '" alt="">';
      }
      const fd = new FormData();
      fd.append('avatar', file);
      try {
        const res = await fetch('/api/profile/avatar', { method: 'POST', credentials: 'include', body: fd });
        const data = await res.json();
        if (!res.ok) {
          this.showToast(data.error || 'Upload failed');
          this.fillProfileForm();
          return;
        }
        if (this.user) this.user.avatar_path = data.avatar_path;
        this.fillProfileForm();
        this.showToast('Avatar updated');
      } catch (e) {
        this.showToast('Upload failed');
        this.fillProfileForm();
      }
      avInput.value = '';
    });

    // Banner upload
    const bnBtn = document.getElementById('change-banner-btn');
    const bnInput = document.getElementById('banner-file-input');
    bnBtn?.addEventListener('click', () => bnInput?.click());
    bnInput?.addEventListener('change', async () => {
      const file = bnInput.files?.[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        this.showToast('Banner must be under 8MB');
        return;
      }
      const url = URL.createObjectURL(file);
      const banner = document.getElementById('profile-banner');
      if (banner) banner.style.backgroundImage = 'url(' + url + ')';
      const fd = new FormData();
      fd.append('banner', file);
      try {
        const res = await fetch('/api/profile/banner', { method: 'POST', credentials: 'include', body: fd });
        const data = await res.json();
        if (!res.ok) {
          this.showToast(data.error || 'Banner upload failed');
          this.fillProfileForm();
          return;
        }
        if (this.user) this.user.banner_path = data.banner_path;
        this.fillProfileForm();
        this.showToast('Banner updated');
      } catch (e) {
        this.showToast('Banner upload failed');
        this.fillProfileForm();
      }
      bnInput.value = '';
    });

    this.bindSettings();
  },

  fillProfileForm() {
    if (!this.user) return;
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };
    set('pf-first-name', this.user.first_name);
    set('pf-last-name', this.user.last_name);
    set('pf-username', this.user.username);
    set('pf-bio', this.user.bio);
    set('pf-birthday', this.user.birthday);
    const initials = (this.user.first_name?.[0] || this.user.username?.[0] || '?').toUpperCase();
    const av = document.getElementById('profile-avatar');
    if (av) {
      if (this.user.avatar_path) {
        av.innerHTML = '<img src="' + this.user.avatar_path + '" alt="">';
      } else {
        av.innerHTML = '<span id="avatar-initials">' + initials + '</span>';
      }
    }
    const banner = document.getElementById('profile-banner');
    if (banner) {
      if (this.user.banner_path) {
        banner.style.backgroundImage = 'url(' + this.user.banner_path + ')';
      } else {
        banner.style.backgroundImage = '';
      }
    }
  },

  bindSettings() {
    const home = document.getElementById('settings-home');
    const showPanel = (name) => {
      if (home) home.style.display = 'none';
      document.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
      const panel = document.getElementById('settings-panel-' + name);
      if (panel) panel.classList.add('active');
    };
    const showHome = () => {
      document.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));
      if (home) home.style.display = '';
    };
    document.querySelectorAll('[data-setting]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.setting;
        if (['privacy', 'appearance', 'account', 'chat', 'sessions'].includes(s)) showPanel(s);
      });
    });
    document.querySelectorAll('.settings-back').forEach(btn => {
      btn.addEventListener('click', showHome);
    });
    document.getElementById('goto-profile-btn')?.addEventListener('click', () => {
      document.querySelector('.nav-item[data-tab="profile"]')?.click();
    });
    document.getElementById('save-appearance-btn')?.addEventListener('click', () => {
      const bg = document.getElementById('appearance-bg')?.value || 'default';
      localStorage.setItem('nexora_appearance_bg', bg);
      this.applyAppearance(bg);
      this.showToast('Appearance saved');
    });
    document.getElementById('save-chat-bg-btn')?.addEventListener('click', () => {
      const bg = document.getElementById('chat-bg-select')?.value || 'default';
      localStorage.setItem('nexora_chat_bg', bg);
      this.applyChatBg(bg);
      this.showToast('Chat background saved');
    });
    document.getElementById('save-privacy-btn')?.addEventListener('click', async () => {
      // Persist locally until privacy API exists; structure ready
      const prefs = {
        last_seen: document.getElementById('priv-last-seen')?.value,
        profile: document.getElementById('priv-profile')?.value,
        bio: document.getElementById('priv-bio')?.value
      };
      localStorage.setItem('nexora_privacy', JSON.stringify(prefs));
      this.showToast('Privacy preferences saved');
    });
    // restore
    const savedBg = localStorage.getItem('nexora_appearance_bg');
    if (savedBg) this.applyAppearance(savedBg);
    const chatBg = localStorage.getItem('nexora_chat_bg');
    if (chatBg) this.applyChatBg(chatBg);
  },

  applyAppearance(bg) {
    const el = document.querySelector('.bg-ambient');
    if (!el) return;
    if (bg === 'deep') el.style.opacity = '0.35';
    else if (bg === 'midnight') el.style.filter = 'hue-rotate(20deg) brightness(0.9)';
    else { el.style.opacity = ''; el.style.filter = ''; }
  },

  applyChatBg(bg) {
    const screen = document.getElementById('conversation-screen');
    if (!screen) return;
    if (bg === 'deep') screen.style.background = '#06070a';
    else if (bg === 'midnight') screen.style.background = '#0a1020';
    else screen.style.background = '#0a0b10';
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

    if (!this._sendBound) {
      this._sendBound = true;
      document.getElementById('send-btn').addEventListener('click', () => this.sendMessage());
    }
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
    if (this._sending) return;
    this._sending = true;
    input.value = '';
    input.style.height = 'auto';

    if (this.socket && this.socket.connected) {
      this.socket.emit('send_message', {
        conversation_id: this.currentConversation.id,
        content: text,
        reply_to_id: this.replyTo?.id || null
      }, (ack) => {
        this._sending = false;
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
        .catch(() => this.showToast('Network error'))
        .finally(() => { this._sending = false; });
    }
    this.replyTo = null;
    document.getElementById('reply-bar')?.classList.add('hidden');
  },

  appendMessage(msg, animate) {
    if (animate === undefined) animate = true;
    const container = document.getElementById('messages-area') || document.getElementById('messages-container');
    if (!container || !msg || msg.id == null) return;
    // Deduplicate — critical for socket ACK + broadcast
    if (container.querySelector('[data-msg-id="' + msg.id + '"]')) return;
    const isOutgoing = msg.sender_id === this.user?.id;
    const div = document.createElement('div');
    div.className = 'message ' + (isOutgoing ? 'outgoing' : 'incoming');
    if (!animate) div.style.animation = 'none';
    div.dataset.msgId = msg.id;

    const time = this.formatTehran(msg.created_at);
    let replyHtml = '';
    if (msg.reply_to) {
      const replyName = msg.reply_to.sender_first_name || msg.reply_to.sender_username || '';
      replyHtml = '<div class="reply-preview"><strong>' + this.escapeHtml(replyName) + '</strong><span>' +
        this.escapeHtml((msg.reply_to.content || '').slice(0, 80)) + '</span></div>';
    }

    div.innerHTML = replyHtml +
      '<div class="msg-content">' + this.linkify(this.escapeHtml(msg.content || '')) + '</div>' +
      '<div class="time">' + time + '</div>';

    div._msgData = msg;
    if (msg.is_pinned) div.dataset.pinned = '1';

    // Reply preview click → scroll to original
    const rp = div.querySelector('.reply-preview');
    if (rp && msg.reply_to_id) {
      rp.style.cursor = 'pointer';
      rp.addEventListener('click', (e) => {
        e.stopPropagation();
        const target = container.querySelector('[data-msg-id="' + msg.reply_to_id + '"]');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('highlighted');
          setTimeout(() => target.classList.remove('highlighted'), 1200);
        }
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

  
  formatTehran(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('fa-IR', {
        timeZone: 'Asia/Tehran',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    } catch (e) {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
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
  },

  bindReplyBar() {
    document.getElementById('reply-bar-close')?.addEventListener('click', () => {
      this.replyTo = null;
      document.getElementById('reply-bar')?.classList.add('hidden');
    });
  },

  setReply(msg) {
    this.replyTo = msg;
    const bar = document.getElementById('reply-bar');
    const text = document.getElementById('reply-bar-text');
    if (bar && text) {
      const name = msg.sender_first_name || msg.sender_username || 'Message';
      text.textContent = 'Reply to ' + name + ': ' + (msg.content || '').slice(0, 60);
      bar.classList.remove('hidden');
    }
    document.getElementById('message-input')?.focus();
  },

  bindContextMenu() {
    const menu = document.getElementById('msg-ctx-menu');
    if (!menu) return;
    let longPressTimer = null;
    let targetMsg = null;
    let targetEl = null;

    const hide = () => {
      menu.classList.add('hidden');
      document.querySelectorAll('.message.highlighted').forEach(el => el.classList.remove('highlighted'));
      targetMsg = null;
      targetEl = null;
    };

    const show = (msg, el, x, y) => {
      targetMsg = msg;
      targetEl = el;
      el.classList.add('highlighted');
      const isMine = msg.sender_id === this.user?.id;
      const pinned = !!msg.is_pinned;
      menu.innerHTML = `
        <button data-act="reply">Reply</button>
        <button data-act="pin">${pinned ? 'Unpin' : 'Pin'}</button>
        <div class="ctx-divider"></div>
        <button data-act="delete" class="danger">Delete</button>
      `;
      menu.classList.remove('hidden');
      // position within viewport
      const pad = 12;
      const rect = menu.getBoundingClientRect();
      let left = x;
      let top = y;
      if (left + 180 > window.innerWidth - pad) left = window.innerWidth - 180 - pad;
      if (left < pad) left = pad;
      if (top + 160 > window.innerHeight - pad) top = y - 160;
      if (top < pad) top = pad;
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    };

    // Right click
    document.getElementById('messages-container')?.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.message');
      if (!el || !el.dataset.msgId) return;
      e.preventDefault();
      const id = Number(el.dataset.msgId);
      // find message data from DOM is limited; store on element
      const msg = el._msgData || { id, sender_id: el.classList.contains('outgoing') ? this.user?.id : 0, content: el.querySelector('.msg-content')?.textContent, is_pinned: el.dataset.pinned === '1' };
      show(msg, el, e.clientX, e.clientY);
    });

    // Long press
    document.getElementById('messages-container')?.addEventListener('touchstart', (e) => {
      const el = e.target.closest('.message');
      if (!el) return;
      const touch = e.touches[0];
      longPressTimer = setTimeout(() => {
        const msg = el._msgData || { id: Number(el.dataset.msgId), sender_id: el.classList.contains('outgoing') ? this.user?.id : 0, content: el.querySelector('.msg-content')?.textContent, is_pinned: el.dataset.pinned === '1' };
        show(msg, el, touch.clientX, touch.clientY);
      }, 480);
    }, { passive: true });

    document.getElementById('messages-container')?.addEventListener('touchend', () => clearTimeout(longPressTimer));
    document.getElementById('messages-container')?.addEventListener('touchmove', () => clearTimeout(longPressTimer));

    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target)) hide();
    });

    menu.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn || !targetMsg) return;
      const act = btn.dataset.act;
      const msg = targetMsg;
      const el = targetEl;
      hide();

      if (act === 'reply') {
        this.setReply(msg);
      } else if (act === 'pin') {
        try {
          const res = await fetch(`/api/conversations/${this.currentConversation.id}/messages/${msg.id}/pin`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ pinned: !msg.is_pinned })
          });
          const data = await res.json();
          if (!res.ok) this.showToast(data.error || 'Pin failed');
          else {
            msg.is_pinned = data.is_pinned;
            if (el) el.dataset.pinned = data.is_pinned ? '1' : '0';
            this.showToast(data.is_pinned ? 'Pinned' : 'Unpinned');
          }
        } catch (err) { this.showToast('Pin failed'); }
      } else if (act === 'delete') {
        this.openDeleteDialog(msg, el);
      }
    });

    // Delete dialog
    const dlg = document.getElementById('delete-dialog');
    document.getElementById('dlg-delete-cancel')?.addEventListener('click', () => dlg?.classList.add('hidden'));
    document.getElementById('dlg-delete-me')?.addEventListener('click', () => this.confirmDelete('me'));
    document.getElementById('dlg-delete-everyone')?.addEventListener('click', () => this.confirmDelete('everyone'));
  },

  openDeleteDialog(msg, el) {
    this._pendingDelete = { msg, el };
    document.getElementById('delete-dialog')?.classList.remove('hidden');
  },

  async confirmDelete(scope) {
    const dlg = document.getElementById('delete-dialog');
    dlg?.classList.add('hidden');
    const pending = this._pendingDelete;
    if (!pending) return;
    const { msg, el } = pending;
    this._pendingDelete = null;
    if (el) el.classList.add('deleting');
    try {
      const res = await fetch(`/api/conversations/${this.currentConversation.id}/messages/${msg.id}?scope=${scope}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) {
        el?.classList.remove('deleting');
        this.showToast(data.error || 'Delete failed');
        return;
      }
      // Wait for animation then remove
      setTimeout(() => {
        el?.remove();
      }, 4000);
    } catch (err) {
      el?.classList.remove('deleting');
      this.showToast('Delete failed');
    }
  },

  bindCreateModal() {
    const overlay = document.getElementById('create-modal');
    if (!overlay) return;
    let type = 'group';
    let isPublic = true;
    let step = 1;

    const showStep = (n) => {
      step = n;
      overlay.querySelectorAll('.create-step').forEach(s => {
        s.classList.toggle('active', Number(s.dataset.step) === n);
      });
    };

    const open = (preferredType) => {
      type = preferredType || 'group';
      isPublic = true;
      document.getElementById('create-name').value = '';
      document.getElementById('create-bio').value = '';
      document.getElementById('create-username').value = '';
      document.getElementById('create-username-status').textContent = '';
      overlay.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('active', b.dataset.type === type));
      overlay.querySelectorAll('[data-vis]').forEach(b => b.classList.toggle('active', b.dataset.vis === 'public'));
      document.getElementById('create-username-field').style.display = '';
      document.getElementById('create-modal-title').textContent = type === 'channel' ? 'New Channel' : 'New Group';
      showStep(1);
      overlay.classList.remove('hidden');
    };

    const close = () => overlay.classList.add('hidden');

    // Open from menu
    document.querySelectorAll('[data-action="new-group"], [data-action="new-channel"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        // override previous prompt handlers by stopping and opening modal
      });
    });

    // Re-bind menu actions for create
    const menu = document.getElementById('top-menu');
    if (menu) {
      menu.querySelectorAll('[data-action="new-group"], [data-action="new-channel"]').forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          menu.classList.add('hidden');
          open(btn.dataset.action === 'new-channel' ? 'channel' : 'group');
        };
      });
    }

    document.getElementById('create-cancel')?.addEventListener('click', close);
    overlay.querySelectorAll('[data-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        type = btn.dataset.type;
        overlay.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('active', b === btn));
        document.getElementById('create-modal-title').textContent = type === 'channel' ? 'New Channel' : 'New Group';
      });
    });
    overlay.querySelectorAll('[data-vis]').forEach(btn => {
      btn.addEventListener('click', () => {
        isPublic = btn.dataset.vis === 'public';
        overlay.querySelectorAll('[data-vis]').forEach(b => b.classList.toggle('active', b === btn));
        document.getElementById('create-username-field').style.display = isPublic ? '' : 'none';
      });
    });
    overlay.querySelectorAll('[data-next]').forEach(btn => {
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.next);
        if (n === 2) {
          showStep(2);
        } else if (n === 3) {
          const name = document.getElementById('create-name').value.trim();
          if (!name) { this.showToast('Name is required'); return; }
          showStep(3);
        } else if (n === 1) {
          showStep(1);
        }
      });
    });

    // username check
    let utimer;
    document.getElementById('create-username')?.addEventListener('input', () => {
      clearTimeout(utimer);
      const status = document.getElementById('create-username-status');
      const u = document.getElementById('create-username').value.trim();
      if (!u) { status.textContent = ''; return; }
      utimer = setTimeout(async () => {
        const endpoint = type === 'channel' ? '/api/channels/check-username' : '/api/groups/check-username';
        try {
          const res = await fetch(endpoint + '?username=' + encodeURIComponent(u), { credentials: 'include' });
          const data = await res.json();
          if (data.available) {
            status.textContent = 'Available';
            status.className = 'username-status ok';
          } else {
            status.textContent = 'Already taken';
            status.className = 'username-status bad';
          }
        } catch (e) {
          status.textContent = '';
        }
      }, 280);
    });

    document.getElementById('create-submit')?.addEventListener('click', async () => {
      const name = document.getElementById('create-name').value.trim();
      const bio = document.getElementById('create-bio').value.trim();
      const username = document.getElementById('create-username').value.trim();
      if (!name) { this.showToast('Name is required'); return; }
      if (isPublic && !username) { this.showToast('Username required for public'); return; }
      const endpoint = type === 'channel' ? '/api/channels' : '/api/groups';
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ name, bio, isPublic, username: isPublic ? username : undefined })
        });
        const data = await res.json();
        if (!res.ok) {
          this.showToast(data.error || 'Creation failed');
          return;
        }
        close();
        this.showToast((type === 'channel' ? 'Channel' : 'Group') + ' created');
        await this.loadChats();
        const id = (data.group || data.channel || {}).id;
        if (id) await this.openConversation(id);
      } catch (err) {
        this.showToast('Network error');
      }
    });
  },

};

document.addEventListener('DOMContentLoaded', () => App.init());
