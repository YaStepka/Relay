'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');
const { QUIZ } = require('../public/content.js');

let app, base, dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-'));
  app = createApp({ dataDir: dir, botDelay: 0.01, authLimit: 1000, demoLimit: 1000 });
  await new Promise(r => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, p, body, headers = {}) => {
    const h = { 'x-relay': '1', ...headers };
    if (cookie) h.cookie = cookie;
    let payload;
    if (Buffer.isBuffer(body)) payload = body;
    else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + '/api' + p, { method, headers: h, body: payload });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  return { call, get cookie() { return cookie; } };
}
const correct = k => QUIZ[k].qs.map(q => q.c);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function member(name, email) {
  const c = client();
  const r = await c.call('POST', '/auth/signup', { name, email, password: 'longenough1', terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await c.call('PATCH', '/me', { onboarded: true, roles: ['founder', 'creator'], offers: ['video'], needs: ['photography'] });
  return c;
}

test('serves the app and content with security headers', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await r.text(), /RELAY/);
  assert.equal((await fetch(base + '/content.js')).status, 200);
  assert.equal((await fetch(base + '/server/index.js')).status, 404);
  assert.equal((await fetch(base + '/data/relay.db')).status, 404);
});

test('rejects unauthenticated and cross-site requests', async () => {
  const c = client();
  assert.equal((await c.call('GET', '/state')).body.state, null);
  assert.equal((await c.call('POST', '/swipes', { target: 'tom', kind: 'like' })).status, 401);
  const r = await fetch(base + '/api/auth/demo', { method: 'POST' }); // no x-relay header
  assert.equal(r.status, 403);
});

