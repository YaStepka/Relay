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

-- a collaboration: a team project with an organizer and 2 to 5 members. A 1-1 deal is a team of two.
CREATE TABLE IF NOT EXISTS collabs(
  id            TEXT PRIMARY KEY,
  organizer_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  type          TEXT NOT NULL,
  shape         TEXT NOT NULL DEFAULT 'pair' CHECK(shape IN ('pair','squad','relay','pool','circle')),
  deliv         TEXT NOT NULL DEFAULT '',
  deadline      TEXT NOT NULL,
  status        TEXT NOT NULL CHECK(status IN ('forming','agreement','active','done','declined')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  done_at       INTEGER
);
CREATE INDEX IF NOT EXISTS collabs_org ON collabs(organizer_id);

-- one row per person in a project, with their own terms
CREATE TABLE IF NOT EXISTS collab_members(
  collab_id   TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pos         INTEGER NOT NULL,
  role        TEXT,
  gives       TEXT NOT NULL DEFAULT '',
  gets        TEXT NOT NULL DEFAULT '',
  gives_to    TEXT,                 -- for circles and relays: who receives what this member gives
  cash        INTEGER NOT NULL DEFAULT 0,  -- what the organizer pays this member
  state       TEXT NOT NULL CHECK(state IN ('invited','countered','applied','joined','declined','left')),
  agreed      INTEGER NOT NULL DEFAULT 0,
  part_done   INTEGER NOT NULL DEFAULT 0,
  show_files  INTEGER NOT NULL DEFAULT 0,  -- consent to show this project's files on public portfolios
  spot_id     TEXT,
  last_active INTEGER NOT NULL,
  PRIMARY KEY(collab_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON collab_members(user_id);

-- places in a team that still need someone
CREATE TABLE IF NOT EXISTS collab_spots(
  id        TEXT PRIMARY KEY,
  collab_id TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  need      TEXT,
  role      TEXT,
  gives     TEXT NOT NULL DEFAULT '',
  gets      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS spots_collab ON collab_spots(collab_id);

CREATE TABLE IF NOT EXISTS tasks(
  id        TEXT PRIMARY KEY,
  collab_id TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  pos       INTEGER NOT NULL,
  text      TEXT NOT NULL,
  done      INTEGER NOT NULL DEFAULT 0,
  owner_id  TEXT,
  waits_on  TEXT
);
CREATE INDEX IF NOT EXISTS tasks_collab ON tasks(collab_id, pos);

CREATE TABLE IF NOT EXISTS ratings(
  collab_id  TEXT NOT NULL REFERENCES collabs(id) ON DELETE CASCADE,
  rater_id   TEXT NOT NULL,
  ratee_id   TEXT NOT NULL,
  stars      INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
  review     TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY(collab_id, rater_id, ratee_id)
);
CREATE INDEX IF NOT EXISTS ratings_ratee ON ratings(ratee_id);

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

-- proof cards: from a finished project (verified) or outside work (self-reported, optionally partner-confirmed)
CREATE TABLE IF NOT EXISTS portfolio_items(
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  collab_id  TEXT REFERENCES collabs(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  summary    TEXT NOT NULL DEFAULT '',
  result     TEXT NOT NULL DEFAULT '',
  link       TEXT NOT NULL DEFAULT '',
  files      TEXT NOT NULL DEFAULT '[]',
  visible    INTEGER NOT NULL DEFAULT 1,
  pos        INTEGER NOT NULL DEFAULT 0,
  partner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  confirm    TEXT NOT NULL DEFAULT 'none' CHECK(confirm IN ('none','pending','confirmed','disputed')),
  sample     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS portfolio_user ON portfolio_items(user_id, pos);
CREATE UNIQUE INDEX IF NOT EXISTS portfolio_collab ON portfolio_items(user_id, collab_id) WHERE collab_id IS NOT NULL;

-- machine translations of chat messages, one per message and reader language
CREATE TABLE IF NOT EXISTS message_translations(
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  lang       TEXT NOT NULL,
  text       TEXT NOT NULL,
  src        TEXT NOT NULL,  -- the language the message was written in
  PRIMARY KEY(message_id, lang)
);

-- machine-translated interface labels, cached per language
CREATE TABLE IF NOT EXISTS ui_translations(
  lang TEXT NOT NULL,
  key  TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY(lang, key)
);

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
  collab_id  TEXT REFERENCES collabs(id) ON DELETE SET NULL,  -- the project that brought this customer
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

const VERSION = 2;
// Version 1 stored collaborations as fixed pairs (a_id, b_id). Version 2 stores teams. There was no
// production data yet, so old pair collaborations are dropped; demo accounts are rebuilt on next visit.
function migrate(db) {
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v >= VERSION) return;
  const old = db.prepare("SELECT 1 FROM pragma_table_info('collabs') WHERE name='a_id'").get();
  if (old) {
    db.exec('PRAGMA foreign_keys=OFF');
    db.exec('DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS messages; DROP TABLE IF EXISTS tasks; DROP TABLE IF EXISTS collabs;');
    db.exec("DELETE FROM users WHERE kind='demo'");
    db.exec('PRAGMA foreign_keys=ON');
  }
}

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
  migrate(db);
  db.exec(SCHEMA);
  const cols = db.prepare('PRAGMA table_info(customers)').all().map(c => c.name);
  if (!cols.includes('collab_id')) db.exec('ALTER TABLE customers ADD COLUMN collab_id TEXT REFERENCES collabs(id) ON DELETE SET NULL');
  db.exec(`PRAGMA user_version=${VERSION}`);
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
