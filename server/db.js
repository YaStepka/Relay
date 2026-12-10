'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE COLLATE NOCASE,
  pw_hash     TEXT,
  kind        TEXT NOT NULL DEFAULT 'member' CHECK(kind IN ('member','seed','demo')),
  profile     TEXT NOT NULL DEFAULT '{}',
  onboarded   INTEGER NOT NULL DEFAULT 0,
  beginner    INTEGER NOT NULL DEFAULT 1,
  pledge      INTEGER NOT NULL DEFAULT 0,
  base_collabs INTEGER NOT NULL DEFAULT 0,
  base_rating REAL,
  created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- people a user connected with (swipe right / super, or sent a proposal)
CREATE TABLE IF NOT EXISTS connections(
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, target_id)
);
-- the swipe history of the deck, in order (rewind pops the last one)
CREATE TABLE IF NOT EXISTS swipes(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK(kind IN ('like','pass','super')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS swipes_user ON swipes(user_id, id);

-- a collaboration between two users. "a" opened it; proposer_id is whoever made the latest offer.
CREATE TABLE IF NOT EXISTS collabs(
  id            TEXT PRIMARY KEY,
  a_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  proposer_id   TEXT NOT NULL,
  title         TEXT NOT NULL,
  type          TEXT NOT NULL,
  give_a        TEXT NOT NULL,
  give_b        TEXT NOT NULL,
  deliv         TEXT NOT NULL,
  deadline      TEXT NOT NULL,
  cash          INTEGER NOT NULL DEFAULT 0,
  cash_payer_id TEXT,
  status        TEXT NOT NULL CHECK(status IN ('proposed','agreement','active','done','declined')),
  agree_a       INTEGER NOT NULL DEFAULT 0,
  agree_b       INTEGER NOT NULL DEFAULT 0,
  rating_a      INTEGER,          -- a's rating of b
  rating_b      INTEGER,          -- b's rating of a
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS collabs_a ON collabs(a_id);
CREATE INDEX IF NOT EXISTS collabs_b ON collabs(b_id);

CREATE TABLE IF NOT EXISTS tasks(
  id        TEXT PRIMARY KEY,
  collab_id TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  pos       INTEGER NOT NULL,
  text      TEXT NOT NULL,
  done      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS tasks_collab ON tasks(collab_id, pos);

CREATE TABLE IF NOT EXISTS messages(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  collab_id  TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  sender_id  TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_collab ON messages(collab_id, id);

CREATE TABLE IF NOT EXISTS files(
  id          TEXT PRIMARY KEY,
  collab_id   TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  uploader_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  stored      INTEGER NOT NULL DEFAULT 1,  -- 0 for sample files that have no bytes
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS files_collab ON files(collab_id);

CREATE TABLE IF NOT EXISTS offers(
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  need       TEXT NOT NULL,
  offer      TEXT NOT NULL,
  deliv      TEXT NOT NULL,
  type       TEXT NOT NULL,
  people     INTEGER NOT NULL DEFAULT 1,
  deadline   TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS offers_user ON offers(user_id);

CREATE TABLE IF NOT EXISTS customers(
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  src        TEXT NOT NULL,
  amt        INTEGER NOT NULL DEFAULT 0,
  date       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS customers_user ON customers(user_id);

CREATE TABLE IF NOT EXISTS mission_progress(
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission_id TEXT NOT NULL,
  value      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id, mission_id)
);

CREATE TABLE IF NOT EXISTS tests(
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key     TEXT NOT NULL,
  best    INTEGER,
  total   INTEGER,
  last    INTEGER,
  role    TEXT,
  PRIMARY KEY(user_id, key)
);

CREATE TABLE IF NOT EXISTS reads(
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idx     INTEGER NOT NULL,
  PRIMARY KEY(user_id, idx)
);

CREATE TABLE IF NOT EXISTS activity(
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_user ON activity(user_id, id);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
  db.exec(SCHEMA);
  db.tx = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  // cache prepared statements by SQL text
  const cache = new Map();
  db.q = sql => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  return db;
}

const newId = (n = 12) => crypto.randomBytes(n).toString('base64url').slice(0, n);

module.exports = { open, newId };
