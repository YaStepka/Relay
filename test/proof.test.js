'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, member, later, ok } = require('./helpers');

let env, base;
before(async () => { env = await startApp(); base = env.base; });
after(() => env.stop());

async function finishedTeam() {
  const org = await member(base, { name: 'Fia Founder', offers: ['product samples'], needs: ['photography'] });
  const a = await member(base, { name: 'Gus Photo', roles: ['creator'], offers: ['photography'], needs: ['product samples'], unlock: false });
  const b = await member(base, { name: 'Hana Club', roles: ['community'], offers: ['audience access'], unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', {
    title: 'Launch squad', type: 'Product for content', shape: 'squad', deliv: '', deadline: later,
    me: { gives: 'Cases', gets: 'Launch' },
    members: [{ user: a.id, role: 'creator', gives: '12 product photos', gets: '2 cases' }, { user: b.id, role: 'community', gives: 'Newsletter to 640 members', gets: 'Member code' }]
  }));
  for (const c of [a, b]) ok(await c.call('POST', `/collabs/${id}/accept`));
  for (const c of [org, a, b]) ok(await c.call('POST', `/collabs/${id}/confirm`));
  const up = ok(await a.call('POST', `/collabs/${id}/files`, Buffer.from('jpeg bytes'), { 'content-type': 'application/octet-stream', 'x-file-name': 'shot-01.jpg' }));
  const fileId = up.state.collabs.find(c => c.id === id).files[0].id;
  // the founder credits customers to the project
  ok(await org.call('POST', '/customers', { name: 'P.', src: 'ignored', amt: 390, collab: id }));
  ok(await org.call('POST', '/customers', { name: 'Q.', src: 'ignored', amt: 390, collab: id }));
  ok(await org.call('POST', '/customers', { name: 'R.', src: 'Instagram', amt: 390 }));
  for (const c of [org, a, b]) ok(await c.call('POST', `/collabs/${id}/part-done`));
  return { org, a, b, id, fileId };
}

test('customers can be credited to a project; the project and its members get the credit', async () => {
  const { org, a, id } = await finishedTeam();
  const st = await org.state();
  const credited = st.customers.filter(c => c.collab === id);
  assert.equal(credited.length, 2);
  assert.equal(credited[0].src, 'Launch squad', 'the source label is the project');
  assert.equal(st.collabs.find(c => c.id === id).customers, 2);
  const outsider = await member(base);
  const pa = (await outsider.state()).people.find(p => p.id === a.id);
  assert.equal(pa.proof.customers, 2, 'a creator in the team is credited with customers they helped bring');
  const stranger = await member(base);
  assert.equal((await stranger.call('POST', '/customers', { name: 'X', src: 'x', amt: 1, collab: id })).status, 404, 'only members can credit a project');
});

test('a finished project becomes a verified proof card with the whole team on it', async () => {
  const { a, id, fileId } = await finishedTeam();
  const r = ok(await a.call('POST', '/portfolio', { collab: id, summary: 'Shot the launch photos', result: 'Used on the shop and in ads', files: [fileId] }));
  const item = r.state.portfolio[0];
  assert.equal(item.trust, 'verified');
  assert.equal(item.role, 'creator');
  assert.equal(item.contribution, '12 product photos');
  assert.equal(item.customers, 2);
  assert.equal(item.team.length, 3);
  assert.deepEqual(item.team.map(m => m.gives).sort(), ['12 product photos', 'Cases', 'Newsletter to 640 members']);
  assert.equal(item.onTime, true);
  assert.equal((await a.call('POST', '/portfolio', { collab: id })).status, 409, 'one card per project');
});

test('a project that is not finished cannot be shown as verified proof', async () => {
  const org = await member(base);
  const p = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', { title: 'Open', type: 'Skill for skill', deliv: '', deadline: later, members: [{ user: p.id, gives: 'x', gets: 'y' }] }));
  assert.equal((await org.call('POST', '/portfolio', { collab: id })).status, 409);
});

