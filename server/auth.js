'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const SESSION_DAYS = 30;
const COOKIE = 'relay_sid';
const KEYLEN = 64;

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, KEYLEN, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
// Used when the email is unknown, so a login takes the same time either way.
const DUMMY = 'scrypt$' + crypto.randomBytes(16).toString('base64url') + '$' + crypto.randomBytes(KEYLEN).toString('base64url');

async function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored || DUMMY).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await scrypt(pw, Buffer.from(salt, 'base64url'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got) && !!stored;
}

const sha = t => crypto.createHash('sha256').update(t).digest('base64url');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.q('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}
function sessionUser(db, token) {
  if (!token) return null;
  const row = db.q(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).get(sha(token), Date.now());
  return row || null;
}
function destroySession(db, token) { if (token) db.q('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); }

function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookieHeader(token, secure) {
  const base = `${COOKIE}=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return token ? `${base}; Max-Age=${SESSION_DAYS * 86400}` : `${base}; Max-Age=0`;
}

// Simple fixed-window limiter, in memory (one process).
function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, windowMs).unref();
  return key => {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    h.n++;
    return h.n <= max;
  };
}

module.exports = { hashPassword, verifyPassword, createSession, sessionUser, destroySession, parseCookies, cookieHeader, limiter, COOKIE };