test('signup validates, then login works; wrong password is generic', async () => {
  const c = client();
  let r = await c.call('POST', '/auth/signup', { name: 'Ann', email: 'bad', password: 'longenough1', terms: true });
  assert.equal(r.status, 400); assert.equal(r.body.field, 'email');
  r = await c.call('POST', '/auth/signup', { name: 'Ann', email: 'ann@example.com', password: 'short', terms: true });
  assert.equal(r.body.field, 'password');
  r = await c.call('POST', '/auth/signup', { name: 'Ann', email: 'ann@example.com', password: 'longenough1' });
  assert.equal(r.body.field, 'terms');
  r = await c.call('POST', '/auth/signup', { name: 'Ann', email: 'Ann@Example.com', password: 'longenough1', terms: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.state.me.name, 'Ann');
  assert.equal(r.body.state.onboarded, false);
  assert.ok(!JSON.stringify(r.body).includes('scrypt'), 'never leaks the hash');
  r = await c.call('POST', '/auth/signup', { name: 'Ann', email: 'ann@example.com', password: 'longenough1', terms: true });
  assert.equal(r.status, 409);

  await c.call('POST', '/auth/logout');
  assert.equal((await c.call('GET', '/state')).body.state, null);
  assert.equal((await c.call('POST', '/swipes', { target: 'tom', kind: 'like' })).status, 401);
  r = await c.call('POST', '/auth/login', { email: 'ann@example.com', password: 'wrongwrong' });
  assert.equal(r.status, 401); assert.equal(r.body.error, 'Email or password is wrong.');
  r = await c.call('POST', '/auth/login', { email: 'nobody@example.com', password: 'wrongwrong' });
  assert.equal(r.body.error, 'Email or password is wrong.');
  r = await c.call('POST', '/auth/login', { email: 'ANN@example.com', password: 'longenough1' });
  assert.equal(r.status, 200);
  assert.equal((await c.call('GET', '/state')).status, 200);
});

test('each demo visitor gets a private copy of the sample', async () => {
  const a = client(), b = client();
  const sa = (await a.call('POST', '/auth/demo')).body.state;
  const sb = (await b.call('POST', '/auth/demo')).body.state;
  assert.notEqual(sa.me.id, sb.me.id);
  assert.equal(sa.me.name, 'Alex Rivera');
  assert.ok(sa.collabs.length >= 5);
  assert.equal(sa.customers.length, 7);
  assert.ok(sa.customers.filter(x => x.collab).length >= 5, 'most sample customers are credited to a project');
  assert.ok(sa.people.every(p => p.sample), 'demo users only see sample profiles');
  assert.equal(sa.collabs.find(c => c.partner === 'leo').status, 'incoming');
  assert.equal(sa.collabs.find(c => c.partner === 'aisha').status, 'outgoing');
  await a.call('POST', '/customers', { name: 'Zed', src: 'Instagram', amt: 100 });
  assert.equal((await b.call('GET', '/state')).body.state.customers.length, 7, 'no shared state');
  const reset = await a.call('POST', '/me/reset');
  assert.equal(reset.body.state.customers.length, 7);
});

test('proposals are locked for beginners until a role test is passed (graded on the server)', async () => {
  const c = await member('Bo', 'bo@example.com');
  let r = await c.call('POST', '/collabs', { members: [{ user: 'emma', gives: 'x', gets: 'g' }], title: 'T', deliv: 'a, b', type: 'Product for content', deadline: '2099-01-01', cash: 0 });
  assert.equal(r.status, 403);
  const wrong = QUIZ.founder.qs.map(q => (q.c + 1) % q.a.length);
  r = await c.call('POST', '/tests/founder', { answers: wrong });
  assert.equal(r.body.result.score, 0);
  assert.equal(r.body.state.locked, true);
  r = await c.call('POST', '/tests/founder', { answers: correct('founder') });
  assert.equal(r.body.result.score, 5);
  assert.equal(r.body.state.locked, false);
  r = await c.call('POST', '/tests/founder', { answers: wrong });
  assert.equal(r.body.state.tests.founder.best, 5, 'best score is kept');
  r = await c.call('POST', '/tests/basics', { answers: [1, 1, 1, 0] });
  assert.equal(r.body.result.role, 'creator');
});

test('two real members collaborate end to end', async () => {
  const a = await member('Ava Stone', 'ava@example.com');
  const b = await member('Ben Hall', 'ben@example.com');
  await a.call('POST', '/tests/founder', { answers: correct('founder') });
  const bId = (await b.call('GET', '/state')).body.state.me.id;
  const aState = (await a.call('GET', '/state')).body.state;
  assert.ok(aState.people.some(p => p.id === bId && p.d === 1), 'members discover each other');

  // A proposes to B
  let r = await a.call('POST', '/collabs', { members: [{ user: bId, gives: 'Photos', gets: 'Cases', cash: 500 }], title: 'Swap', deliv: 'Shoot, Edit', type: 'Product for content', deadline: '2099-01-01' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  let cb = (await b.call('GET', '/state')).body.state.collabs.find(c => c.id === id);
  assert.equal(cb.status, 'incoming');
  assert.equal(cb.give, 'Photos'); assert.equal(cb.get, 'Cases'); assert.equal(cb.cashDir, 'get');
  assert.deepEqual(cb.tasks.map(t => t.t), ['Shoot', 'Edit', 'Final review']);

  // A cannot accept their own proposal; B counters; then A accepts the counter
  assert.equal((await a.call('POST', `/collabs/${id}/accept`)).status, 409);
  r = await b.call('POST', `/collabs/${id}/counter`, { gives: 'Photos + reel', gets: 'Cases', deadline: '2099-02-01', note: 'Adding a reel' });
  let ca = r.body.state && (await a.call('GET', '/state')).body.state.collabs.find(c => c.id === id);
  assert.equal(ca.status, 'incoming'); assert.equal(ca.get, 'Photos + reel'); assert.equal(ca.deadline, '2099-02-01');
  await a.call('POST', `/collabs/${id}/accept`, { member: bId });
  r = await a.call('POST', `/collabs/${id}/confirm`);
  assert.equal(r.body.activated, false);
  r = await b.call('POST', `/collabs/${id}/confirm`);
  assert.equal(r.body.activated, true);

  // messages, tasks, files
  await b.call('POST', `/collabs/${id}/messages`, { text: 'Hello <b>there</b>' });
  ca = (await a.call('GET', '/state')).body.state.collabs.find(c => c.id === id);
  assert.equal(ca.status, 'active');
  assert.equal(ca.msgs.at(-1).t, 'Hello <b>there</b>'); assert.equal(ca.msgs.at(-1).m, 0);
  assert.equal((await a.call('POST', `/collabs/${id}/part-done`)).status, 409, 'open tasks block completion');
  for (const t of ca.tasks) await a.call('PATCH', `/collabs/${id}/tasks/${t.id}`, { done: true });
  r = await a.call('POST', `/collabs/${id}/files`, Buffer.from('hello file'), { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('../../evil name.txt') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const f = r.body.state.collabs.find(c => c.id === id).files[0];
  assert.equal(f.name, 'evil name.txt');
  const dl = await b.call('GET', `/files/${f.id}`);
  assert.equal(dl.status, 200); assert.equal(dl.body.toString(), 'hello file');
  const outsider = await member('Cy', 'cy@example.com');
  assert.equal((await outsider.call('GET', `/files/${f.id}`)).status, 404, 'non-members cannot download');
  assert.equal((await outsider.call('POST', `/collabs/${id}/messages`, { text: 'hi' })).status, 404);

  await a.call('POST', `/collabs/${id}/part-done`);
  await b.call('POST', `/collabs/${id}/part-done`);
  r = await a.call('POST', `/collabs/${id}/rate`, { member: bId, stars: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bPublic = (await outsider.call('GET', '/state')).body.state.people.find(p => p.id === bId);
  assert.equal(bPublic.rating, 4); assert.equal(bPublic.collabs, 1);
  assert.ok(!('email' in bPublic), 'no emails in public profiles');
});

test('sample profiles answer by themselves', async () => {
  const c = client();
  const s = (await c.call('POST', '/auth/demo')).body.state;
  const leo = s.collabs.find(x => x.partner === 'leo');
  await c.call('POST', `/collabs/${leo.id}/accept`);
  const r = await c.call('POST', `/collabs/${leo.id}/confirm`);
  assert.equal(r.body.activated, false);
  await sleep(100);
  let st = (await c.call('GET', '/state')).body.state;
  assert.equal(st.collabs.find(x => x.id === leo.id).status, 'active');

  const emma = st.collabs.find(x => x.partner === 'emma');
  await c.call('POST', `/collabs/${emma.id}/messages`, { text: 'Any news?' });
  await sleep(100);
  st = (await c.call('GET', '/state')).body.state;
  const msgs = st.collabs.find(x => x.id === emma.id).msgs;
  assert.equal(msgs.at(-2).t, 'Any news?'); assert.equal(msgs.at(-1).m, 0);

  const aisha = st.collabs.find(x => x.partner === 'aisha');
  st = (await c.call('POST', `/collabs/${aisha.id}/simulate-accept`)).body.state;
  assert.equal(st.collabs.find(x => x.id === aisha.id).status, 'agreement');
});

test('swipes, rewind and start over', async () => {
  const c = client();
  await c.call('POST', '/auth/demo');
  let s = (await c.call('POST', '/swipes', { target: 'tom', kind: 'like' })).body.state;
  assert.ok(s.liked.includes('tom'));
  s = (await c.call('POST', '/swipes/undo')).body.state;
  assert.ok(!s.liked.includes('tom')); assert.equal(s.seen.length, 0);
  await c.call('POST', '/swipes', { target: 'zoe', kind: 'pass' });
  s = (await c.call('DELETE', '/swipes')).body.state;
  assert.equal(s.seen.length, 0);
  assert.equal((await c.call('POST', '/swipes', { target: 'nobody', kind: 'like' })).status, 404);
  assert.equal((await c.call('POST', '/swipes', { target: 'tom', kind: 'love' })).status, 400);
});

test('demo users cannot reach real members', async () => {
  const m = await member('Dee', 'dee@example.com');
  const mid = (await m.call('GET', '/state')).body.state.me.id;
  const d = client();
  const s = (await d.call('POST', '/auth/demo')).body.state;
  assert.ok(!s.people.some(p => p.id === mid));
  assert.equal((await d.call('POST', '/swipes', { target: mid, kind: 'like' })).status, 404);
  await d.call('POST', '/tests/founder', { answers: correct('founder') });
  assert.equal((await d.call('POST', '/collabs', { members: [{ user: mid, gives: 'x', gets: 'x' }], title: 'x', deliv: 'x', type: 'Product for content', deadline: '2099-01-01' })).status, 404);
});

test('input validation and ownership', async () => {
  const c = await member('Eve', 'eve@example.com');
  assert.equal((await c.call('PATCH', '/me', { roles: ['wizard'] })).status, 400);
  assert.equal((await c.call('PATCH', '/me', { roles: [] })).status, 400);
  assert.equal((await c.call('PATCH', '/me', { intro: 'x'.repeat(5000) })).status, 400);
  assert.equal((await c.call('POST', '/customers', { name: '', src: 'x' })).status, 400);
  assert.equal((await c.call('POST', '/offers', { title: 't', need: 'n', offer: 'o', deliv: 'd', type: 'Nope', deadline: '2099-01-01' })).status, 400);
  let s = (await c.call('POST', '/offers', { title: 't', need: 'n', offer: 'o', deliv: 'd', type: 'Skill for skill', people: 2, deadline: '2099-01-01' })).body.state;
  const oid = s.offers[0].id;
  const other = await member('Fay', 'fay@example.com');
  assert.ok((await other.call('GET', '/state')).body.state.opps.some(o => o.id === oid), 'offers show up for other members');
  assert.equal((await other.call('DELETE', `/offers/${oid}`)).status, 404, 'cannot close someone else’s offer');
  s = (await c.call('POST', '/missions/m1', { delta: 1 })).body.state;
  assert.equal(s.manual.m1, 1);
  s = (await c.call('POST', '/missions/m1', { delta: -1 })).body.state;
  s = (await c.call('POST', '/missions/m1', { delta: -1 })).body.state;
  assert.equal(s.manual.m1, 0, 'never below zero');
  assert.equal((await c.call('POST', '/missions/m2', { delta: 1 })).status, 404, 'customer missions are counted, not set');
  const big = await fetch(base + '/api/me', { method: 'PATCH', headers: { 'x-relay': '1', 'content-type': 'application/json', cookie: c.cookie }, body: JSON.stringify({ intro: 'x'.repeat(70000) }) });
  assert.equal(big.status, 413);
});

test('live updates reach the other side', async () => {
  const a = await member('Gil', 'gil@example.com');
  const b = await member('Hal', 'hal@example.com');
  await a.call('POST', '/tests/founder', { answers: correct('founder') });
  const bId = (await b.call('GET', '/state')).body.state.me.id;
  const ctrl = new AbortController();
  const res = await fetch(base + '/api/events', { headers: { cookie: b.cookie }, signal: ctrl.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body.getReader();
  const got = (async () => { let s = ''; while (!s.includes('event: sync')) { const { value } = await reader.read(); s += Buffer.from(value).toString(); } return true; })();
  await a.call('POST', '/collabs', { members: [{ user: bId, gives: 'x', gets: 'y' }], title: 'Live', deliv: 'z', type: 'Skill for skill', deadline: '2099-01-01' });
  assert.equal(await Promise.race([got, sleep(2000).then(() => false)]), true);
  ctrl.abort();
});
