'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp, client, member, sleep, later, ok } = require('./helpers');

let env, base;
before(async () => { env = await startApp(); base = env.base; });
after(() => env.stop());

const squadBody = (members, extra = {}) => ({
  title: 'Spring launch', type: 'Product for content', shape: 'squad', deliv: 'Photos, Videos', deadline: later,
  me: { gives: 'Cases for everyone', gets: 'Launch content' }, members, ...extra
});

test('a squad forms, agrees and goes live once every member has joined and confirmed', async () => {
  const org = await member(base, { name: 'Olga Org' });
  const a = await member(base, { name: 'Ana Photo', roles: ['creator'], unlock: false });
  const b = await member(base, { name: 'Bob Video', roles: ['creator'], unlock: false });
  const r = ok(await org.call('POST', '/collabs', squadBody([
    { user: a.id, role: 'creator', gives: '12 photos', gets: '2 cases' },
    { user: b.id, role: 'creator', gives: '3 reels', gets: '2 cases + credit' }
  ])));
  const id = r.id;
  let mine = r.state.collabs.find(c => c.id === id);
  assert.equal(mine.teamStatus, 'forming');
  assert.equal(mine.status, 'outgoing');
  assert.equal(mine.members.length, 3);
  assert.equal(mine.members.find(m => m.organizer).id, org.id);

  const ca = await a.collab(id);
  assert.equal(ca.status, 'incoming', 'an invited member sees an incoming proposal');
  assert.equal(ca.give, '12 photos'); assert.equal(ca.get, '2 cases');

  ok(await a.call('POST', `/collabs/${id}/accept`));
  assert.equal((await a.collab(id)).status, 'outgoing', 'joined, waiting for the others');
  assert.equal((await org.collab(id)).teamStatus, 'forming', 'still waiting for Bob');
  ok(await b.call('POST', `/collabs/${id}/accept`));
  assert.equal((await org.collab(id)).teamStatus, 'agreement');

  ok(await org.call('POST', `/collabs/${id}/confirm`));
  ok(await a.call('POST', `/collabs/${id}/confirm`));
  let cb = await b.collab(id);
  assert.deepEqual(cb.agree, { me: false, done: 2, total: 3 });
  const last = ok(await b.call('POST', `/collabs/${id}/confirm`));
  assert.equal(last.activated, true);
  assert.equal((await org.collab(id)).teamStatus, 'active');
});

test('a 1-1 deal is a two-person team and still works', async () => {
  const org = await member(base);
  const p = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', { title: 'Swap', type: 'Skill for skill', deliv: 'A, B', deadline: later, members: [{ user: p.id, gives: 'Photos', gets: 'Cases', cash: 300 }] }));
  const c = await p.collab(id);
  assert.equal(c.shape, 'pair');
  assert.equal(c.partner, org.id);
  assert.equal(c.cashDir, 'get');
  ok(await p.call('POST', `/collabs/${id}/accept`));
  ok(await p.call('POST', `/collabs/${id}/confirm`));
  ok(await org.call('POST', `/collabs/${id}/confirm`));
  assert.equal((await org.collab(id)).teamStatus, 'active');
});

test('a declined invite leaves the rest of the team; when everyone declines the project is declined', async () => {
  const org = await member(base);
  const a = await member(base, { unlock: false }), b = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }, { user: b.id, gives: 'x', gets: 'y' }])));
  ok(await a.call('POST', `/collabs/${id}/decline`));
  assert.equal((await a.collab(id)).status, 'declined');
  ok(await b.call('POST', `/collabs/${id}/accept`));
  const c = await org.collab(id);
  assert.equal(c.teamStatus, 'agreement', 'continues with the people who joined');
  assert.equal(c.members.find(m => m.id === a.id).state, 'declined');

  const { id: id2 } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }])));
  ok(await a.call('POST', `/collabs/${id2}/decline`));
  assert.equal((await org.collab(id2)).teamStatus, 'declined');
});

