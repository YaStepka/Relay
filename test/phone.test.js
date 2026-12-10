'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, member, ok } = require('./helpers');

let base, stop;
before(async () => ({ base, stop } = await startApp()));
after(() => stop());

test('the app lists many languages, and says which ones work on this server', async () => {
  const a = await member(base, { name: 'Lena Many' });
  const s = ok(await a.call('PATCH', '/me', { lang: 'cs' })).state;
  assert.ok(s.languages.length >= 35, `only ${s.languages.length} languages`);
  const by = Object.fromEntries(s.languages.map(l => [l.code, l]));
  assert.equal(by.cs.ready, true);
  assert.equal(by.en.ready, true);
  assert.equal(by.ja.ready, false, 'without a translator only built-in languages are ready');
  assert.equal(by.ar.rtl, true);
  assert.equal((await a.call('PATCH', '/me', { lang: 'ja' })).status, 400);
});

test('the language list is public, so the sign-in screen can offer it', async () => {
  const r = ok(await client(base).call('GET', '/i18n'));
  assert.ok(r.languages.length >= 35);
  assert.equal(r.translation, false);
});

test('collaboration is online only: the in-person setting is gone', async () => {
  const a = await member(base, { name: 'Ola Online' });
  const s = ok(await a.call('PATCH', '/me', { mode: 'in-person' })).state;
  assert.equal(s.me.mode, 'online');
});

test('each person can write the headline on their badge', async () => {
  const a = await member(base, { name: 'Hana Head' });
  const s = ok(await a.call('PATCH', '/me', { headline: 'This is who edits your reels' })).state;
  assert.equal(s.me.headline, 'This is who edits your reels');
  assert.equal((await a.call('PATCH', '/me', { headline: 'x'.repeat(61) })).status, 400);
});

test('the app can be installed on a phone: icon and manifest are served', async () => {
  const icon = await fetch(base + '/icon.svg');
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type'), /image\/svg\+xml/);
  const man = await fetch(base + '/manifest.webmanifest');
  assert.equal(man.status, 200);
  const j = await man.json();
  assert.equal(j.display, 'standalone');
  assert.equal(j.name, 'RELAY');
});

test('public profile pages are phone pages with a badge', async () => {
  const r = await fetch(base + '/u/sam');
  const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /name="viewport"/);
  assert.match(html, /class="badge"/);
  assert.match(html, /THIS IS WHO/i);
});
