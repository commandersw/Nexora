# Nexora

**Next-Generation Minimal Messenger**

A premium, local-first messaging platform with a luxury dark glass design.  
Built to run on Android via Termux and designed for future multi-user public deployment.

---

## Vision

Nexora delivers a clean, minimal, and luxurious messaging experience inspired by the capabilities of modern messengers while establishing its own original visual identity.

- Minimal & premium dark theme
- Glassmorphism UI with careful motion
- Full private messaging, groups, channels, and Saved Messages
- Real-time communication via Socket.IO
- SQLite local-first database
- Runs directly on Android Termux

---

## Current Status (v1.0 Foundation)

This is the **production foundation** of Nexora.

### Implemented

- Complete project structure
- SQLite schema with proper relations, indexes, and foreign keys
- Database migration system (non-destructive)
- User registration & login (bcrypt password hashing)
- Secure session management with cookies
- Rate limiting & basic security middleware
- Global unique username namespace
- Automatic creation of Saved Messages conversation on registration
- Luxury dark glass frontend (mobile-first)
- Auth screens (Login / Register)
- Main shell with bottom navigation (Chats / Profile / Settings)
- Floating glass top menu (New Group / New Channel / Saved Messages)
- Conversation view shell with message composer
- Socket.IO server with authentication support
- PWA-ready structure

### Next iterations (actively expanding)

- Full conversation & messaging API
- Real-time message delivery end-to-end
- Group & Channel creation flows
- Media uploads (images, files, voice)
- Message replies, deletion with destruction FX
- Privacy settings enforcement
- Administrator permission system
- Invitation links
- Active sessions management
- Chat backgrounds
- Full test suite

---

## Requirements

- Node.js ≥ 18
- npm
- (For Termux) `pkg install nodejs git`

---

## Installation on Android Termux

\`\`\`bash
pkg update && pkg upgrade
pkg install nodejs git

git clone https://github.com/commandersw/Nexora.git
cd Nexora

npm install
npm run db:migrate
npm start
\`\`\`

Then open in your browser:

\`\`\`
http://127.0.0.1:3000
\`\`\`

### Access from other devices on the same Wi-Fi

Start the server with:

\`\`\`bash
HOST=0.0.0.0 npm start
\`\`\`

Then visit \`http://YOUR_PHONE_IP:3000\` from another device.

> **Note**: A local SQLite instance is single-node. For a true multi-user public service you will later need a shared database and proper networking configuration.

---

## Development

\`\`\`bash
cp .env.example .env
npm install
npm run db:migrate
npm run dev          # or npm start
\`\`\`

### Useful scripts

| Command              | Description                    |
|----------------------|--------------------------------|
| \`npm start\`          | Start the server               |
| \`npm run db:migrate\` | Apply database migrations      |
| \`npm run dev\`        | Start with file watching       |

---

## Project Structure

\`\`\`
Nexora/
├── public/                 # Frontend (static)
│   ├── css/
│   ├── js/
│   ├── index.html
│   └── manifest.json
├── server/
│   ├── db/
│   │   ├── database.js
│   │   ├── migrate.js
│   │   └── schema.sql
│   ├── middleware/
│   ├── routes/
│   ├── services/
│   ├── socket/
│   ├── utils/
│   └── index.js
├── data/                   # Runtime data (gitignored)
│   ├── nexora.db
│   └── uploads/
├── package.json
├── .env.example
└── README.md
\`\`\`

---

## Security Notes

- Passwords are hashed with bcrypt
- Sessions use hashed tokens stored in the database
- HttpOnly cookies
- Rate limiting on auth endpoints
- Helmet security headers
- Prepared statements against SQL injection
- Input validation on usernames and registration data

---

## Design System

| Token              | Value                        |
|--------------------|------------------------------|
| Background         | \`#08090C\`                    |
| Secondary BG       | \`#101116\`                    |
| Glass              | \`rgba(255,255,255,0.045)\`    |
| Glass border       | \`rgba(255,255,255,0.09)\`     |
| Text               | \`#F5F5F7\`                    |
| Secondary text     | \`#858792\`                    |
| Usernames          | Blue \`#5B9FFF\`               |
| Internal links     | Purple \`#B48EFF\`             |
| External links     | Red \`#FF6B6B\`                |
| Success            | Green \`#4ADE80\`              |

All icons are custom SVG. No emoji icons are used in the interface.

---

## License

MIT

---

**Nexora** — Built for clarity, speed, and presence.
