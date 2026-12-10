'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { newId } = require('./db');
const { TAGS, INDUSTRIES, EXCHANGE, ROLES, MISSIONS, QUIZ, BASICS } = require('../public/content.js');
const auth = require('./auth');
const { createDemoUser, fillDemo, today } = require('./seed');
const { proofSummary, itemView, publicProfile, filesConsented, ratingOf } = require('./proof');
const { suggest } = require('./suggest');
const { LANGS, BUILT_IN } = require('./translate');
const { CS, UI_KEYS } = require('./i18n');
const langsFor = db => LANGS.map(l => ({ ...l, ready: BUILT_IN.includes(l.code) || !!db.features?.translation }));
const readyLangs = db => langsFor(db).filter(l => l.ready).map(l => l.code);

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
function link(v) {
  const s = str(v, 'link', { max: 300 });
  if (!s) return '';
  let u; try { u = new URL(s.includes('://') ? s : 'https://' + s); } catch { throw bad('Enter a web address, like https://example.com', 'link'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw bad('Only web links (http or https) are allowed.', 'link');
  return u.href;
}
const bool = v => !!v;

/* ---------------- helpers ---------------- */
const prof = u => JSON.parse(u.profile || '{}');
const ROLE_KEYS = Object.keys(ROLES);
const MODES = ['both', 'online', 'in-person'];
const SHAPES = ['pair', 'squad', 'relay', 'pool', 'circle'];
const MAX_TEAM = 5;              // organizer included
const LIVE = ['invited', 'countered', 'applied', 'joined'];

function getUser(db, id) { return db.q('SELECT * FROM users WHERE id=?').get(id); }
function log(db, uid, text) { db.q('INSERT INTO activity(user_id,text,created_at) VALUES(?,?,?)').run(uid, text, Date.now()); }
function passed(db, uid, key) { return (db.q('SELECT best FROM tests WHERE user_id=? AND key=?').get(uid, key)?.best || 0) >= 4; }
function isLocked(db, u) { return !!u.beginner && !prof(u).roles?.some(r => passed(db, u.id, r)); }
const nameOf = (db, id) => { const u = getUser(db, id); return u ? prof(u).name : 'Someone'; };

/** Who a user may see in Discover. Demo users only see sample profiles; members see samples and other members. */
function discoverable(db, me) {
  return me.kind === 'demo'
    ? db.q(`SELECT * FROM users WHERE kind='seed'`).all()
    : db.q(`SELECT * FROM users WHERE id<>? AND (kind='seed' OR (kind='member' AND onboarded=1))`).all(me.id);
}
function canSee(db, me, other) {
  if (!other || other.id === me.id) return false;
  if (other.kind === 'seed') return true;
  return me.kind === 'member' && other.kind === 'member' && !!other.onboarded;
}

function publicPerson(db, u, disc) {
  const p = prof(u);
  const proof = proofSummary(db, u);
  const { rating, ratingCount } = ratingOf(db, u);
  const roles = p.roles?.length ? p.roles : ['founder'];
  const title = p.title || (roles.includes('founder') && p.biz ? `Founder, ${p.biz}` : roles.map(r => ROLES[r].name).join(', '));
  return {
    id: u.id, name: p.name || 'RELAY member', role: roles[0], roles, title, loc: p.loc || 'Online', mode: p.mode || 'both',
    ind: p.ind || [], offers: p.offers || [], needs: p.needs || [], bio: p.intro || '', headline: p.headline || '', biz: p.biz || '',
    collabs: u.base_collabs + proof.verified, rating, ratingCount, proof, sample: u.kind === 'seed', d: disc ? 1 : 0
  };
}

/* ---------------- team projects ---------------- */
const membersOf = (db, cid) => db.q('SELECT * FROM collab_members WHERE collab_id=? ORDER BY pos').all(cid);
const spotsOf = (db, cid) => db.q('SELECT * FROM collab_spots WHERE collab_id=? ORDER BY rowid').all(cid);

/** The status this viewer sees: whether the next move is theirs (incoming) or someone else's (outgoing). */
function viewStatus(c, me, ms) {
  const m = ms.find(x => x.user_id === me);
  if (m.state === 'declined') return 'declined';
  if (m.state === 'left') return 'left';
  if (c.status === 'declined') return 'declined';
  if (m.state === 'invited') return 'incoming';
  if (m.state === 'countered' || m.state === 'applied') return 'outgoing';
  const waitingOnMe = c.organizer_id === me && ms.some(x => x.state === 'countered' || x.state === 'applied');
  if (c.status === 'forming') return waitingOnMe ? 'incoming' : 'outgoing';
  return c.status;
}

function collabView(db, c, me) {
  const ms = membersOf(db, c.id);
  const lang = prof(getUser(db, me)).lang || 'en';
  const mine = ms.find(m => m.user_id === me);
  const others = ms.filter(m => m.user_id !== me);
  const iOrganize = c.organizer_id === me;
  // the one other person in a 1-1 deal; in a team, the organizer (null for the organizer, who has a whole team)
  const partner = c.shape === 'pair' ? (others[0]?.user_id ?? null) : (iOrganize ? null : c.organizer_id);
  let give = mine.gives, get = mine.gets, cash = 0, cashDir = null;
  if (c.shape === 'pair') {
    const other = others[0];
    if (iOrganize && other) { give = other.gets; get = other.gives; cash = other.cash; cashDir = cash ? 'give' : null; }
    else { cash = mine.cash; cashDir = cash ? 'get' : null; }
  }
  const joined = ms.filter(m => m.state === 'joined');
  const tasks = db.q('SELECT * FROM tasks WHERE collab_id=? ORDER BY pos').all(c.id);
  const doneIds = new Set(tasks.filter(t => t.done).map(t => t.id));
  const myRatings = {};
  for (const r of db.q('SELECT ratee_id, stars FROM ratings WHERE collab_id=? AND rater_id=?').all(c.id, me)) myRatings[r.ratee_id] = r.stars;
  return {
    id: c.id, title: c.title, type: c.type, shape: c.shape, deliv: c.deliv, deadline: c.deadline,
    organizer: c.organizer_id, iOrganize, status: viewStatus(c, me, ms), teamStatus: c.status, doneAt: c.done_at,
    partner, give, get, cash, cashDir,
    members: ms.map(m => ({ id: m.user_id, role: m.role, gives: m.gives, gets: m.gets, givesTo: m.gives_to, cash: m.cash, state: m.state,
      agreed: !!m.agreed, partDone: !!m.part_done, organizer: m.user_id === c.organizer_id, showFiles: !!m.show_files, spot: m.spot_id })),
    spots: spotsOf(db, c.id).map(s => ({ id: s.id, need: s.need, role: s.role, gives: s.gives, gets: s.gets })),
    agree: { me: !!mine.agreed, done: joined.filter(m => m.agreed).length, total: joined.length },
    myRatings, rating: partner ? myRatings[partner] ?? null : null,
    tasks: tasks.map(t => ({ id: t.id, t: t.text, d: !!t.done, owner: t.owner_id, waitsOn: t.waits_on, blocked: !!t.waits_on && !doneIds.has(t.waits_on) })),
    msgs: db.q(`SELECT m.id, m.sender_id, m.body, m.created_at, t.text tr, t.src FROM messages m LEFT JOIN message_translations t ON t.message_id=m.id AND t.lang=?
                WHERE m.collab_id=? ORDER BY m.id`).all(lang, c.id).map(m => ({ id: m.id, from: m.sender_id, m: m.sender_id === me ? 1 : 0, t: m.body, at: m.created_at,
      ...(m.tr != null && m.sender_id !== me && m.src !== lang ? { tr: { text: m.tr, from: m.src } } : {}) })),
    files: db.q('SELECT id,name,size,stored,uploader_id FROM files WHERE collab_id=? ORDER BY created_at').all(c.id).map(f => ({ id: f.id, name: f.name, size: f.size, stored: !!f.stored, by: f.uploader_id })),
    customers: db.q('SELECT count(*) n FROM customers WHERE collab_id=?').get(c.id).n,
    filesPublic: filesConsented(db, c.id),
    inPortfolio: !!db.q('SELECT 1 FROM portfolio_items WHERE user_id=? AND collab_id=?').get(me, c.id)
  };
}

/** Everything the app needs for one user, in the shape the front end works with. */
function stateFor(db, u) {
  const me = u.id;
  const disc = discoverable(db, u);
  const collabRows = db.q(`SELECT c.* FROM collabs c JOIN collab_members m ON m.collab_id=c.id WHERE m.user_id=? ORDER BY c.updated_at DESC`).all(me);
  const people = new Map(disc.map(x => [x.id, publicPerson(db, x, true)]));
  for (const c of collabRows) for (const m of membersOf(db, c.id)) {
    if (m.user_id !== me && !people.has(m.user_id)) { const pu = getUser(db, m.user_id); if (pu) people.set(pu.id, publicPerson(db, pu, false)); }
  }
  const discIds = new Set(disc.map(x => x.id));
  const tests = {};
  for (const t of db.q('SELECT * FROM tests WHERE user_id=?').all(me)) tests[t.key] = t.key === 'basics' ? { role: t.role } : { best: t.best, total: t.total, last: t.last };
  const manual = {};
  for (const m of db.q('SELECT mission_id,value FROM mission_progress WHERE user_id=?').all(me)) manual[m.mission_id] = m.value;
  const p = prof(u);
  const myCollabIds = new Set(collabRows.map(c => c.id));
  const spotOpps = db.q(`SELECT s.*, c.title, c.type, c.deadline, c.organizer_id, c.shape FROM collab_spots s JOIN collabs c ON c.id=s.collab_id
                         WHERE c.status IN ('forming','agreement','active') ORDER BY c.updated_at DESC LIMIT 100`).all()
    .filter(s => discIds.has(s.organizer_id) && !myCollabIds.has(s.collab_id))
    .map(s => ({ kind: 'spot', id: 'spot_' + s.id, spot: s.id, collab: s.collab_id, by: s.organizer_id, title: s.title, need: s.need || (s.role ? ROLES[s.role].name : 'A team member'),
      role: s.role, offer: s.gets, deliv: s.gives, type: s.type, shape: s.shape, people: 1, deadline: s.deadline,
      team: membersOf(db, s.collab_id).filter(m => m.state === 'joined').map(m => m.user_id) }));
  return {
    account: { email: u.email || 'demo', demo: u.kind === 'demo' },
    me: { id: me, lang: 'en', name: '', roles: ['founder'], intro: '', loc: '', mode: 'online', ind: [], skills: '', offers: [], needs: [], biz: '', product: '', icp: '', base: 0, budget: '0', goal: '', link: '', ...p },
    onboarded: !!u.onboarded, beginner: !!u.beginner, pledge: !!u.pledge, locked: isLocked(db, u),
    publicPage: u.kind === 'demo' ? null : `/u/${me}`,
    languages: langsFor(db), translation: !!db.features?.translation,
    proof: proofSummary(db, u),
    customers: db.q('SELECT id,name,src,amt,date,collab_id collab FROM customers WHERE user_id=? ORDER BY date, created_at').all(me),
    manual,
    seen: db.q('SELECT target_id id, kind FROM swipes WHERE user_id=? ORDER BY id').all(me),
    liked: db.q('SELECT target_id id FROM connections WHERE user_id=? ORDER BY created_at').all(me).map(r => r.id),
    collabs: collabRows.map(c => collabView(db, c, me)),
    offers: db.q(`SELECT id,title,need,offer,deliv,type,people,deadline FROM offers WHERE user_id=? AND status='open' ORDER BY created_at DESC`).all(me),
    opps: [
      ...spotOpps,
      ...db.q(`SELECT id,user_id by_id,title,need,offer,deliv,type,people,deadline FROM offers WHERE status='open' AND user_id<>? ORDER BY created_at DESC`).all(me)
        .filter(o => discIds.has(o.by_id)).map(({ by_id, ...o }) => ({ kind: 'offer', ...o, by: by_id }))
    ],
    portfolio: db.q('SELECT * FROM portfolio_items WHERE user_id=? ORDER BY pos, created_at DESC').all(me).map(i => itemView(db, i)),
    confirmRequests: db.q(`SELECT * FROM portfolio_items WHERE partner_id=? AND confirm='pending'`).all(me)
      .map(i => ({ item: i.id, by: i.user_id, byName: nameOf(db, i.user_id), title: i.title, summary: i.summary, result: i.result, link: i.link })),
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
      for (const uid of new Set(uids.flat())) for (const res of subs.get(uid) || []) res.write('event: sync\ndata: {}\n\n');
    },
    closeAll() { for (const set of subs.values()) for (const res of set) res.end(); subs.clear(); }
  };
}

/* ---------------- routes ---------------- */
const RE = ['Sounds good, thanks!', 'Got it. I will update you soon.', 'Perfect, let’s keep the deadline.', 'Good question. I will check and reply today.'];
const MAX_FILE = 5 * 1024 * 1024;

function buildRoutes(app) {
  const { db, hub, uploadDir, botDelay, translator } = app;
  db.features = { translation: !!translator };
  const inactiveMs = app.inactiveMs ?? 3 * 864e5;
  const later = (ms, fn) => { const t = setTimeout(() => { try { fn(); } catch (e) { console.error('bot task failed', e); } }, ms * botDelay); app.timers.add(t); t.unref?.(); };
  const now = () => Date.now();
  const touch = id => db.q('UPDATE collabs SET updated_at=? WHERE id=?').run(now(), id);
  const seen = (cid, uid) => db.q('UPDATE collab_members SET last_active=? WHERE collab_id=? AND user_id=?').run(now(), cid, uid);
  const isSeed = id => getUser(db, id)?.kind === 'seed';
  const teamIds = cid => membersOf(db, cid).filter(m => m.state !== 'declined').map(m => m.user_id);
  const say = (cid, uid, text) => {
    const id = Number(db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)').run(cid, uid, text, now()).lastInsertRowid);
    autoTranslate(cid, id, uid);
    return id;
  };
  const userLang = id => prof(getUser(db, id) || {}).lang || 'en';

  /** Translate messages into one language, skipping those already done. Returns how many were translated. */
  async function translateMessages(rows, lang) {
    const has = db.q('SELECT 1 FROM message_translations WHERE message_id=? AND lang=?');
    const todo = rows.filter(r => !has.get(r.id, lang));
    for (let i = 0; i < todo.length; i += 40) {
      const chunk = todo.slice(i, i + 40);
      const out = await translator(chunk.map(r => r.body), lang);
      if (!db.isOpen) return 0;
      const ins = db.q('INSERT OR REPLACE INTO message_translations(message_id,lang,text,src) VALUES(?,?,?,?)');
      db.tx(() => chunk.forEach((r, j) => { if (out[j]) ins.run(r.id, lang, String(out[j].text).slice(0, 4000), String(out[j].from || '').slice(0, 8)); }));
    }
    return todo.length;
  }
  /** After a message is posted: translate it for every other member's language in the background, then refresh their screens. */
  function autoTranslate(cid, msgId, senderId) {
    if (!translator) return;
    const langs = new Set(membersOf(db, cid).filter(m => m.user_id !== senderId && LIVE.includes(m.state) && getUser(db, m.user_id)?.kind !== 'seed').map(m => userLang(m.user_id)));
    if (!langs.size) return;
    const row = db.q('SELECT id, body FROM messages WHERE id=?').get(msgId);
    Promise.all([...langs].map(l => translateMessages([row], l)))
      .then(() => { if (db.isOpen) hub.notify(teamIds(cid)); })
      .catch(e => console.error('message translation failed:', e.message));
  }

  const uiCache = new Map();
  async function uiDict(lang) {
    const rows = db.q('SELECT key, text FROM ui_translations WHERE lang=?').all(lang);
    const dict = Object.fromEntries(rows.map(r => [r.key, r.text]));
    const missing = UI_KEYS.filter(k => !(k in dict));
    for (let i = 0; i < missing.length; i += 80) {
      const chunk = missing.slice(i, i + 80);
      const out = await translator(chunk, lang);
      const ins = db.q('INSERT OR REPLACE INTO ui_translations(lang,key,text) VALUES(?,?,?)');
      db.tx(() => chunk.forEach((k, j) => { if (out[j]?.text) { ins.run(lang, k, String(out[j].text).slice(0, 300)); dict[k] = String(out[j].text); } }));
    }
    return dict;
  }
  const logTeam = (cid, exceptId, text) => { for (const id of teamIds(cid)) if (id !== exceptId) log(db, id, text); };

  function loadCollab(me, id) {
    const c = db.q('SELECT * FROM collabs WHERE id=?').get(id);
    const m = c && db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, me.id);
    if (!c || !m) throw notFound('Collaboration not found');
    return { c, m, org: c.organizer_id === me.id };
  }
  const requireJoined = m => { if (m.state === 'left' || m.state === 'declined') throw forbidden('You are no longer in this project.'); if (m.state !== 'joined') throw conflict('Join the project first.'); };
  const requireOrganizer = (org) => { if (!org) throw forbidden('Only the organizer can do this.'); };
  const reply = (u, ...others) => { hub.notify(u.id, ...others); return { state: stateFor(db, getUser(db, u.id)) }; };
  const liveCount = cid => membersOf(db, cid).filter(m => LIVE.includes(m.state)).length + spotsOf(db, cid).length;

  /** Move a project forward when everyone it was waiting for has answered. Returns the new status. */
  function advance(cid) {
    const c = db.q('SELECT * FROM collabs WHERE id=?').get(cid);
    const ms = membersOf(db, cid);
    const joined = ms.filter(m => m.state === 'joined');
    const pending = ms.filter(m => m.state === 'invited' || m.state === 'countered');
    const open = spotsOf(db, cid).length;
    const set = (status, extra = '') => { db.q(`UPDATE collabs SET status=?, updated_at=?${extra} WHERE id=?`).run(status, now(), cid); c.status = status; };
    if (c.status === 'forming' && !pending.length && !open) {
      if (joined.length >= 2) { db.q('UPDATE collab_members SET agreed=0 WHERE collab_id=?').run(cid); set('agreement'); logTeam(cid, null, `Everyone is in for “${c.title}”. Confirm the agreement to start.`); }
      else set('declined');
    }
    if (c.status === 'agreement') {
      if (joined.length < 2 && !pending.length && !open) set('declined');
      else if (joined.length >= 2 && !pending.length && !open && joined.every(m => m.agreed)) { set('active'); logTeam(cid, null, `“${c.title}” is now active`); }
    }
    if (c.status === 'active') {
      const openTasks = db.q('SELECT count(*) n FROM tasks WHERE collab_id=? AND done=0').get(cid).n;
      if (joined.length >= 2 && !pending.length && !open && !openTasks && joined.every(m => m.part_done)) {
        set('done', ', done_at=' + now()); logTeam(cid, null, `“${c.title}” is complete. Rate your team and add it to your portfolio.`);
      }
    }
    return c.status;
  }

  /** Sample profiles have nobody behind them: they agree and finish their part a moment after a person does. */
  function seedsFollow(cid, what) {
    const seeds = membersOf(db, cid).filter(m => m.state === 'joined' && isSeed(m.user_id));
    if (!seeds.length) return;
    later(1100, () => {
      db.tx(() => {
        for (const s of seeds) {
          if (what === 'agree') db.q('UPDATE collab_members SET agreed=1 WHERE collab_id=? AND user_id=?').run(cid, s.user_id);
          if (what === 'part') {
            db.q('UPDATE tasks SET done=1 WHERE collab_id=? AND owner_id=?').run(cid, s.user_id);
            db.q('UPDATE collab_members SET part_done=1 WHERE collab_id=? AND user_id=?').run(cid, s.user_id);
          }
        }
        advance(cid);
      });
      hub.notify(teamIds(cid));
    });
  }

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
    const profile = { name, roles: ['founder'], intro: '', loc: '', mode: 'online', ind: [], skills: '', offers: [], needs: [], biz: '', product: '', icp: '', base: 0, budget: '0', goal: '', link: '' };
    db.tx(() => {
      db.q(`INSERT INTO users(id,email,pw_hash,kind,profile,created_at) VALUES(?,?,?,'member',?,?)`).run(id, email, hash, JSON.stringify(profile), now());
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
  }, { stream: true });

  /* --- me --- */
  route('PATCH', '/me', ({ user, body }) => {
    const p = prof(user);
    const S = (k, o) => { if (k in body) p[k] = str(body[k], k, o); };
    if ('name' in body) p.name = str(body.name, 'name', { max: 80, required: true });
    S('intro', { max: 600 }); S('loc', { max: 80 }); S('skills', { max: 200 }); S('biz', { max: 80 });
    S('product', { max: 600 }); S('icp', { max: 600 }); S('link', { max: 200 }); S('goal', { max: 200 }); S('title', { max: 80 });
    p.mode = 'online'; // RELAY is for online collaboration only
    if ('lang' in body) p.lang = oneOf(body.lang, readyLangs(db), 'lang');
    if ('headline' in body) p.headline = str(body.headline, 'headline', { max: 60 });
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
    const partners = db.q(`SELECT DISTINCT o.user_id x FROM collab_members m JOIN collab_members o ON o.collab_id=m.collab_id WHERE m.user_id=? AND o.user_id<>?`).all(user.id, user.id).map(r => r.x);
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
    db.tx(() => {
      db.q('INSERT INTO swipes(user_id,target_id,kind,created_at) VALUES(?,?,?,?)').run(user.id, t.id, kind, now());
      if (kind !== 'pass') db.q('INSERT OR IGNORE INTO connections(user_id,target_id,created_at) VALUES(?,?,?)').run(user.id, t.id, now());
      if (kind === 'like') log(db, user.id, `You connected with ${prof(t).name}`);
    });
    return reply(user);
  });
  route('POST', '/swipes/undo', ({ user }) => {
    db.tx(() => {
      const last = db.q('SELECT * FROM swipes WHERE user_id=? ORDER BY id DESC LIMIT 1').get(user.id);
      if (!last) return;
      db.q('DELETE FROM swipes WHERE id=?').run(last.id);
      const shared = db.q('SELECT 1 FROM collab_members a JOIN collab_members b ON a.collab_id=b.collab_id WHERE a.user_id=? AND b.user_id=?').get(user.id, last.target_id);
      if (last.kind !== 'pass' && !shared) db.q('DELETE FROM connections WHERE user_id=? AND target_id=?').run(user.id, last.target_id);
    });
    return reply(user);
  });
  route('DELETE', '/swipes', ({ user }) => { db.q('DELETE FROM swipes WHERE user_id=?').run(user.id); return reply(user); });

  route('GET', '/suggest', ({ user, query }) => {
    const people = discoverable(db, user).map(x => publicPerson(db, x, true));
    const me = { id: user.id, ...prof(user) };
    me.offers = me.offers || []; me.needs = me.needs || [];
    let teamOffers = [];
    if (query.collab) {
      const { c } = loadCollab(user, query.collab);
      teamOffers = membersOf(db, c.id).filter(m => LIVE.includes(m.state) && m.user_id !== user.id)
        .flatMap(m => prof(getUser(db, m.user_id)).offers || []);
    }
    return suggest(me, people, teamOffers);
  });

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
      .run(newId(), user.id, o.title, o.need, o.offer, o.deliv + (o.req ? ' · ' + o.req : ''), o.type, o.people, o.deadline, now());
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
    const name = str(body.name, 'name', { max: 80, required: true });
    let src = str(body.src, 'src', { max: 80, required: !body.collab });
    let cid = null;
    if (body.collab) {
      const { c, m } = loadCollab(user, String(body.collab));
      if (m.state !== 'joined') throw notFound('Collaboration not found');
      cid = c.id; src = c.title;
    }
    const amt = int(body.amt, 'amt', { max: 1e7 });
    db.q('INSERT INTO customers(id,user_id,name,src,amt,date,collab_id,created_at) VALUES(?,?,?,?,?,?,?,?)').run(newId(), user.id, name, src, amt, today(), cid, now());
    log(db, user.id, `New customer: ${name} via ${src}`);
    if (cid) logTeam(cid, user.id, `A new customer came from “${src}”`);
    return reply(user, ...(cid ? teamIds(cid) : []));
  });
  route('DELETE', '/customers/:id', ({ user, params }) => {
    const r = db.q('DELETE FROM customers WHERE id=? AND user_id=?').run(params.id, user.id);
    if (!r.changes) throw notFound('Customer not found');
    return reply(user);
  });

  /* --- team projects --- */
  route('POST', '/collabs', ({ user, body }) => {
    if (isLocked(db, user)) throw forbidden('Pass your role test with 4 of 5 or more to start a collaboration.');
    if (db.q('SELECT count(*) n FROM collabs WHERE organizer_id=? AND created_at>?').get(user.id, now() - 864e5).n >= 30) throw new HttpError(429, 'You started 30 collaborations today. Try again tomorrow.');
    const list = Array.isArray(body.members) ? body.members : null;
    if (!list || !list.length) throw bad('Invite at least one person.', 'members');
    const spotList = Array.isArray(body.spots) ? body.spots : [];
    if (1 + list.length + spotList.length > MAX_TEAM) throw bad(`A team can have up to ${MAX_TEAM} people, you included.`, 'members');
    const shape = body.shape ? oneOf(body.shape, SHAPES, 'shape') : (list.length === 1 && !spotList.length ? 'pair' : 'squad');
    if (shape === 'pair' && (list.length !== 1 || spotList.length)) throw bad('A 1-1 collaboration has exactly one other person.', 'members');
    const v = {
      title: str(body.title, 'title', { max: 120, required: true }), type: oneOf(body.type, EXCHANGE, 'type'),
      deliv: str(body.deliv, 'deliv', { max: 600 }), deadline: date(body.deadline, 'deadline')
    };
    if (v.deadline < today()) throw bad('The deadline is in the past.', 'deadline');
    const ids = new Set([user.id]);
    const members = list.map((m, i) => {
      const u = getUser(db, String(m?.user || ''));
      if (!canSee(db, user, u)) throw notFound('Person not found');
      if (ids.has(u.id)) throw bad('Each person can be in the team once.', 'members');
      ids.add(u.id);
      return {
        id: u.id, role: m.role ? oneOf(m.role, ROLE_KEYS, 'role') : (prof(u).roles?.[0] || null),
        gives: str(m.gives, 'gives', { max: 600, required: true }), gets: str(m.gets, 'gets', { max: 600, required: true }),
        cash: int(m.cash, 'cash', { max: 1e7 }), givesTo: m.givesTo ?? null, pos: i + 1
      };
    });
    const meRow = body.me || {};
    const org = {
      role: meRow.role ? oneOf(meRow.role, ROLE_KEYS, 'role') : (prof(user).roles?.[0] || 'founder'),
      gives: shape === 'pair' ? members[0].gets : str(meRow.gives, 'gives', { max: 600 }),
      gets: shape === 'pair' ? members[0].gives : str(meRow.gets, 'gets', { max: 600 }),
      givesTo: meRow.givesTo ?? null
    };
    for (const g of [org.givesTo, ...members.map(m => m.givesTo)]) if (g != null && !ids.has(g)) throw bad('“Gives to” must be someone in the team.', 'givesTo');
    const spots = spotList.map(s => ({
      need: s.need ? oneOf(s.need, TAGS, 'need') : null, role: s.role ? oneOf(s.role, ROLE_KEYS, 'role') : null,
      gives: str(s.gives, 'gives', { max: 600 }), gets: str(s.gets, 'gets', { max: 600 })
    }));
    const id = newId(), t = now();
    const items = v.deliv.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
    db.tx(() => {
      db.q(`INSERT INTO collabs(id,organizer_id,title,type,shape,deliv,deadline,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'forming',?,?)`)
        .run(id, user.id, v.title, v.type, shape, v.deliv, v.deadline, t, t);
      const ins = db.q(`INSERT INTO collab_members(collab_id,user_id,pos,role,gives,gets,gives_to,cash,state,last_active) VALUES(?,?,?,?,?,?,?,?,?,?)`);
      ins.run(id, user.id, 0, org.role, org.gives, org.gets, org.givesTo, 0, 'joined', t);
      for (const m of members) ins.run(id, m.id, m.pos, m.role, m.gives, m.gets, m.givesTo, m.cash, 'invited', t);
      for (const s of spots) db.q('INSERT INTO collab_spots(id,collab_id,need,role,gives,gets) VALUES(?,?,?,?,?,?)').run(newId(), id, s.need, s.role, s.gives, s.gets);
      if (items.length) items.concat(['Final review']).forEach((txt, i) => db.q('INSERT INTO tasks(id,collab_id,pos,text,owner_id) VALUES(?,?,?,?,?)').run(newId(), id, i, txt.slice(0, 200), txt === 'Final review' && i === items.length ? user.id : null));
      for (const m of members) {
        db.q('INSERT OR IGNORE INTO connections(user_id,target_id,created_at) VALUES(?,?,?)').run(user.id, m.id, t);
        log(db, m.id, members.length > 1 ? `${prof(user).name} invited you to a team: “${v.title}”` : `${prof(user).name} sent you a proposal`);
      }
      log(db, user.id, members.length > 1 ? `You started the team “${v.title}”` : `You sent a proposal to ${nameOf(db, members[0].id)}`);
    });
    return { id, ...reply(user, ...members.map(m => m.id)) };
  });

  route('POST', '/collabs/:id/accept', ({ user, params, body }) => {
    const { c, m, org } = loadCollab(user, params.id);
    if (c.status === 'done' || c.status === 'declined') throw conflict('This collaboration is closed.');
    let who = user.id;
    if (body.member && body.member !== user.id) {
      requireOrganizer(org);
      const t = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, String(body.member));
      if (!t || !['countered', 'applied'].includes(t.state)) throw conflict('There is nothing from this person to accept.');
      who = t.user_id;
    } else if (m.state !== 'invited') throw conflict('This is not waiting for you.');
    db.tx(() => {
      const row = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, who);
      db.q(`UPDATE collab_members SET state='joined', agreed=?, last_active=? WHERE collab_id=? AND user_id=?`).run(c.status === 'active' ? 1 : 0, now(), c.id, who);
      if (row.spot_id) db.q('DELETE FROM collab_spots WHERE id=?').run(row.spot_id);
      if (c.shape === 'pair' && row.state === 'countered') db.q('UPDATE collab_members SET gives=?, gets=? WHERE collab_id=? AND user_id=?').run(row.gets, row.gives, c.id, c.organizer_id);
      logTeam(c.id, who, `${nameOf(db, who)} joined “${c.title}”`);
      advance(c.id);
    });
    touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/decline', ({ user, params, body }) => {
    const { c, m, org } = loadCollab(user, params.id);
    if (c.status === 'done' || c.status === 'declined') throw conflict('This collaboration is closed.');
    const notify = teamIds(c.id);
    db.tx(() => {
      if (body.member && body.member !== user.id) {
        requireOrganizer(org);
        const t = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, String(body.member));
        if (!t || !['countered', 'applied', 'invited'].includes(t.state)) throw conflict('There is nothing from this person to decline.');
        db.q(`UPDATE collab_members SET state='declined' WHERE collab_id=? AND user_id=?`).run(c.id, t.user_id);
        log(db, t.user_id, `${prof(user).name} declined your request for “${c.title}”`);
      } else if (org) {
        if (!['forming', 'agreement'].includes(c.status)) throw conflict('A running project cannot be cancelled.');
        db.q(`UPDATE collabs SET status='declined', updated_at=? WHERE id=?`).run(now(), c.id);
        logTeam(c.id, user.id, `${prof(user).name} cancelled “${c.title}”`);
        log(db, user.id, `You withdrew “${c.title}”`);
        return;
      } else if (['invited', 'countered', 'applied'].includes(m.state)) {
        db.q(`UPDATE collab_members SET state='declined' WHERE collab_id=? AND user_id=?`).run(c.id, user.id);
        logTeam(c.id, user.id, `${prof(user).name} declined “${c.title}”`);
      } else throw conflict('Use “Leave” to step out of a project you joined.');
      advance(c.id);
    });
    touch(c.id);
    return reply(user, notify);
  });

  route('POST', '/collabs/:id/counter', ({ user, params, body }) => {
    const { c, m, org } = loadCollab(user, params.id);
    if (c.status !== 'forming' && c.status !== 'agreement') throw conflict('Terms can only change before work starts.');
    const gives = str(body.gives, 'gives', { max: 600, required: true }), gets = str(body.gets, 'gets', { max: 600, required: true });
    const note = str(body.note, 'note', { max: 300 });
    const deadline = body.deadline ? date(body.deadline, 'deadline') : null;
    db.tx(() => {
      if (body.member && body.member !== user.id) {
        requireOrganizer(org);
        const t = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, String(body.member));
        if (!t || !['countered', 'invited'].includes(t.state)) throw conflict('You can send new terms to someone who has not joined yet.');
        db.q(`UPDATE collab_members SET gives=?, gets=?, state='invited' WHERE collab_id=? AND user_id=?`).run(gives, gets, c.id, t.user_id);
        if (c.shape === 'pair') db.q('UPDATE collab_members SET gives=?, gets=? WHERE collab_id=? AND user_id=?').run(gets, gives, c.id, user.id);
        log(db, t.user_id, `${prof(user).name} sent new terms for “${c.title}”`);
      } else {
        if (m.state !== 'invited') throw conflict('You can only change terms that are waiting for you.');
        db.q(`UPDATE collab_members SET gives=?, gets=?, state='countered', last_active=? WHERE collab_id=? AND user_id=?`).run(gives, gets, now(), c.id, user.id);
        log(db, c.organizer_id, `${prof(user).name} suggested changes to “${c.title}”`);
      }
      if (deadline) db.q('UPDATE collabs SET deadline=? WHERE id=?').run(deadline, c.id);
      db.q('UPDATE collab_members SET agreed=0 WHERE collab_id=?').run(c.id);
      say(c.id, user.id, 'I suggested some changes to the terms.' + (note ? ' ' + note : ''));
    });
    touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/lock', ({ user, params }) => {
    const { c, org } = loadCollab(user, params.id);
    requireOrganizer(org);
    if (c.status === 'done' || c.status === 'declined') throw conflict('This collaboration is closed.');
    db.tx(() => {
      db.q('DELETE FROM collab_spots WHERE collab_id=?').run(c.id);
      db.q(`UPDATE collab_members SET state='declined' WHERE collab_id=? AND state='applied'`).run(c.id);
      advance(c.id);
    });
    touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/invite', ({ user, params, body }) => {
    const { c, org } = loadCollab(user, params.id);
    requireOrganizer(org);
    if (c.status === 'done' || c.status === 'declined') throw conflict('This collaboration is closed.');
    const u = getUser(db, String(body.user || ''));
    if (!canSee(db, user, u)) throw notFound('Person not found');
    const existing = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, u.id);
    if (existing && LIVE.includes(existing.state)) throw conflict('This person is already in the team.');
    let spot = null;
    if (body.spot) { spot = db.q('SELECT * FROM collab_spots WHERE id=? AND collab_id=?').get(String(body.spot), c.id); if (!spot) throw notFound('Spot not found'); }
    if (!spot && liveCount(c.id) >= MAX_TEAM) throw bad(`A team can have up to ${MAX_TEAM} people.`, 'members');
    const gives = spot ? spot.gives : str(body.gives, 'gives', { max: 600, required: true });
    const gets = spot ? spot.gets : str(body.gets, 'gets', { max: 600, required: true });
    const role = spot?.role || (body.role ? oneOf(body.role, ROLE_KEYS, 'role') : prof(u).roles?.[0] || null);
    db.tx(() => {
      const pos = db.q('SELECT coalesce(max(pos),0)+1 p FROM collab_members WHERE collab_id=?').get(c.id).p;
      db.q(`INSERT INTO collab_members(collab_id,user_id,pos,role,gives,gets,state,spot_id,last_active) VALUES(?,?,?,?,?,?,'invited',?,?)
            ON CONFLICT(collab_id,user_id) DO UPDATE SET role=excluded.role, gives=excluded.gives, gets=excluded.gets, state='invited', agreed=0, part_done=0, spot_id=excluded.spot_id`)
        .run(c.id, u.id, pos, role, gives, gets, spot?.id || null, now());
      if (c.status === 'agreement') db.q(`UPDATE collabs SET status='forming' WHERE id=?`).run(c.id);
      log(db, u.id, `${prof(user).name} invited you to “${c.title}”`);
    });
    touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/spots/:spot/apply', ({ user, params, body }) => {
    const c = db.q('SELECT * FROM collabs WHERE id=?').get(params.id);
    const spot = c && db.q('SELECT * FROM collab_spots WHERE id=? AND collab_id=?').get(params.spot, c.id);
    if (!c || !spot || !canSee(db, user, getUser(db, c.organizer_id)) || !['forming', 'agreement', 'active'].includes(c.status)) throw notFound('This spot is no longer open.');
    const existing = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, user.id);
    if (existing && LIVE.includes(existing.state)) throw conflict('You are already in this team.');
    const note = str(body.note, 'note', { max: 300 });
    db.tx(() => {
      const pos = db.q('SELECT coalesce(max(pos),0)+1 p FROM collab_members WHERE collab_id=?').get(c.id).p;
      db.q(`INSERT INTO collab_members(collab_id,user_id,pos,role,gives,gets,state,spot_id,last_active) VALUES(?,?,?,?,?,?,'applied',?,?)
            ON CONFLICT(collab_id,user_id) DO UPDATE SET role=excluded.role, gives=excluded.gives, gets=excluded.gets, state='applied', agreed=0, part_done=0, spot_id=excluded.spot_id`)
        .run(c.id, user.id, pos, spot.role || prof(user).roles?.[0] || null, spot.gives, spot.gets, spot.id, now());
      say(c.id, user.id, `I would like to take the spot${spot.need ? ' for ' + spot.need : ''}.` + (note ? ' ' + note : ''));
      log(db, c.organizer_id, `${prof(user).name} applied to join “${c.title}”`);
    });
    touch(c.id);
    if (isSeed(c.organizer_id)) later(1300, () => {   // sample organizers accept applicants
      const row = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, user.id);
      if (row?.state !== 'applied') return;
      db.tx(() => {
        db.q(`UPDATE collab_members SET state='joined', agreed=? WHERE collab_id=? AND user_id=?`).run(c.status === 'active' ? 1 : 0, c.id, user.id);
        db.q('DELETE FROM collab_spots WHERE id=?').run(spot.id);
        say(c.id, c.organizer_id, 'Welcome to the team!');
        advance(c.id);
      });
      hub.notify(teamIds(c.id));
    });
    return reply(user, c.organizer_id);
  });

  // Sample profiles have nobody behind them. This lets a user see the next step.
  route('POST', '/collabs/:id/simulate-accept', ({ user, params }) => {
    const { c } = loadCollab(user, params.id);
    const seeds = membersOf(db, c.id).filter(m => ['invited', 'countered'].includes(m.state) && isSeed(m.user_id));
    if (!seeds.length) throw conflict('No sample profiles are waiting to answer.');
    db.tx(() => {
      for (const s of seeds) {
        db.q(`UPDATE collab_members SET state='joined', agreed=1 WHERE collab_id=? AND user_id=?`).run(c.id, s.user_id);
        if (s.spot_id) db.q('DELETE FROM collab_spots WHERE id=?').run(s.spot_id);
      }
      say(c.id, seeds[0].user_id, 'Happy to do this! I confirmed the agreement.');
      log(db, user.id, seeds.length > 1 ? `${seeds.length} people joined “${c.title}”` : `${nameOf(db, seeds[0].user_id)} accepted “${c.title}”`);
      advance(c.id);
    });
    touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/confirm', ({ user, params }) => {
    const { c, m } = loadCollab(user, params.id);
    if (c.status !== 'agreement') throw conflict('There is no agreement to confirm.');
    requireJoined(m);
    let status;
    db.tx(() => {
      db.q('UPDATE collab_members SET agreed=1, last_active=? WHERE collab_id=? AND user_id=?').run(now(), c.id, user.id);
      logTeam(c.id, user.id, `${prof(user).name} confirmed the agreement for “${c.title}”`);
      status = advance(c.id);
    });
    if (status === 'agreement') seedsFollow(c.id, 'agree');
    touch(c.id);
    return { activated: status === 'active', ...reply(user, teamIds(c.id)) };
  });

  const partDone = ({ user, params }) => {
    const { c, m } = loadCollab(user, params.id);
    if (c.status !== 'active') throw conflict('Only active collaborations can be completed.');
    requireJoined(m);
    const open = db.q('SELECT count(*) n FROM tasks WHERE collab_id=? AND owner_id=? AND done=0').get(c.id, user.id).n;
    if (open) throw conflict(`Finish your tasks first (${open} left).`);
    let status;
    db.tx(() => {
      db.q('UPDATE collab_members SET part_done=1, last_active=? WHERE collab_id=? AND user_id=?').run(now(), c.id, user.id);
      logTeam(c.id, user.id, `${prof(user).name} finished their part of “${c.title}”`);
      status = advance(c.id);
    });
    if (status === 'active') seedsFollow(c.id, 'part');
    touch(c.id);
    return { done: status === 'done', ...reply(user, teamIds(c.id)) };
  };
  route('POST', '/collabs/:id/part-done', partDone);
  route('POST', '/collabs/:id/complete', partDone);

  route('POST', '/collabs/:id/rate', ({ user, params, body }) => {
    const { c, m } = loadCollab(user, params.id);
    const target = String(body.member || '');
    if (target === user.id) throw bad('You cannot rate yourself.', 'member');
    if (c.status !== 'done') throw conflict('You can rate your team once the collaboration is completed.');
    if (m.state !== 'joined') throw forbidden('Only people who finished the project can rate.');
    const t = db.q(`SELECT * FROM collab_members WHERE collab_id=? AND user_id=? AND state='joined'`).get(c.id, target);
    if (!t) throw bad('Rate someone who was in the team.', 'member');
    const stars = int(body.stars, 'stars', { min: 1, max: 5 });
    const review = str(body.review, 'review', { max: 500 });
    db.q(`INSERT INTO ratings(collab_id,rater_id,ratee_id,stars,review,created_at) VALUES(?,?,?,?,?,?)
          ON CONFLICT(collab_id,rater_id,ratee_id) DO UPDATE SET stars=excluded.stars, review=excluded.review`).run(c.id, user.id, target, stars, review, now());
    return reply(user, target);
  });

  /** Take someone out of a team: hand their tasks to the organizer and reopen their place. */
  function vacate(c, uid, state) {
    const row = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, uid);
    db.q(`UPDATE collab_members SET state=?, agreed=0 WHERE collab_id=? AND user_id=?`).run(state, c.id, uid);
    db.q('UPDATE tasks SET owner_id=? WHERE collab_id=? AND owner_id=? AND done=0').run(c.organizer_id, c.id, uid);
    if (row.state === 'joined') db.q('INSERT INTO collab_spots(id,collab_id,need,role,gives,gets) VALUES(?,?,?,?,?,?)').run(newId(), c.id, null, row.role, row.gives, row.gets);
  }

  route('POST', '/collabs/:id/leave', ({ user, params }) => {
    const { c, m, org } = loadCollab(user, params.id);
    if (org) throw conflict('The organizer cannot leave. Cancel the project, or finish it.');
    if (!['forming', 'agreement', 'active'].includes(c.status)) throw conflict('This collaboration is closed.');
    if (m.state !== 'joined') throw conflict('You are not in this team.');
    const notify = teamIds(c.id);
    db.tx(() => {
      vacate(c, user.id, 'left');
      say(c.id, user.id, 'I have left the project. My unfinished tasks went back to the organizer.');
      logTeam(c.id, user.id, `${prof(user).name} left “${c.title}”. Their spot is open again.`);
      advance(c.id);
    });
    touch(c.id);
    return reply(user, notify);
  });

  route('POST', '/collabs/:id/remove', ({ user, params, body }) => {
    const { c, org } = loadCollab(user, params.id);
    requireOrganizer(org);
    const t = db.q('SELECT * FROM collab_members WHERE collab_id=? AND user_id=?').get(c.id, String(body.member || ''));
    if (!t || t.user_id === user.id || !LIVE.includes(t.state)) throw notFound('Member not found');
    if (c.status === 'active' && t.state === 'joined' && now() - t.last_active < inactiveMs) {
      throw conflict(`${nameOf(db, t.user_id)} was active in the last ${Math.round(inactiveMs / 864e5)} days. Message them first; you can replace someone after ${Math.round(inactiveMs / 864e5)} days without a reply.`);
    }
    const notify = teamIds(c.id);
    db.tx(() => {
      vacate(c, t.user_id, 'left');
      log(db, t.user_id, `You were removed from “${c.title}”`);
      say(c.id, user.id, `${nameOf(db, t.user_id)} is no longer in the team. Their spot is open again.`);
      advance(c.id);
    });
    touch(c.id);
    return reply(user, notify);
  });

  route('PATCH', '/collabs/:id/me', ({ user, params, body }) => {
    const { c, m } = loadCollab(user, params.id);
    if (m.state !== 'joined') throw forbidden('Only team members can change this.');
    if ('showFiles' in body) db.q('UPDATE collab_members SET show_files=? WHERE collab_id=? AND user_id=?').run(+bool(body.showFiles), c.id, user.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/tasks', ({ user, params, body }) => {
    const { c, m } = loadCollab(user, params.id);
    requireJoined(m);
    if (c.status !== 'active') throw conflict('Tasks can be added while the collaboration is active.');
    const text = str(body.text, 'text', { max: 200, required: true });
    const owner = body.owner ? String(body.owner) : null;
    if (owner && !db.q(`SELECT 1 FROM collab_members WHERE collab_id=? AND user_id=? AND state='joined'`).get(c.id, owner)) throw bad('The owner must be in the team.', 'owner');
    const waits = body.waitsOn ? String(body.waitsOn) : null;
    if (waits && !db.q('SELECT 1 FROM tasks WHERE id=? AND collab_id=?').get(waits, c.id)) throw bad('Unknown task to wait on.', 'waitsOn');
    const n = db.q('SELECT count(*) n, coalesce(max(pos),-1) mx FROM tasks WHERE collab_id=?').get(c.id);
    if (n.n >= 50) throw conflict('A collaboration can have up to 50 tasks.');
    db.q('INSERT INTO tasks(id,collab_id,pos,text,owner_id,waits_on) VALUES(?,?,?,?,?,?)').run(newId(), c.id, n.mx + 1, text, owner, waits);
    if (owner && owner !== user.id) log(db, owner, `New task for you in “${c.title}”: ${text}`);
    seen(c.id, user.id); touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('PATCH', '/collabs/:id/tasks/:task', ({ user, params, body }) => {
    const { c, m, org } = loadCollab(user, params.id);
    requireJoined(m);
    if (c.status !== 'active') throw conflict('Tasks can change while the collaboration is active.');
    const t = db.q('SELECT * FROM tasks WHERE id=? AND collab_id=?').get(params.task, c.id);
    if (!t) throw notFound('Task not found');
    db.tx(() => {
      if ('owner' in body) {
        if (!org && t.owner_id !== user.id) throw forbidden('Only the organizer or the task owner can hand a task over.');
        const owner = body.owner ? String(body.owner) : null;
        if (owner && !db.q(`SELECT 1 FROM collab_members WHERE collab_id=? AND user_id=? AND state='joined'`).get(c.id, owner)) throw bad('The owner must be in the team.', 'owner');
        db.q('UPDATE tasks SET owner_id=? WHERE id=?').run(owner, t.id);
      }
      if ('done' in body) {
        const done = bool(body.done);
        if (done && t.waits_on && !db.q('SELECT done FROM tasks WHERE id=?').get(t.waits_on)?.done) throw conflict('This task waits for an earlier one. The baton has not reached it yet.');
        db.q('UPDATE tasks SET done=? WHERE id=?').run(+done, t.id);
        if (!done) db.q(`UPDATE collab_members SET part_done=0 WHERE collab_id=? AND user_id=?`).run(c.id, t.owner_id || '');
        if (done && !t.done) {
          log(db, user.id, `Task done: ${t.text}`);
          for (const nx of db.q('SELECT * FROM tasks WHERE collab_id=? AND waits_on=? AND done=0').all(c.id, t.id)) {
            if (nx.owner_id && nx.owner_id !== user.id) log(db, nx.owner_id, `The baton is yours: “${nx.text}” can start now`);
          }
        }
      }
    });
    seen(c.id, user.id); touch(c.id);
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/messages', ({ user, params, body }) => {
    const { c, m } = loadCollab(user, params.id);
    if (m.state === 'left' || m.state === 'declined') throw forbidden('You are no longer in this project.');
    if (c.status === 'declined') throw conflict('This collaboration was declined.');
    const text = str(body.text, 'text', { max: 2000, required: true });
    say(c.id, user.id, text);
    seen(c.id, user.id); touch(c.id);
    const seeds = membersOf(db, c.id).filter(x => x.user_id !== user.id && LIVE.includes(x.state) && isSeed(x.user_id));
    if (seeds.length) later(1300, () => {
      if (!db.q('SELECT 1 FROM collabs WHERE id=?').get(c.id)) return;
      say(c.id, seeds[0].user_id, RE[Math.floor(Math.random() * RE.length)]);
      touch(c.id);
      hub.notify(teamIds(c.id));
    });
    return reply(user, teamIds(c.id));
  });

  route('POST', '/collabs/:id/files', ({ user, params, raw, req }) => {
    const { c, m } = loadCollab(user, params.id);
    requireJoined(m);
    if (c.status !== 'active') throw conflict('Files can be shared while the collaboration is active.');
    if (!raw || !raw.length) throw bad('The file is empty.', 'file');
    if (db.q('SELECT count(*) n FROM files WHERE collab_id=?').get(c.id).n >= 100) throw conflict('A collaboration can hold up to 100 files.');
    let name = '';
    try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); } catch { /* keep empty */ }
    name = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim().slice(0, 120) || 'file';
    const id = newId(16);
    fs.writeFileSync(path.join(uploadDir, id), raw);
    db.q('INSERT INTO files(id,collab_id,uploader_id,name,mime,size,stored,created_at) VALUES(?,?,?,?,?,?,1,?)')
      .run(id, c.id, user.id, name, 'application/octet-stream', raw.length, now());
    logTeam(c.id, user.id, `${prof(user).name} shared ${name}`);
    seen(c.id, user.id); touch(c.id);
    return reply(user, teamIds(c.id));
  }, { raw: MAX_FILE });

  const sendFile = (res, f) => {
    const p = path.join(uploadDir, f.id);
    if (!f.stored || !fs.existsSync(p)) throw notFound('This is a sample file with no content.');
    res.writeHead(200, {
      'content-type': 'application/octet-stream', 'content-length': f.size,
      'content-disposition': `attachment; filename="${f.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'cache-control': 'private, no-store'
    });
    fs.createReadStream(p).pipe(res);
  };

  route('GET', '/files/:id', ({ user, params, res }) => {
    const f = db.q('SELECT * FROM files WHERE id=?').get(params.id);
    if (!f) throw notFound('File not found');
    const { m } = loadCollab(user, f.collab_id);
    if (!LIVE.includes(m.state)) throw notFound('File not found');
    sendFile(res, f);
  }, { stream: true });

  route('POST', '/collabs/:id/translate', async ({ user, params }) => {
    const { c, m } = loadCollab(user, params.id);
    if (!LIVE.includes(m.state)) throw notFound('Collaboration not found');
    if (!translator) throw new HttpError(501, 'Translation is not set up on this server.');
    const rows = db.q('SELECT id, body FROM messages WHERE collab_id=? AND sender_id<>? ORDER BY id DESC LIMIT 100').all(c.id, user.id);
    const translated = await translateMessages(rows, userLang(user.id));
    return { translated, ...reply(user) };
  });

  /* --- interface languages (public, so the sign-in screen can use them too) --- */
  route('GET', '/i18n', () => ({ languages: langsFor(db), translation: !!translator }), { public: true });
  route('GET', '/i18n/:lang', async ({ params }) => {
    const lang = params.lang;
    if (!readyLangs(db).includes(lang)) throw notFound('Language not available');
    if (lang === 'en') return { lang, dict: {} };
    if (lang === 'cs') return { lang, dict: CS };
    if (!uiCache.has(lang)) uiCache.set(lang, uiDict(lang).finally(() => setTimeout(() => uiCache.delete(lang), 1000)));
    return { lang, dict: await uiCache.get(lang) };
  }, { public: true });

  /* --- portfolio --- */
  function itemFiles(cid, files) {
    if (!Array.isArray(files)) return [];
    if (!cid) throw bad('Files can only be shown from a RELAY project.', 'files');
    const ids = [...new Set(files.map(String))].slice(0, 20);
    for (const id of ids) if (!db.q('SELECT 1 FROM files WHERE id=? AND collab_id=?').get(id, cid)) throw bad('That file is not part of this project.', 'files');
    return ids;
  }

  route('POST', '/portfolio', ({ user, body }) => {
    if (db.q('SELECT count(*) n FROM portfolio_items WHERE user_id=?').get(user.id).n >= 50) throw conflict('You can show up to 50 projects.');
    const id = newId();
    let title, cid = null, partner = null, confirm = 'none';
    if (body.collab) {
      const { c, m } = loadCollab(user, String(body.collab));
      if (c.status !== 'done' || m.state !== 'joined') throw conflict('Only finished projects you completed can become verified proof.');
      if (db.q('SELECT 1 FROM portfolio_items WHERE user_id=? AND collab_id=?').get(user.id, c.id)) throw conflict('This project is already in your portfolio.');
      cid = c.id; title = str(body.title, 'title', { max: 120 }) || c.title;
    } else {
      title = str(body.title, 'title', { max: 120, required: true });
      if (body.partner) {
        const p = getUser(db, String(body.partner));
        if (!canSee(db, user, p) || p.kind === 'seed') throw notFound('Person not found');
        partner = p.id; confirm = 'pending';
      }
    }
    const v = { summary: str(body.summary, 'summary', { max: 600 }), result: str(body.result, 'result', { max: 300 }), link: link(body.link) };
    const files = body.files ? itemFiles(cid, body.files) : [];
    db.q(`INSERT INTO portfolio_items(id,user_id,collab_id,title,summary,result,link,files,visible,pos,partner_id,confirm,created_at) VALUES(?,?,?,?,?,?,?,?,1,0,?,?,?)`)
      .run(id, user.id, cid, title, v.summary, v.result, v.link, JSON.stringify(files), partner, confirm, now());
    if (partner) log(db, partner, `${prof(user).name} asked you to confirm “${title}”`);
    log(db, user.id, `Added “${title}” to your portfolio`);
    return { id, ...reply(user, ...(partner ? [partner] : [])) };
  });

  const ownItem = (user, id) => { const it = db.q('SELECT * FROM portfolio_items WHERE id=? AND user_id=?').get(id, user.id); if (!it) throw notFound('Portfolio item not found'); return it; };
  route('PATCH', '/portfolio/:id', ({ user, params, body }) => {
    const it = ownItem(user, params.id);
    const f = {};
    if ('title' in body) f.title = str(body.title, 'title', { max: 120, required: true });
    if ('summary' in body) f.summary = str(body.summary, 'summary', { max: 600 });
    if ('result' in body) f.result = str(body.result, 'result', { max: 300 });
    if ('link' in body) f.link = link(body.link);
    if ('visible' in body) f.visible = +bool(body.visible);
    if ('pos' in body) f.pos = int(body.pos, 'pos', { max: 1000 });
    if ('files' in body) f.files = JSON.stringify(itemFiles(it.collab_id, body.files));
    const keys = Object.keys(f);
    if (keys.length) db.q(`UPDATE portfolio_items SET ${keys.map(k => k + '=?').join(', ')} WHERE id=?`).run(...keys.map(k => f[k]), it.id);
    return reply(user);
  });
  route('DELETE', '/portfolio/:id', ({ user, params }) => { ownItem(user, params.id); db.q('DELETE FROM portfolio_items WHERE id=?').run(params.id); return reply(user); });
  route('POST', '/portfolio/:id/confirm', ({ user, params, body }) => {
    const it = db.q('SELECT * FROM portfolio_items WHERE id=? AND partner_id=?').get(params.id, user.id);
    if (!it || it.user_id === user.id) throw notFound('Nothing to confirm');
    const yes = bool(body.confirm);
    db.q('UPDATE portfolio_items SET confirm=? WHERE id=?').run(yes ? 'confirmed' : 'disputed', it.id);
    log(db, it.user_id, yes ? `${prof(user).name} confirmed “${it.title}”` : `${prof(user).name} did not confirm “${it.title}”`);
    return reply(user, it.user_id);
  });

  /* --- public profiles (no login) --- */
  route('GET', '/public/:id', ({ params }) => {
    const p = publicProfile(db, params.id);
    if (!p) throw notFound('Profile not found');
    return { profile: p };
  }, { public: true });
  route('GET', '/public/files/:id', ({ params, res }) => {
    const f = db.q('SELECT * FROM files WHERE id=?').get(params.id);
    if (!f) throw notFound('File not found');
    const shown = db.q(`SELECT p.files, u.kind FROM portfolio_items p JOIN users u ON u.id=p.user_id WHERE p.collab_id=? AND p.visible=1 AND u.kind<>'demo'`).all(f.collab_id)
      .some(p => JSON.parse(p.files).includes(f.id));
    if (!shown || !filesConsented(db, f.collab_id)) throw notFound('File not found');
    sendFile(res, f);
  }, { public: true, stream: true });

  return R;
}

module.exports = { buildRoutes, createHub, stateFor, HttpError, MAX_FILE, publicProfile };