test('an invitee can counter; the organizer accepts or sends new terms back', async () => {
  const org = await member(base);
  const a = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: '5 photos', gets: '1 case' }])));
  ok(await a.call('POST', `/collabs/${id}/counter`, { gives: '5 photos', gets: '2 cases', deadline: '2099-03-01', note: 'Two please' }));
  assert.equal((await a.collab(id)).status, 'outgoing');
  let c = await org.collab(id);
  assert.equal(c.status, 'incoming', 'the organizer has a counteroffer to answer');
  assert.equal(c.members.find(m => m.id === a.id).state, 'countered');
  assert.equal(c.members.find(m => m.id === a.id).gets, '2 cases');

  // organizer sends different terms back
  ok(await org.call('POST', `/collabs/${id}/counter`, { member: a.id, gives: '5 photos', gets: '1 case + credit' }));
  assert.equal((await a.collab(id)).status, 'incoming');
  ok(await a.call('POST', `/collabs/${id}/counter`, { gives: '5 photos', gets: '2 cases', deadline: '2099-03-01' }));
  ok(await org.call('POST', `/collabs/${id}/accept`, { member: a.id }));
  c = await org.collab(id);
  assert.equal(c.teamStatus, 'agreement');
  assert.equal(c.deadline, '2099-03-01');
  assert.equal((await org.call('POST', `/collabs/${id}/accept`, { member: a.id })).status, 409, 'nothing left to accept');
});

test('open spots block the agreement until filled or closed, and others can apply to them', async () => {
  const org = await member(base, { name: 'Spot Org' });
  const a = await member(base, { unlock: false });
  const applicant = await member(base, { name: 'Appl Icant', roles: ['community'], offers: ['audience access'], unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }], { spots: [{ need: 'audience access', role: 'community', gives: 'Share with members', gets: 'Member discount' }] })));
  ok(await a.call('POST', `/collabs/${id}/accept`));
  let c = await org.collab(id);
  assert.equal(c.teamStatus, 'forming', 'an open spot is still waiting');
  const spot = c.spots[0];
  assert.equal(spot.need, 'audience access');

  const opp = (await applicant.state()).opps.find(o => o.spot === spot.id);
  assert.ok(opp, 'open spots appear in other members’ opportunities');
  assert.equal(opp.kind, 'spot');
  ok(await applicant.call('POST', `/collabs/${id}/spots/${spot.id}/apply`, { note: 'We have 400 members' }));
  assert.equal((await applicant.collab(id)).status, 'outgoing');
  c = await org.collab(id);
  assert.equal(c.status, 'incoming', 'the organizer has an applicant to answer');
  ok(await org.call('POST', `/collabs/${id}/accept`, { member: applicant.id }));
  c = await org.collab(id);
  assert.equal(c.spots.length, 0, 'the spot is filled');
  assert.equal(c.members.find(m => m.id === applicant.id).gives, 'Share with members', 'takes the spot’s terms');
  assert.equal(c.teamStatus, 'agreement');

  // closing spots instead of filling them
  const { id: id2 } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }], { spots: [{ need: 'video', gives: 'x', gets: 'y' }] })));
  ok(await a.call('POST', `/collabs/${id2}/accept`));
  assert.equal((await a.call('POST', `/collabs/${id2}/lock`)).status, 403, 'only the organizer can close spots');
  ok(await org.call('POST', `/collabs/${id2}/lock`));
  assert.equal((await org.collab(id2)).teamStatus, 'agreement');
});

