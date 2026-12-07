'use strict';

const fs = require('fs');
const path = require('path');
const { getDb, closeDb } = require('./database');

const MIGRATIONS_DIR = path.join(__dirname, '../migrations');
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

function runMigrations() {
  const db = getDb();

  // Ensure migrations table exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Apply base schema if never applied
  const baseApplied = db.prepare(
    'SELECT 1 FROM schema_migrations WHERE name = ?'
  ).get('000_base_schema');

  if (!baseApplied) {
    console.log('Applying base schema...');
    const schema = fs.readFileSync(SCHEMA_FILE, 'utf8');
    db.exec(schema);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run('000_base_schema');
    console.log('Base schema applied.');
  }

  // Apply numbered migration files
  if (fs.existsSync(MIGRATIONS_DIR)) {
    const files = fs.readdirSync(MIGRATIONS_DIR)
      .filter(f => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const name = file.replace(/\.sql$/, '');
      const already = db.prepare(
        'SELECT 1 FROM schema_migrations WHERE name = ?'
      ).get(name);

      if (!already) {
        console.log(`Applying migration: ${name}`);
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
        console.log(`Migration ${name} applied.`);
      }
    }
  }

  try { require('./ensureColumns').ensureColumns(); } catch (e) { console.warn('ensureColumns:', e.message); }
  console.log('All migrations complete.');
  if (require.main === module) {
  closeDb();
  }
}

if (require.main === module) {
  try {
    runMigrations();
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

module.exports = { runMigrations };
