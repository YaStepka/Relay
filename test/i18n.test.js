'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, member, later, ok, sleep } = require('./helpers');

// A stand-in for the real translator: marks text with the target language.
const calls = [];
const translator = async (texts, to) => {
  calls.push({ texts, to });
  return texts.map(t => ({ text: `[${to}] ${t}`, from: /^Ahoj/.test(t) ? 'cs' : 'en' }));
};

let base, stop, bare;
before(async () => ({ base, stop } = await startApp({ translator })));
after(async () => { await stop(); await bare?.stop(); });

async function pair(aLang, bLang) {
  const a = await member(base, { name: 'Ana Lang', offers: ['video'], needs: ['photography'] });
  const b = await member(base, { name: 'Ben Lang', roles: ['creator'], offers: ['photography'], needs: ['video'], unlock: false });
  ok(await a.call('PATCH', '/me', { lang: aLang }));
  ok(await b.call('PATCH', '/me', { lang: bLang }));
  const { id } = ok(await a.call('POST', '/collabs', { title: 'Swap', type: 'Skill for skill', deliv: '', deadline: later, members: [{ user: b.id, gives: 'Photos', gets: 'Video' }] }));
  ok(await b.call('POST', `/collabs/${id}/accept`));
  return { a, b, id };
}

test('each person picks an app language; unknown languages are refused', async () => {
  const a = await member(base, { name: 'Lia Lang' });
  const s = ok(await a.call('PATCH', '/me', { lang: 'cs' })).state;
  assert.equal(s.me.lang, 'cs');
  assert.equal((await a.call('PATCH', '/me', { lang: 'xx' })).status, 400);
  assert.ok(s.languages.some(l => l.code === 'cs'), 'the state lists the languages on offer');
  assert.equal(s.translation, true);
});

test('Czech ships with the app; other languages are machine-translated once and cached', async () => {
  const c = client(base);
  const cs = ok(await c.call('GET', '/i18n/cs'));
  assert.equal(cs.dict['Collabs'], 'Spolupráce');
  assert.deepEqual(ok(await c.call('GET', '/i18n/en')).dict, {});
  calls.length = 0;
  const de = ok(await c.call('GET', '/i18n/de'));
  assert.equal(de.dict['Collabs'], '[de] Collabs');
  const n = calls.length;
  assert.ok(n >= 1);
  ok(await c.call('GET', '/i18n/de'));
  assert.equal(calls.length, n, 'the second request comes from the cache');
  assert.equal((await c.call('GET', '/i18n/xx')).status, 404);
});

test('chat messages are translated into each reader’s language automatically', async () => {
  const { a, b, id } = await pair('cs', 'en');
  ok(await b.call('POST', `/collabs/${id}/messages`, { text: 'Hello there' }));
  await sleep(50);
  const forA = (await a.collab(id)).msgs.find(m => m.t === 'Hello there');
  assert.deepEqual(forA.tr, { text: '[cs] Hello there', from: 'en' });
  const forB = (await b.collab(id)).msgs.find(m => m.t === 'Hello there');
  assert.equal(forB.tr, undefined, 'your own messages are not translated for you');
});

test('a message already in the reader’s language is shown as it is', async () => {
  const { a, b, id } = await pair('cs', 'en');
  ok(await b.call('POST', `/collabs/${id}/messages`, { text: 'Ahoj, jak se máš?' }));
  await sleep(50);
  const m = (await a.collab(id)).msgs.find(x => x.t.startsWith('Ahoj'));
  assert.equal(m.tr, undefined);
});

test('older messages are translated on request after someone changes language', async () => {
  const { a, b, id } = await pair('en', 'en');
  ok(await b.call('POST', `/collabs/${id}/messages`, { text: 'Before the switch' }));
  await sleep(30);
  ok(await a.call('PATCH', '/me', { lang: 'uk' }));
  const r = ok(await a.call('POST', `/collabs/${id}/translate`));
  assert.ok(r.translated >= 1);
  const m = (await a.collab(id)).msgs.find(x => x.t === 'Before the switch');
  assert.equal(m.tr.text, '[uk] Before the switch');
  const stranger = await member(base, { name: 'Stan Ger' });
  assert.equal((await stranger.call('POST', `/collabs/${id}/translate`)).status, 404);
});

test('without a translator the app still works: only English and Czech are ready, no chat translation', async () => {
  bare = await startApp();
  const a = await member(bare.base, { name: 'No Trans' });
  const s = ok(await a.call('PATCH', '/me', { lang: 'cs' })).state;
  assert.equal(s.translation, false);
  assert.deepEqual(s.languages.filter(l => l.ready).map(l => l.code).sort(), ['cs', 'en']);
  assert.equal((await a.call('PATCH', '/me', { lang: 'de' })).status, 400);
  assert.equal((await client(bare.base).call('GET', '/i18n/de')).status, 404);
});