test('tasks have owners and can wait on each other; the next owner gets the baton', async () => {
  const org = await member(base);
  const a = await member(base, { name: 'Ann Shoot', unlock: false }), b = await member(base, { name: 'Ben Design', unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', { ...squadBody([{ user: a.id, gives: 'photos', gets: 'x' }, { user: b.id, gives: 'design', gets: 'x' }]), shape: 'relay', deliv: '' }));
  for (const c of [a, b]) ok(await c.call('POST', `/collabs/${id}/accept`));
  for (const c of [org, a, b]) ok(await c.call('POST', `/collabs/${id}/confirm`));
  let s = ok(await org.call('POST', `/collabs/${id}/tasks`, { text: 'Photo shoot', owner: a.id }));
  const shoot = s.state.collabs.find(c => c.id === id).tasks.find(t => t.t === 'Photo shoot');
  s = ok(await org.call('POST', `/collabs/${id}/tasks`, { text: 'Design assets', owner: b.id, waitsOn: shoot.id }));
  const design = s.state.collabs.find(c => c.id === id).tasks.find(t => t.t === 'Design assets');
  assert.equal(design.owner, b.id); assert.equal(design.waitsOn, shoot.id); assert.equal(design.blocked, true);
  assert.equal((await b.call('PATCH', `/collabs/${id}/tasks/${design.id}`, { done: true })).status, 409, 'cannot finish before the baton arrives');
  ok(await a.call('PATCH', `/collabs/${id}/tasks/${shoot.id}`, { done: true }));
  const bs = await b.state();
  assert.equal(bs.collabs.find(c => c.id === id).tasks.find(t => t.id === design.id).blocked, false);
  assert.match(bs.activity[0][0], /baton/i, 'the next owner is told it is their turn');
  assert.equal((await org.call('POST', `/collabs/${id}/tasks`, { text: 'x', owner: 'nobody' })).status, 400, 'owner must be a member');
});

test('each member marks their part done; the project is done when every part is', async () => {
  const org = await member(base);
  const a = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', { ...squadBody([{ user: a.id, gives: 'x', gets: 'y' }]), deliv: '' }));
  ok(await a.call('POST', `/collabs/${id}/accept`));
  ok(await a.call('POST', `/collabs/${id}/confirm`)); ok(await org.call('POST', `/collabs/${id}/confirm`));
  const s = ok(await org.call('POST', `/collabs/${id}/tasks`, { text: 'Deliver photos', owner: a.id }));
  const t = s.state.collabs.find(c => c.id === id).tasks[0];
  assert.equal((await a.call('POST', `/collabs/${id}/part-done`)).status, 409, 'own tasks must be done first');
  ok(await org.call('POST', `/collabs/${id}/part-done`));
  assert.equal((await org.collab(id)).teamStatus, 'active', 'one part is not enough');
  ok(await a.call('PATCH', `/collabs/${id}/tasks/${t.id}`, { done: true }));
  ok(await a.call('POST', `/collabs/${id}/part-done`));
  const c = await org.collab(id);
  assert.equal(c.teamStatus, 'done');
  assert.ok(c.members.every(m => m.partDone));
});

async function doneTeam(names = ['Rae Org', 'Sid One', 'Tia Two']) {
  const org = await member(base, { name: names[0] });
  const others = [];
  for (const nm of names.slice(1)) others.push(await member(base, { name: nm, roles: ['creator'], unlock: false }));
  const { id } = ok(await org.call('POST', '/collabs', { ...squadBody(others.map((o, i) => ({ user: o.id, role: 'creator', gives: `Part ${i + 1}`, gets: 'Cases' }))), deliv: '', deadline: later }));
  for (const o of others) ok(await o.call('POST', `/collabs/${id}/accept`));
  for (const c of [org, ...others]) ok(await c.call('POST', `/collabs/${id}/confirm`));
  return { org, others, id, finish: async () => { for (const c of [org, ...others]) ok(await c.call('POST', `/collabs/${id}/part-done`)); } };
}

test('members rate each other once the project is done; ratings feed public reputation', async () => {
  const { org, others: [a, b], id, finish } = await doneTeam();
  assert.equal((await org.call('POST', `/collabs/${id}/rate`, { member: a.id, stars: 5 })).status, 409, 'not before it is done');
  await finish();
  ok(await org.call('POST', `/collabs/${id}/rate`, { member: a.id, stars: 5, review: 'Great photos, on time.' }));
  ok(await b.call('POST', `/collabs/${id}/rate`, { member: a.id, stars: 4 }));
  assert.equal((await org.call('POST', `/collabs/${id}/rate`, { member: org.id, stars: 5 })).status, 400, 'no rating yourself');
  const outsider = await member(base);
  assert.equal((await outsider.call('POST', `/collabs/${id}/rate`, { member: a.id, stars: 1 })).status, 404);
  const pa = (await outsider.state()).people.find(p => p.id === a.id);
  assert.equal(pa.rating, 4.5);
  assert.equal(pa.proof.verified, 1);
  assert.equal(pa.proof.onTime, 1);
  const c = await org.collab(id);
  assert.equal(c.myRatings[a.id], 5);
});

test('a member who leaves an active project hands back their tasks and reopens their spot', async () => {
  const { org, others: [a, b], id } = await doneTeam(['Lee Org', 'Max Leave', 'Ned Stay']);
  const s = ok(await org.call('POST', `/collabs/${id}/tasks`, { text: 'Max task', owner: a.id }));
  const t = s.state.collabs.find(c => c.id === id).tasks.find(x => x.t === 'Max task');
  ok(await a.call('POST', `/collabs/${id}/leave`));
  let c = await org.collab(id);
  assert.equal(c.members.find(m => m.id === a.id).state, 'left');
  assert.equal(c.tasks.find(x => x.id === t.id).owner, org.id, 'tasks go back to the organizer');
  assert.equal(c.spots.length, 1, 'their spot opens again');
  assert.equal(c.spots[0].gives, 'Part 1');
  assert.equal((await a.collab(id)).status, 'left');
  assert.equal((await a.call('POST', `/collabs/${id}/messages`, { text: 'hi' })).status, 403, 'people who left cannot post');
  assert.equal((await org.call('POST', `/collabs/${id}/leave`)).status, 409, 'the organizer cannot leave');

  // fill the spot with someone new, who joins the running project directly
  const n = await member(base, { unlock: false });
  ok(await org.call('POST', `/collabs/${id}/invite`, { user: n.id, spot: c.spots[0].id }));
  assert.equal((await n.collab(id)).status, 'incoming');
  ok(await n.call('POST', `/collabs/${id}/accept`));
  c = await org.collab(id);
  assert.equal(c.teamStatus, 'active');
  assert.equal(c.members.find(m => m.id === n.id).state, 'joined');
  assert.equal(c.spots.length, 0);
});

test('the organizer can remove someone before work starts, but not an active member who is still around', async () => {
  const org = await member(base);
  const a = await member(base, { unlock: false }), b = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }, { user: b.id, gives: 'x', gets: 'y' }])));
  ok(await org.call('POST', `/collabs/${id}/remove`, { member: a.id }));
  assert.equal((await a.collab(id)).status, 'left');
  ok(await b.call('POST', `/collabs/${id}/accept`));
  ok(await b.call('POST', `/collabs/${id}/confirm`)); ok(await org.call('POST', `/collabs/${id}/confirm`));
  assert.equal((await org.collab(id)).teamStatus, 'active');
  const r = await org.call('POST', `/collabs/${id}/remove`, { member: b.id });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /days/);
});

