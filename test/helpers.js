'use strict';
// Shared test setup: a real server on a random port with its own database.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createApp } = require('../server');
const { QUIZ, TAGS } = require('../public/content.js');

async function startApp(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-'));
  const app = createApp({ dataDir: dir, botDelay: 0.01, authLimit: 1000, demoLimit: 1000, translator: null, ...opts });
  await new Promise(r => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const stop = async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { app, base, stop };
}

function client(base) {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const h = { 'x-relay': '1', ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + (p.startsWith('/u/') ? '' : '/api') + p, { method, headers: h, body: payload });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    const out = ct.includes('json') ? await r.json() : ct.includes('text/') ? await r.text() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, body: out, headers: r.headers };
  };
  return { call, get cookie() { return cookie; } };
}

const correct = k => QUIZ[k].qs.map(q => q.c);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0;

/** A signed-up, onboarded member. `unlock` passes the founder test so they can organize. */
async function member(base, { name, roles = ['founder'], offers = [], needs = [], unlock = true } = {}) {
  const c = client(base);
  n++;
  const r = await c.call('POST', '/auth/signup', { name: name || `Member ${n}`, email: `m${n}.${Date.now()}@example.test`, password: 'longenough1', terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = await c.call('PATCH', '/me', { onboarded: true, roles, offers, needs });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  if (unlock) await c.call('POST', '/tests/founder', { answers: correct('founder') });
  c.id = p.body.state.me.id;
  c.state = async () => (await c.call('GET', '/state')).body.state;
  c.collab = async id => (await c.state()).collabs.find(x => x.id === id);
  return c;
}

const later = '2099-01-01';
const ok = (r, msg) => { assert.equal(r.status, 200, (msg ? msg + ': ' : '') + JSON.stringify(r.body)); return r.body; };

module.exports = { startApp, client, member, correct, sleep, later, ok, TAGS };