test('public profile page shows proof, never emails or customer names, and files only with everyone’s consent', async () => {
  const { org, a, b, id, fileId } = await finishedTeam();
  ok(await a.call('POST', '/portfolio', { collab: id, summary: 'Shot the launch photos', files: [fileId] }));
  const anon = client(base);
  let r = await anon.call('GET', `/public/${a.id}`);
  assert.equal(r.status, 200);
  const pub = r.body.profile;
  assert.equal(pub.name, 'Gus Photo');
  assert.equal(pub.items.length, 1);
  assert.equal(pub.items[0].trust, 'verified');
  assert.deepEqual(pub.items[0].files, [], 'files hidden until every member agrees');
  assert.ok(!JSON.stringify(r.body).includes('@example.test'));
  assert.ok(!JSON.stringify(r.body).includes('"P."'));
  assert.equal((await anon.call('GET', `/public/files/${fileId}`)).status, 404);

  for (const c of [org, a, b]) ok(await c.call('PATCH', `/collabs/${id}/me`, { showFiles: true }));
  r = await anon.call('GET', `/public/${a.id}`);
  assert.equal(r.body.profile.items[0].files.length, 1);
  const dl = await anon.call('GET', `/public/files/${fileId}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.body.toString(), 'jpeg bytes');
  assert.match(dl.headers.get('content-disposition'), /attachment/);

  ok(await b.call('PATCH', `/collabs/${id}/me`, { showFiles: false }));
  assert.equal((await anon.call('GET', `/public/files/${fileId}`)).status, 404, 'withdrawing consent hides files again');

  const html = await anon.call('GET', `/u/${a.id}`);
  assert.equal(html.status, 200);
  assert.match(html.body, /Gus Photo/);
  assert.match(html.body, /Verified on RELAY/);

  // hidden items and demo accounts are not public
  const item = (await a.state()).portfolio[0];
  ok(await a.call('PATCH', `/portfolio/${item.id}`, { visible: false }));
  assert.equal((await anon.call('GET', `/public/${a.id}`)).body.profile.items.length, 0);
  const d = client(base);
  const demoId = (await d.call('POST', '/auth/demo')).body.state.me.id;
  assert.equal((await anon.call('GET', `/public/${demoId}`)).status, 404);
});

test('outside work is self-reported until a partner confirms it; a dispute removes the confirmation', async () => {
  const me = await member(base, { name: 'Ida Self' });
  const partner = await member(base, { name: 'Jon Partner' });
  let r = ok(await me.call('POST', '/portfolio', { title: 'Logo for a café', summary: 'Brand refresh', result: 'Used on signage', link: 'https://example.com/cafe', partner: partner.id }));
  const item = r.state.portfolio[0];
  assert.equal(item.trust, 'self');
  assert.equal(item.confirm, 'pending');
  const req = (await partner.state()).confirmRequests;
  assert.equal(req.length, 1); assert.equal(req[0].item, item.id);
  assert.equal((await me.call('POST', `/portfolio/${item.id}/confirm`, { confirm: true })).status, 404, 'cannot confirm your own work');
  ok(await partner.call('POST', `/portfolio/${item.id}/confirm`, { confirm: true }));
  assert.equal((await me.state()).portfolio[0].trust, 'confirmed');
  ok(await partner.call('POST', `/portfolio/${item.id}/confirm`, { confirm: false }));
  const after = (await me.state()).portfolio[0];
  assert.equal(after.trust, 'self'); assert.equal(after.confirm, 'disputed');
  assert.equal((await me.call('POST', '/portfolio', { title: 'x', link: 'javascript:alert(1)' })).status, 400, 'only web links');
  const other = await member(base);
  assert.equal((await other.call('DELETE', `/portfolio/${item.id}`)).status, 404, 'cannot delete someone else’s card');
  ok(await me.call('DELETE', `/portfolio/${item.id}`));
});

test('trade circles: finds people who can each help the next one when no pair works', async () => {
  // me needs video. Vic offers video, needs mentoring. Mel offers mentoring, needs product samples. me offers product samples.
  const me = await member(base, { name: 'Cy Circle', offers: ['product samples'], needs: ['video'] });
  const vic = await member(base, { name: 'Vic Video', roles: ['creator'], offers: ['video'], needs: ['mentoring'], unlock: false });
  const mel = await member(base, { name: 'Mel Mentor', roles: ['marketer'], offers: ['mentoring'], needs: ['product samples'], unlock: false });
  const s = ok(await me.call('GET', '/suggest'));
  const circle = s.circles.find(c => c.people.includes(vic.id) && c.people.includes(mel.id));
  assert.ok(circle, 'finds the 3-way circle');
  assert.deepEqual(circle.edges.map(e => [e.from, e.to, e.tag]), [[me.id, mel.id, 'product samples'], [mel.id, vic.id, 'mentoring'], [vic.id, me.id, 'video']]);

  // organize it as a circle project
  const { id } = ok(await me.call('POST', '/collabs', {
    title: 'Trade circle', type: 'Skill for skill', shape: 'circle', deliv: '', deadline: later,
    me: { gives: 'product samples', givesTo: mel.id, gets: 'video' },
    members: [{ user: mel.id, gives: 'mentoring', givesTo: vic.id, gets: 'product samples' }, { user: vic.id, gives: 'video', givesTo: me.id, gets: 'mentoring' }]
  }));
  const c = await vic.collab(id);
  assert.equal(c.shape, 'circle');
  assert.equal(c.members.find(m => m.id === vic.id).givesTo, me.id);
  assert.equal((await me.call('POST', '/collabs', { title: 'x', type: 'Skill for skill', shape: 'circle', deliv: '', deadline: later, members: [{ user: vic.id, gives: 'x', gets: 'y', givesTo: 'nobody' }] })).status, 400, 'givesTo must be in the team');
});

test('squad suggestions name people for each need nobody in the team covers yet', async () => {
  const me = await member(base, { name: 'Sky Squad', offers: ['product samples'], needs: ['photography', 'events'] });
  const ph = await member(base, { name: 'Pia Photo', roles: ['creator'], offers: ['photography'], needs: ['product samples'], unlock: false });
  const s = ok(await me.call('GET', '/suggest'));
  const photo = s.squad.find(x => x.need === 'photography');
  assert.ok(photo.people.includes(ph.id));
  assert.ok(s.squad.find(x => x.need === 'events'), 'every open need gets a row');
  assert.ok(s.squad.every(x => !x.people.includes(me.id)));
});

test('demo visitors never change a real or sample person’s public record', async () => {
  const before = ok(await client(base).call('GET', '/public/mira')).profile;
  const d = client(base);
  await d.call('POST', '/auth/demo');
  await d.call('POST', '/auth/demo');
  const after = ok(await client(base).call('GET', '/public/mira')).profile;
  assert.equal(after.proof.verified, before.proof.verified);
  assert.equal(after.proof.verified, 0, 'the demo’s finished project with Mira is not public proof');
  assert.equal(after.ratingCount, 0, 'ratings from demo accounts do not count');
});