test('team rules: size limit, beginners can join but not organize, only members see the project', async () => {
  const org = await member(base);
  const many = [];
  for (let i = 0; i < 5; i++) many.push(await member(base, { unlock: false }));
  const r = await org.call('POST', '/collabs', squadBody(many.map(m => ({ user: m.id, gives: 'x', gets: 'y' }))));
  assert.equal(r.status, 400, 'organizer + 5 is too many');
  const beginner = many[0];
  assert.equal((await beginner.call('POST', '/collabs', squadBody([{ user: org.id, gives: 'x', gets: 'y' }]))).status, 403);
  const dup = await org.call('POST', '/collabs', squadBody([{ user: many[1].id, gives: 'x', gets: 'y' }, { user: many[1].id, gives: 'x', gets: 'y' }]));
  assert.equal(dup.status, 400, 'no duplicate members');
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: many[1].id, gives: 'x', gets: 'y' }])));
  assert.equal((await many[2].call('POST', `/collabs/${id}/messages`, { text: 'hi' })).status, 404);
});

test('every member hears about changes live', async () => {
  const org = await member(base);
  const a = await member(base, { unlock: false }), b = await member(base, { unlock: false });
  const { id } = ok(await org.call('POST', '/collabs', squadBody([{ user: a.id, gives: 'x', gets: 'y' }, { user: b.id, gives: 'x', gets: 'y' }])));
  const ctrl = new AbortController();
  const res = await fetch(base + '/api/events', { headers: { cookie: b.cookie }, signal: ctrl.signal });
  const reader = res.body.getReader();
  const got = (async () => { let s = ''; while (!s.includes('event: sync')) { const { value } = await reader.read(); s += Buffer.from(value).toString(); } return true; })();
  ok(await a.call('POST', `/collabs/${id}/accept`));
  assert.equal(await Promise.race([got, sleep(2000).then(() => false)]), true);
  ctrl.abort();
});

test('sample profiles join, confirm and finish their part on their own', async () => {
  const d = client(base);
  ok(await d.call('POST', '/auth/demo'));
  const st = (await d.call('GET', '/state')).body.state;
  const team = st.collabs.find(c => c.shape !== 'pair' && c.teamStatus === 'active');
  assert.ok(team, 'the demo includes an active team project');
  assert.ok(team.members.length >= 3);
  assert.ok(st.portfolio.length >= 1, 'the demo includes portfolio items');

  // a new squad with two sample people
  const { correct } = require('./helpers');
  ok(await d.call('POST', '/tests/founder', { answers: correct('founder') }));
  const { id } = ok(await d.call('POST', '/collabs', squadBody([{ user: 'zoe', gives: 'reels', gets: 'cases' }, { user: 'sam', gives: 'copy', gets: 'cases' }])));
  ok(await d.call('POST', `/collabs/${id}/simulate-accept`));
  ok(await d.call('POST', `/collabs/${id}/confirm`));
  await sleep(150);
  let c = (await d.call('GET', '/state')).body.state.collabs.find(x => x.id === id);
  assert.equal(c.teamStatus, 'active');
  for (const t of c.tasks) ok(await d.call('PATCH', `/collabs/${id}/tasks/${t.id}`, { done: true }));
  ok(await d.call('POST', `/collabs/${id}/part-done`));
  await sleep(150);
  c = (await d.call('GET', '/state')).body.state.collabs.find(x => x.id === id);
  assert.equal(c.teamStatus, 'done');
});

module.exports = { doneTeam };
