'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const db_ = require('./db');
const auth = require('./auth');
const { seedPeople } = require('./seed');
const { buildRoutes, createHub, HttpError } = require('./api');
const { publicProfile, renderPublicPage } = require('./proof');
const { translatorFromEnv } = require('./translate');

const PUBLIC = path.join(__dirname, '..', 'public');
const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/content.js': 'content.js', '/logo.js': 'logo.js',
  '/icon.svg': 'icon.svg', '/manifest.webmanifest': 'manifest.webmanifest' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json' };
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
const JSON_LIMIT = 64 * 1024;
const DEMO_TTL = 24 * 3600e3;

function createApp(opts = {}) {
  const dataDir = opts.dataDir || process.env.RELAY_DATA || path.join(__dirname, '..', 'data');
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const db = db_.open(opts.dbFile || path.join(dataDir, 'relay.db'));
  seedPeople(db);

  const app = {
    db, uploadDir, hub: createHub(), timers: new Set(),
    botDelay: opts.botDelay ?? Number(process.env.RELAY_BOT_DELAY ?? 1),
    secureCookie: opts.secureCookie ?? process.env.COOKIE_SECURE === '1',
    trustProxy: opts.trustProxy ?? process.env.TRUST_PROXY === '1',
    inactiveMs: opts.inactiveMs,
    translator: opts.translator !== undefined ? opts.translator : translatorFromEnv()
  };
  const routes = buildRoutes(app);
  const limits = {
    auth: auth.limiter(opts.authLimit ?? 10, 60e3),     // signup / login: 10 a minute per IP
    demo: auth.limiter(opts.demoLimit ?? 20, 3600e3),   // demo accounts: 20 an hour per IP
    user: auth.limiter(600, 60e3)                       // everything else: 600 a minute per user
  };

  // Housekeeping: expired sessions and day-old demo accounts (their data cascades away).
  const sweep = () => {
    db.q('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
    const old = db.q(`SELECT id FROM users WHERE kind='demo' AND created_at<?`).all(Date.now() - DEMO_TTL);
    for (const { id } of old) {
      for (const f of db.q('SELECT f.id FROM files f JOIN collabs c ON c.id=f.collab_id WHERE c.a_id=? OR c.b_id=?').all(id, id)) fs.rmSync(path.join(uploadDir, f.id), { force: true });
      db.q('DELETE FROM users WHERE id=?').run(id);
    }
  };
  sweep();
  const sweeper = setInterval(sweep, 3600e3); sweeper.unref();

  const send = (res, status, obj, headers = {}) => {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
    res.end(body);
  };
  const ipOf = req => (app.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const len = Number(req.headers['content-length'] || 0);
      if (len > limit) return reject(new HttpError(413, `Too large (max ${Math.round(limit / 1024)} KB)`));
      const chunks = []; let size = 0;
      req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, `Too large (max ${Math.round(limit / 1024)} KB)`)); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  async function handleApi(req, res, pathname, query) {
    const r = routes.find(x => x.method === req.method && x.re.test(pathname));
    if (!r) {
      const exists = routes.some(x => x.re.test(pathname));
      throw new HttpError(exists ? 405 : 404, exists ? 'Method not allowed' : 'Not found');
    }
    // CSRF: browsers cannot send this header cross-site without a CORS preflight, which we never allow.
    if (req.method !== 'GET' && req.headers['x-relay'] !== '1') throw new HttpError(403, 'Missing request header');
    const cookies = auth.parseCookies(req.headers.cookie);
    const token = cookies[auth.COOKIE];
    const user = auth.sessionUser(db, token);
    if (!r.public && !user) throw new HttpError(401, 'Please log in.');
    if (r.limit && !limits[r.limit](r.limit + ':' + ipOf(req))) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    if (user && !limits.user(user.id)) throw new HttpError(429, 'Slow down a little.');

    let body = {}, raw = null;
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      if (r.raw) raw = await readBody(req, r.raw);
      else {
        const buf = await readBody(req, JSON_LIMIT);
        if (buf.length) {
          if (!String(req.headers['content-type'] || '').includes('application/json')) throw new HttpError(415, 'Send JSON');
          try { body = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON'); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Send a JSON object');
        }
      }
    }
    const m = pathname.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    let cookie = null;
    const setSession = t => { cookie = auth.cookieHeader(t, app.secureCookie); };
    const out = await r.handler({ req, res, user, token, body, raw, params, query, setSession });
    if (r.stream) return;
    send(res, 200, out ?? { ok: true }, cookie ? { 'set-cookie': cookie } : {});
  }

  function serveStatic(req, res, pathname) {
    const file = STATIC[pathname];
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    const p = path.join(PUBLIC, file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)], 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(p).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY)) res.setHeader(k, v);
    if (app.secureCookie) res.setHeader('strict-transport-security', 'max-age=31536000');
    let pathname;
    try { pathname = new URL(req.url, 'http://x').pathname; } catch { res.writeHead(400); return res.end(); }
    if (pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
    const pub = pathname.match(/^\/u\/([\w-]{1,40})$/);
    if (pub) {
      const p = publicProfile(db, pub[1]);
      res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(p ? renderPublicPage(p) : '<!DOCTYPE html><meta charset=utf-8><title>Not found</title><p style="font:16px system-ui;padding:40px">This profile is not public. <a href="/">Go to RELAY</a></p>');
    }
    if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
    let query;
    try { query = Object.fromEntries(new URL(req.url, 'http://x').searchParams); } catch { query = {}; }
    try { await handleApi(req, res, pathname.slice(4), query); }
    catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (res.headersSent) return res.end();
      const status = e instanceof HttpError ? e.status : 500;
      send(res, status, { error: status === 500 ? 'Something went wrong on our side. Try again.' : e.message, field: e.field });
    }
  });

  app.server = server;
  app.close = () => new Promise(resolve => {
    for (const t of app.timers) clearTimeout(t);
    app.hub.closeAll();
    server.closeAllConnections?.();
    server.close(() => { db.close(); resolve(); });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  app.server.listen(port, () => console.log(`RELAY running at http://localhost:${port}`));
  const stop = () => app.close().then(() => process.exit(0));
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

module.exports = { createApp };
