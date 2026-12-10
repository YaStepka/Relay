'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { newId } = require('./db');
const { TAGS, INDUSTRIES, EXCHANGE, ROLES, MISSIONS, QUIZ, BASICS } = require('../public/content.js');
const auth = require('./auth');
const { createDemoUser, fillDemo, today } = require('./seed');

class HttpError extends Error { constructor(status, msg, field) { super(msg); this.status = status; this.field = field; } }
const bad = (msg, field) => new HttpError(400, msg, field);
const notFound = (what = 'Not found') => new HttpError(404, what);
const forbidden = msg => new HttpError(403, msg);
const conflict = msg => new HttpError(409, msg);

/* ---------------- validation ---------------- */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function str(v, field, { max = 200, min = 0, required = false } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : null;
  if (s === null) throw bad(`${field} must be text`, field);
  if (required && !s) throw bad(`Enter ${field}.`, field);
  if (s.length < min) throw bad(`${field} is too short`, field);
  if (s.length > max) throw bad(`${field} is too long (max ${max} characters)`, field);
  return s;
}
function int(v, field, { min = 0, max = 1e7 } = {}) {
  const n = Number(v ?? 0);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${field} must be a whole number from ${min} to ${max}`, field);
  return n;
}
function date(v, field) {
  if (typeof v !== 'string' || !DATE.test(v) || isNaN(Date.parse(v))) throw bad(`${field} must be a date`, field);
  return v;
}
function oneOf(v, list, field) { if (!list.includes(v)) throw bad(`Unknown ${field}`, field); return v; }
function listOf(v, list, field, { min = 0 } = {}) {
  if (!Array.isArray(v)) throw bad(`${field} must be a list`, field);
  const out = [...new Set(v)];
  for (const x of out) oneOf(x, list, field);
  if (out.length < min) throw bad(`Pick at least ${min} ${field}`, field);
  return out;
}
const bool = v => !!v;

/* ---------------- helpers ---------------- */
const prof = u => JSON.parse(u.profile || '{}');
const ROLE_KEYS = Object.keys(ROLES);
const MODES = ['both', 'online', 'in-person'];
const firstName = p => (p.roles?.[0] === 'community' ? p.name : String(p.name || '').split(' ')[0]);

function getUser(db, id) { return db.q('SELECT * FROM users WHERE id=?').get(id); }
function log(db, uid, text) { db.q('INSERT INTO activity(user_id,text,created_at) VALUES(?,?,?)').run(uid, text, Date.now()); }
function passed(db, uid, key) { return (db.q('SELECT best FROM tests WHERE user_id=? AND key=?').get(uid, key)?.best || 0) >= 4; }
function isLocked(db, u) { return !!u.beginner && !prof(u).roles?.some(r => passed(db, u.id, r)); }

/** Who a user may see in Discover. Demo users only see sample profiles; members see samples and other members. */
function discoverable(db, me) {
  const rows = me.kind === 'demo'
    ? db.q(`SELECT * FROM users WHERE kind='seed'`).all()
    : db.q(`SELECT * FROM users WHERE id<>? AND (kind='seed' OR (kind='member' AND onboarded=1))`).all(me.id);
  return rows;
}
function canSee(db, me, other) {
  if (!other || other.id === me.id) return false;
  if (other.kind === 'seed') return true;
  return me.kind === 'member' && other.kind === 'member' && !!other.onboarded;
}

function publicPerson(db, u, disc) {
  const p = prof(u);
  let collabs = u.base_collabs, rating = u.base_rating;
  if (u.kind !== 'seed') {
    collabs += db.q(`SELECT count(*) n FROM collabs WHERE status='done' AND (a_id=? OR b_id=?)`).get(u.id, u.id).n;
    const r = db.q(`SELECT avg(r) avg FROM (SELECT rating_a r FROM collabs WHERE b_id=? AND rating_a IS NOT NULL
                    UNION ALL SELECT rating_b r FROM collabs WHERE a_id=? AND rating_b IS NOT NULL)`).get(u.id, u.id);
    rating = r.avg == null ? null : Math.round(r.avg * 10) / 10;
  }
  const roles = p.roles?.length ? p.roles : ['founder'];
  const title = p.title || (roles.includes('founder') && p.biz ? `Founder, ${p.biz}` : roles.map(r => ROLES[r].name).join(', '));
  return {
    id: u.id, name: p.name || 'RELAY member', role: roles[0], title, loc: p.loc || 'Online', mode: p.mode || 'both',
    ind: p.ind || [], offers: p.offers || [], needs: p.needs || [], bio: p.intro || '', biz: p.biz || '',
    collabs, rating, sample: u.kind === 'seed', d: disc ? 1 : 0
  };
}

function collabView(db, c, me) {
  const amA = c.a_id === me;
  const partner = amA ? c.b_id : c.a_id;
  const status = c.status === 'proposed' ? (c.proposer_id === me ? 'outgoing' : 'incoming') : c.status;
  return {
    id: c.id, partner, title: c.title, type: c.type,
    give: amA ? c.give_a : c.give_b, get: amA ? c.give_b : c.give_a,
    deliv: c.deliv, deadline: c.deadline, cash: c.cash,
    cashDir: c.cash ? (c.cash_payer_id === me ? 'give' : 'get') : null,
    status, agree: { me: !!(amA ? c.agree_a : c.agree_b), them: !!(amA ? c.agree_b : c.agree_a) },
    rating: amA ? c.rating_a : c.rating_b,
    tasks: db.q('SELECT id,text,done FROM tasks WHERE collab_id=? ORDER BY pos').all(c.id).map(t => ({ id: t.id, t: t.text, d: !!t.done })),
    msgs: db.q('SELECT sender_id,body,created_at FROM messages WHERE collab_id=? ORDER BY id').all(c.id).map(m => ({ m: m.sender_id === me ? 1 : 0, t: m.body, at: m.created_at })),
    files: db.q('SELECT id,name,size,stored FROM files WHERE collab_id=? ORDER BY created_at').all(c.id).map(f => ({ id: f.id, name: f.name, size: f.size, stored: !!f.stored }))
  };
}

/** Everything the app needs for one user, in the shape the front end works with. */
function stateFor(db, u) {
  const me = u.id;
  const disc = discoverable(db, u);
  const collabRows = db.q('SELECT * FROM collabs WHERE a_id=? OR b_id=? ORDER BY updated_at DESC').all(me, me);
  const people = new Map(disc.map(x => [x.id, publicPerson(db, x, true)]));
  for (const c of collabRows) {
    const pid = c.a_id === me ? c.b_id : c.a_id;
    if (!people.has(pid)) { const pu = getUser(db, pid); if (pu) people.set(pid, publicPerson(db, pu, false)); }
  }
  const discIds = new Set(disc.map(x => x.id));
  const tests = {};
  for (const t of db.q('SELECT * FROM tests WHERE user_id=?').all(me)) tests[t.key] = t.key === 'basics' ? { role: t.role } : { best: t.best, total: t.total, last: t.last };
  const manual = {};
  for (const m of db.q('SELECT mission_id,value FROM mission_progress WHERE user_id=?').all(me)) manual[m.mission_id] = m.value;
  const p = prof(u);
  return {
    account: { email: u.email || 'demo', demo: u.kind === 'demo' },
    me: { id: me, name: '', roles: ['founder'], intro: '', loc: '', mode: 'both', ind: [], skills: '', offers: [], needs: [], biz: '', product: '', icp: '', base: 0, budget: '0', goal: '', link: '', ...p },
    onboarded: !!u.onboarded, beginner: !!u.beginner, pledge: !!u.pledge, locked: isLocked(db, u),
    customers: db.q('SELECT id,name,src,amt,date FROM customers WHERE user_id=? ORDER BY date, created_at').all(me),
    manual,
    seen: db.q('SELECT target_id id, kind FROM swipes WHERE user_id=? ORDER BY id').all(me),
    liked: db.q('SELECT target_id id FROM connections WHERE user_id=? ORDER BY created_at').all(me).map(r => r.id),
    collabs: collabRows.map(c => collabView(db, c, me)),
    offers: db.q(`SELECT id,title,need,offer,deliv,type,people,deadline FROM offers WHERE user_id=? AND status='open' ORDER BY created_at DESC`).all(me),
    opps: db.q(`SELECT id,user_id by_id,title,need,offer,deliv,type,people,deadline FROM offers WHERE status='open' AND user_id<>? ORDER BY created_at DESC`).all(me)
      .filter(o => discIds.has(o.by_id)).map(({ by_id, ...o }) => ({ ...o, by: by_id })),
    tests,
    read: db.q('SELECT idx FROM reads WHERE user_id=? ORDER BY idx').all(me).map(r => r.idx),
    activity: db.q('SELECT text,created_at FROM activity WHERE user_id=? ORDER BY id DESC LIMIT 12').all(me).map(a => [a.text, a.created_at]),
    people: [...people.values()]
  };
}

/* ---------------- live updates (Server-Sent Events) ---------------- */
function createHub() {
  const subs = new Map();
  return {
    add(uid, res) {
      if (!subs.has(uid)) subs.set(uid, new Set());
      subs.get(uid).add(res);
      const hb = setInterval(() => res.write(': ping\n\n'), 25000);
      res.on('close', () => { clearInterval(hb); subs.get(uid)?.delete(res); });
    },
    notify(...uids) {
      for (const uid of new Set(uids)) for (const res of subs.get(uid) || []) res.write('event: sync\ndata: {}\n\n');
    },
    closeAll() { for (const set of subs.values()) for (const res of set) res.end(); subs.clear(); }
  };
}

/* ---------------- routes ---------------- */
const RE = ['Sounds good, thanks!', 'Got it. I will update you soon.', 'Perfect, let’s keep the deadline.', 'Good question. I will check and reply today.'];
const MAX_FILE = 5 * 1024 * 1024;

function buildRoutes(app) {
  const { db, hub, uploadDir, botDelay } = app;
  const later = (ms, fn) => { const t = setTimeout(() => { try { fn(); } catch (e) { console.error('bot task failed', e); } }, ms * botDelay); app.timers.add(t); t.unref?.(); };
  const touch = id => db.q('UPDATE collabs SET updated_at=? WHERE id=?').run(Date.now(), id);

  function loadCollab(me, id) {
    const c = db.q('SELECT * FROM collabs WHERE id=?').get(id);
    if (!c || (c.a_id !== me.id && c.b_id !== me.id)) throw notFound('Collaboration not found');
    const partnerId = c.a_id === me.id ? c.b_id : c.a_id;
    return { c, partnerId, partner: getUser(db, partnerId), side: c.a_id === me.id ? 'a' : 'b', other: c.a_id === me.id ? 'b' : 'a' };
  }
  const reply = (u, ...others) => { hub.notify(u.id, ...others); return { state: stateFor(db, getUser(db, u.id)) }; };
  const isSeed = u => u?.kind === 'seed';

  const R = [];
  const route = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    R.push({ method, re, keys, handler, ...opts });
  };

  /* --- auth --- */
  route('POST', '/auth/signup', async ({ body, setSession }) => {
    const name = str(body.name, 'name', { max: 80, required: true });
    const email = str(body.email, 'email', { max: 200, required: true }).toLowerCase();
    if (!EMAIL.test(email)) throw bad('Enter a valid email, like name@example.com.', 'email');
    const pw = typeof body.password === 'string' ? body.password : '';
    if (pw.length < 8) throw bad('Use at least 8 characters.', 'password');
    if (pw.length > 200) throw bad('That password is too long.', 'password');
    if (!body.terms) throw bad('Please agree to continue.', 'terms');
    if (db.q('SELECT 1 FROM users WHERE email=?').get(email)) throw new HttpError(409, 'An account with this email already exists. Log in instead.', 'email');
    const hash = await auth.hashPassword(pw);
    const id = newId();
    const profile = { name, roles: ['founder'], intro: '', loc: '', mode: 'both', ind: [], skills: '', offers: [], needs: [], biz: '', product: '', icp: '', base: 0, budget: '0', goal: '', link: '' };
    db.tx(() => {
      db.q(`INSERT INTO users(id,email,pw_hash,kind,profile,created_at) VALUES(?,?,?,'member',?,?)`).run(id, email, hash, JSON.stringify(profile), Date.now());
      log(db, id, 'Welcome to RELAY');
    });
    setSession(auth.createSession(db, id));
    return { state: stateFor(db, getUser(db, id)) };
  }, { public: true, limit: 'auth' });

  route('POST', '/auth/login', async ({ body, setSession }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const pw = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const u = email ? db.q(`SELECT * FROM users WHERE email=? AND kind='member'`).get(email) : null;
    const ok = await auth.verifyPassword(pw, u?.pw_hash);
    if (!u || !ok) throw new HttpError(401, 'Email or password is wrong.', 'password');
    setSession(auth.createSession(db, u.id));
    return { state: stateFor(db, u) };
  }, { public: true, limit: 'auth' });

  route('POST', '/auth/demo', ({ setSession }) => {
    const id = createDemoUser(db);
    setSession(auth.createSession(db, id));
    return { state: stateFor(db, getUser(db, id)) };
  }, { public: true, limit: 'demo' });

  route('POST', '/auth/logout', ({ token, setSession }) => { auth.destroySession(db, token); setSession(null); return { ok: true }; }, { public: true });

  // Public so the app can ask "am I logged in?" without an error: state is null when there is no session.
  route('GET', '/state', ({ user }) => ({ state: user ? stateFor(db, user) : null }), { public: true });
  route('GET', '/events', ({ user, res }) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    hub.add(user.id, res);
    return undefined; // stream stays open
  }, { stream: true });

  /* --- me --- */
  route('PATCH', '/me', ({ user, body }) => {
    const p = prof(user);
    const S = (k, o) => { if (k in body) p[k] = str(body[k], k, o); };
    if ('name' in body) p.name = str(body.name, 'name', { max: 80, required: true });
    S('intro', { max: 600 }); S('loc', { max: 80 }); S('skills', { max: 200 }); S('biz', { max: 80 });
    S('product', { max: 600 }); S('icp', { max: 600 }); S('link', { max: 200 }); S('goal', { max: 200 }); S('title', { max: 80 });
    if ('mode' in body) p.mode = oneOf(body.mode, MODES, 'mode');
    if ('base' in body) p.base = int(body.base, 'base', { max: 1e6 });
    if ('budget' in body) p.budget = String(int(body.budget === '' ? 0 : body.budget, 'budget', { max: 1e9 }));
    if ('roles' in body) p.roles = listOf(body.roles, ROLE_KEYS, 'roles', { min: 1 });
    if ('offers' in body) p.offers = listOf(body.offers, TAGS, 'offers');
    if ('needs' in body) p.needs = listOf(body.needs, TAGS, 'needs');
    if ('ind' in body) p.ind = listOf(body.ind, INDUSTRIES, 'ind');
    const on = 'onboarded' in body ? +bool(body.onboarded) : user.onboarded;
    const beg = 'beginner' in body ? +bool(body.beginner) : user.beginner;
    const pl = body.pledge ? 1 : user.pledge; // the pledge can be taken, not withdrawn
    db.q('UPDATE users SET profile=?, onboarded=?, beginner=?, pledge=? WHERE id=?').run(JSON.stringify(p), on, beg, pl, user.id);
    // people who see this user in their lists get the new profile
    const partners = db.q('SELECT a_id x FROM collabs WHERE b_id=? UNION SELECT b_id FROM collabs WHERE a_id=?').all(user.id, user.id).map(r => r.x);
    return reply(user, ...partners);
  });

  route('POST', '/me/reset', ({ user }) => {
    if (user.kind !== 'demo') throw forbidden('Only demo accounts can be reset to the sample.');
    db.tx(() => fillDemo(db, user.id));
    return reply(user);
  });

  route('POST', '/reads', ({ user, body }) => {
    const i = int(body.i, 'i', { max: BASICS.length - 1 });
    db.q('INSERT OR IGNORE INTO reads(user_id,idx) VALUES(?,?)').run(user.id, i);
    return reply(user);
  });

  route('POST', '/tests/:key', ({ user, params, body }) => {
    const Q = QUIZ[params.key];
    if (!Q) throw notFound('Unknown test');
    const ans = body.answers;
    if (!Array.isArray(ans) || ans.length !== Q.qs.length) throw bad(`Send ${Q.qs.length} answers`, 'answers');
    ans.forEach((a, i) => { if (!Number.isInteger(a) || a < 0 || a >= Q.qs[i].a.length) throw bad('Invalid answer', 'answers'); });
    let result;
    if (Q.finder) {
      const tally = {};
      ans.forEach((a, i) => { const r = Q.qs[i].map[a]; tally[r] = (tally[r] || 0) + 1; });
      const role = Object.entries(tally).sort((x, y) => y[1] - x[1])[0][0];
      db.q(`INSERT INTO tests(user_id,key,role) VALUES(?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET role=excluded.role`).run(user.id, params.key, role);
      result = { role };
    } else {
      const score = ans.filter((a, i) => a === Q.qs[i].c).length, total = Q.qs.length;
      db.q(`INSERT INTO tests(user_id,key,best,total,last) VALUES(?,?,?,?,?)
            ON CONFLICT(user_id,key) DO UPDATE SET best=max(coalesce(best,0),excluded.best), total=excluded.total, last=excluded.last`).run(user.id, params.key, score, total, score);
      if (score >= 4) log(db, user.id, `Passed ${Q.title} (${score}/${total})`);
      result = { score, total };
    }
    return { result, ...reply(user) };
  });

  route('POST', '/missions/:id', ({ user, params, body }) => {
    const m = MISSIONS.find(x => x.id === params.id);
    if (!m || m.kind !== 'manual') throw notFound('Unknown mission');
    const delta = int(body.delta, 'delta', { min: -1, max: 1 });
    db.q(`INSERT INTO mission_progress(user_id,mission_id,value) VALUES(?,?,max(0,?))
          ON CONFLICT(user_id,mission_id) DO UPDATE SET value=min(1000,max(0,value+?))`).run(user.id, m.id, delta, delta);
    return reply(user);
  });

  /* --- discover --- */
  route('POST', '/swipes', ({ user, body }) => {
    const kind = oneOf(body.kind, ['like', 'pass', 'super'], 'kind');
    const t = getUser(db, String(body.target || ''));
    if (!canSee(db, user, t)) throw notFound('Person not found');
    const now = Date.now();
    db.tx(() => {
      db.q('INSERT INTO swipes(user_id,target_id,kind,created_at) VALUES(?,?,?,?)').run(user.id, t.id, kind, now);
      if (kind !== 'pass') db.q('INSERT OR IGNORE INTO connections(user_id,target_id,created_at) VALUES(?,?,?)').run(user.id, t.id, now);
      if (kind === 'like') log(db, user.id, `You connected with ${prof(t).name}`);
    });
    return reply(user);
  });
  route('POST', '/swipes/undo', ({ user }) => {
    db.tx(() => {
      const last = db.q('SELECT * FROM swipes WHERE user_id=? ORDER BY id DESC LIMIT 1').get(user.id);
      if (!last) return;
      db.q('DELETE FROM swipes WHERE id=?').run(last.id);
      const hasCollab = db.q('SELECT 1 FROM collabs WHERE (a_id=? AND b_id=?) OR (a_id=? AND b_id=?)').get(user.id, last.target_id, last.target_id, user.id);
      if (last.kind !== 'pass' && !hasCollab) db.q('DELETE FROM connections WHERE user_id=? AND target_id=?').run(user.id, last.target_id);
    });
    return reply(user);
  });
  route('DELETE', '/swipes', ({ user }) => { db.q('DELETE FROM swipes WHERE user_id=?').run(user.id); return reply(user); });

  /* --- offers --- */
  route('POST', '/offers', ({ user, body }) => {
    if (db.q(`SELECT count(*) n FROM offers WHERE user_id=? AND status='open'`).get(user.id).n >= 50) throw conflict('You have 50 open offers. Close some first.');
    const o = {
      title: str(body.title, 'title', { max: 120, required: true }), need: str(body.need, 'need', { max: 600, required: true }),
      offer: str(body.offer, 'offer', { max: 600, required: true }), deliv: str(body.deliv, 'deliv', { max: 400, required: true }),
      type: oneOf(body.type, EXCHANGE, 'type'), people: int(body.people || 1, 'people', { min: 1, max: 100 }), deadline: date(body.deadline, 'deadline'),
      req: str(body.req, 'req', { max: 200 })
    };
    db.q(`INSERT INTO offers(id,user_id,title,need,offer,deliv,type,people,deadline,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,'open',?)`)
      .run(newId(), user.id, o.title, o.need, o.offer, o.deliv + (o.req ? ' · ' + o.req : ''), o.type, o.people, o.deadline, Date.now());
    log(db, user.id, `You published “${o.title}”`);
    return reply(user);
  });
  route('DELETE', '/offers/:id', ({ user, params }) => {
    const r = db.q(`UPDATE offers SET status='closed' WHERE id=? AND user_id=?`).run(params.id, user.id);
    if (!r.changes) throw notFound('Offer not found');
    return reply(user);
  });

  /* --- customers --- */
  route('POST', '/customers', ({ user, body }) => {
    if (db.q('SELECT count(*) n FROM customers WHERE user_id=?').get(user.id).n >= 10000) throw conflict('Customer limit reached');
    const name = str(body.name, 'name', { max: 80, required: true }), src = str(body.src, 'src', { max: 80, required: true });
    const amt = int(body.amt, 'amt', { max: 1e7 });
    db.q('INSERT INTO customers(id,user_id,name,src,amt,date,created_at) VALUES(?,?,?,?,?,?,?)').run(newId(), user.id, name, src, amt, today(), Date.now());
    log(db, user.id, `New customer: ${name} via ${src}`);
    return reply(user);
  });
  route('DELETE', '/customers/:id', ({ user, params }) => {
    const r = db.q('DELETE FROM customers WHERE id=? AND user_id=?').run(params.id, user.id);
    if (!r.changes) throw notFound('Customer not found');
    return reply(user);
  });

  /* --- collaborations --- */
  route('POST', '/collabs', ({ user, body }) => {
    if (isLocked(db, user)) throw forbidden('Pass your role test with 4 of 5 or more to send proposals.');
    const partner = getUser(db, String(body.partner || ''));
    if (!canSee(db, user, partner)) throw notFound('Person not found');
    const since = Date.now() - 864e5;
    if (db.q('SELECT count(*) n FROM collabs WHERE a_id=? AND created_at>?').get(user.id, since).n >= 30) throw new HttpError(429, 'You sent 30 proposals today. Try again tomorrow.');
    const v = {
      title: str(body.title, 'title', { max: 120, required: true }), give: str(body.give, 'give', { max: 600, required: true }),
      get: str(body.get, 'get', { max: 600, required: true }), deliv: str(body.deliv, 'deliv', { max: 600, required: true }),
      type: oneOf(body.type, EXCHANGE, 'type'), deadline: date(body.deadline, 'deadline'), cash: int(body.cash, 'cash', { max: 1e7 })
    };
    if (v.deadline < today()) throw bad('The deadline is in the past.', 'deadline');
    const id = newId(), now = Date.now();
    const tasks = v.deliv.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20).concat(['Final review']);
    db.tx(() => {
      db.q(`INSERT INTO collabs(id,a_id,b_id,proposer_id,title,type,give_a,give_b,deliv,deadline,cash,cash_payer_id,status,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'proposed',?,?)`).run(id, user.id, partner.id, user.id, v.title, v.type, v.give, v.get, v.deliv, v.deadline, v.cash, v.cash ? user.id : null, now, now);
      tasks.forEach((t, i) => db.q('INSERT INTO tasks(id,collab_id,pos,text) VALUES(?,?,?,?)').run(newId(), id, i, t.slice(0, 200)));
      db.q('INSERT OR IGNORE INTO connections(user_id,target_id,created_at) VALUES(?,?,?)').run(user.id, partner.id, now);
      log(db, user.id, `You sent a proposal to ${prof(partner).name}`);
      log(db, partner.id, `${prof(user).name} sent you a proposal`);
    });
    return { id, ...reply(user, partner.id) };
  });

  route('POST', '/collabs/:id/accept', ({ user, params }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status !== 'proposed' || c.proposer_id === user.id) throw conflict('This proposal is not waiting for you.');
    db.tx(() => {
      db.q(`UPDATE collabs SET status='agreement', agree_a=0, agree_b=0, updated_at=? WHERE id=?`).run(Date.now(), c.id);
      log(db, user.id, `You accepted “${c.title}”`);
      log(db, partner.id, `${prof(user).name} accepted “${c.title}”`);
    });
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/decline', ({ user, params }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (!['proposed', 'agreement'].includes(c.status)) throw conflict('Only open proposals can be declined.');
    db.tx(() => {
      db.q(`UPDATE collabs SET status='declined', updated_at=? WHERE id=?`).run(Date.now(), c.id);
      const withdrew = c.status === 'proposed' && c.proposer_id === user.id;
      log(db, user.id, withdrew ? `You withdrew “${c.title}”` : `“${c.title}” was declined`);
      log(db, partner.id, withdrew ? `${prof(user).name} withdrew “${c.title}”` : `${prof(user).name} declined “${c.title}”`);
    });
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/counter', ({ user, params, body }) => {
    const { c, partner, side, other } = loadCollab(user, params.id);
    if (c.status !== 'proposed' || c.proposer_id === user.id) throw conflict('You can only change a proposal that is waiting for you.');
    const give = str(body.give, 'give', { max: 600, required: true }), get = str(body.get, 'get', { max: 600, required: true });
    const deadline = date(body.deadline, 'deadline'), note = str(body.note, 'note', { max: 300 });
    db.tx(() => {
      db.q(`UPDATE collabs SET give_${side}=?, give_${other}=?, deadline=?, proposer_id=?, agree_a=0, agree_b=0, updated_at=? WHERE id=?`).run(give, get, deadline, user.id, Date.now(), c.id);
      db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(c.id, user.id, 'I suggested some changes to the terms.' + (note ? ' ' + note : ''), Date.now());
      log(db, partner.id, `${prof(user).name} suggested changes to “${c.title}”`);
    });
    return reply(user, partner.id);
  });

  // Seeded sample profiles have nobody behind them. This lets a user see the next step.
  route('POST', '/collabs/:id/simulate-accept', ({ user, params }) => {
    const { c, partner, other } = loadCollab(user, params.id);
    if (!isSeed(partner)) throw forbidden('Only sample profiles can be simulated.');
    if (c.status !== 'proposed' || c.proposer_id !== user.id) throw conflict('This proposal is not waiting for them.');
    db.tx(() => {
      db.q(`UPDATE collabs SET status='agreement', agree_${other}=1, updated_at=? WHERE id=?`).run(Date.now(), c.id);
      db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(c.id, partner.id, 'Happy to do this! I confirmed the agreement.', Date.now());
      log(db, user.id, `${prof(partner).name} accepted “${c.title}”`);
    });
    return reply(user);
  });

  route('POST', '/collabs/:id/confirm', ({ user, params }) => {
    const { c, partner, side, other } = loadCollab(user, params.id);
    if (c.status !== 'agreement') throw conflict('There is no agreement to confirm.');
    const theirs = c[`agree_${other}`];
    db.tx(() => {
      db.q(`UPDATE collabs SET agree_${side}=1, status=?, updated_at=? WHERE id=?`).run(theirs ? 'active' : 'agreement', Date.now(), c.id);
      if (theirs) { log(db, user.id, `“${c.title}” is now active`); log(db, partner.id, `“${c.title}” is now active`); }
      else log(db, partner.id, `${prof(user).name} confirmed the agreement for “${c.title}”`);
    });
    if (!theirs && isSeed(partner)) later(1100, () => {
      const x = db.q('SELECT * FROM collabs WHERE id=?').get(c.id);
      if (!x || x.status !== 'agreement' || !x[`agree_${side}`]) return;
      db.tx(() => {
        db.q(`UPDATE collabs SET agree_${other}=1, status='active', updated_at=? WHERE id=?`).run(Date.now(), c.id);
        log(db, user.id, `“${c.title}” is now active`);
      });
      hub.notify(user.id);
    });
    return { activated: !!theirs, ...reply(user, partner.id) };
  });

  route('POST', '/collabs/:id/complete', ({ user, params }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status !== 'active') throw conflict('Only active collaborations can be completed.');
    const open = db.q('SELECT count(*) n FROM tasks WHERE collab_id=? AND done=0').get(c.id).n;
    if (open) throw conflict(`Finish all tasks first (${open} left).`);
    db.tx(() => {
      db.q(`UPDATE collabs SET status='done', updated_at=? WHERE id=?`).run(Date.now(), c.id);
      log(db, user.id, `Completed “${c.title}”`);
      log(db, partner.id, `${prof(user).name} marked “${c.title}” as completed`);
    });
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/rate', ({ user, params, body }) => {
    const { c, partner, side } = loadCollab(user, params.id);
    if (c.status !== 'done') throw conflict('You can rate a collaboration once it is completed.');
    const stars = int(body.stars, 'stars', { min: 1, max: 5 });
    db.q(`UPDATE collabs SET rating_${side}=? WHERE id=?`).run(stars, c.id);
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/tasks', ({ user, params, body }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status !== 'active') throw conflict('Tasks can be added while the collaboration is active.');
    const text = str(body.text, 'text', { max: 200, required: true });
    const n = db.q('SELECT count(*) n, coalesce(max(pos),-1) mx FROM tasks WHERE collab_id=?').get(c.id);
    if (n.n >= 50) throw conflict('A collaboration can have up to 50 tasks.');
    db.q('INSERT INTO tasks(id,collab_id,pos,text) VALUES(?,?,?,?)').run(newId(), c.id, n.mx + 1, text);
    touch(c.id);
    return reply(user, partner.id);
  });

  route('PATCH', '/collabs/:id/tasks/:task', ({ user, params, body }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status !== 'active') throw conflict('Tasks can change while the collaboration is active.');
    const t = db.q('SELECT * FROM tasks WHERE id=? AND collab_id=?').get(params.task, c.id);
    if (!t) throw notFound('Task not found');
    const done = bool(body.done);
    db.q('UPDATE tasks SET done=? WHERE id=?').run(+done, t.id);
    if (done && !t.done) { log(db, user.id, `Task done: ${t.text}`); log(db, partner.id, `${prof(user).name} finished “${t.text}”`); }
    touch(c.id);
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/messages', ({ user, params, body }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status === 'declined') throw conflict('This collaboration was declined.');
    const text = str(body.text, 'text', { max: 2000, required: true });
    db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(c.id, user.id, text, Date.now());
    touch(c.id);
    if (isSeed(partner)) later(1300, () => {
      if (!db.q('SELECT 1 FROM collabs WHERE id=?').get(c.id)) return;
      db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(c.id, partner.id, RE[Math.floor(Math.random() * RE.length)], Date.now());
      touch(c.id);
      hub.notify(user.id);
    });
    return reply(user, partner.id);
  });

  route('POST', '/collabs/:id/files', ({ user, params, raw, req }) => {
    const { c, partner } = loadCollab(user, params.id);
    if (c.status !== 'active') throw conflict('Files can be shared while the collaboration is active.');
    if (!raw || !raw.length) throw bad('The file is empty.', 'file');
    if (db.q('SELECT count(*) n FROM files WHERE collab_id=?').get(c.id).n >= 100) throw conflict('A collaboration can hold up to 100 files.');
    let name = '';
    try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); } catch { /* keep empty */ }
    name = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim().slice(0, 120) || 'file';
    const id = newId(16);
    fs.writeFileSync(path.join(uploadDir, id), raw);
    db.q('INSERT INTO files(id,collab_id,uploader_id,name,mime,size,stored,created_at) VALUES(?,?,?,?,?,?,1,?)')
      .run(id, c.id, user.id, name, 'application/octet-stream', raw.length, Date.now());
    log(db, partner.id, `${prof(user).name} shared ${name}`);
    touch(c.id);
    return reply(user, partner.id);
  }, { raw: MAX_FILE });

  route('GET', '/files/:id', ({ user, params, res }) => {
    const f = db.q('SELECT * FROM files WHERE id=?').get(params.id);
    if (!f) throw notFound('File not found');
    loadCollab(user, f.collab_id); // membership check
    const p = path.join(uploadDir, f.id);
    if (!f.stored || !fs.existsSync(p)) throw notFound('This is a sample file with no content.');
    res.writeHead(200, {
      'content-type': 'application/octet-stream', 'content-length': f.size,
      'content-disposition': `attachment; filename="${f.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'cache-control': 'private, no-store'
    });
    fs.createReadStream(p).pipe(res);
    return undefined;
  }, { stream: true });

  return R;
}

module.exports = { buildRoutes, createHub, stateFor, HttpError, MAX_FILE };
