'use strict';
// Sample profiles (kind = 'seed') and the template every demo account is cloned from.
const { newId } = require('./db');

const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());

const SEED_PEOPLE = [
  { id: 'emma', name: 'Emma Novak', role: 'creator', title: 'UGC & TikTok creator', loc: 'Prague', mode: 'online', ind: ['fashion', 'beauty', 'accessories'], offers: ['video', 'UGC content', 'social media'], needs: ['product samples', 'portfolio projects'], bio: 'Short, honest product videos with a hook in the first two seconds. 1.2k followers and a growing portfolio.', collabs: 4, rating: 4.8 },
  { id: 'leo', name: 'Leo Martins', role: 'creator', title: 'Product photographer, student', loc: 'Prague', mode: 'online', ind: ['accessories', 'food', 'art'], offers: ['photography', 'branding'], needs: ['portfolio projects', 'product samples'], bio: 'Photography student. Clean studio shots and lifestyle photos. Looking for real brands for my final portfolio.', collabs: 2, rating: 4.6 },
  { id: 'aisha', name: 'Aisha Rahman', role: 'marketer', title: 'Marketing student, social strategy', loc: 'Online', mode: 'online', ind: ['fashion', 'beauty', 'education'], offers: ['marketing strategy', 'social media', 'copywriting'], needs: ['portfolio projects', 'testimonials'], bio: 'Third-year marketing student. I write launch plans and captions, and set up simple tracking with discount codes.', collabs: 3, rating: 4.9 },
  { id: 'uni', name: 'Charles Uni Design Club', role: 'community', title: 'Student association, 640 members', loc: 'Prague', mode: 'online', ind: ['fashion', 'art', 'education'], offers: ['audience access', 'events', 'product testing'], needs: ['member discounts', 'events'], bio: 'Design students who love independent brands. We run a monthly maker market and share member-only perks.', collabs: 6, rating: 4.7 },
  { id: 'mira', name: 'Mira Okafor', role: 'creator', title: 'Graphic designer', loc: 'Online', mode: 'online', ind: ['tech', 'fashion', 'music'], offers: ['graphic design', 'branding', 'web design'], needs: ['portfolio projects', 'paid work', 'photography'], bio: 'Logos, packaging and social templates. Open to swaps with photographers and founders.', collabs: 5, rating: 4.5 },
  { id: 'tom', name: 'Tom Becker', role: 'founder', title: 'Founder, Brew Box coffee kits', loc: 'Brno', mode: 'online', ind: ['food'], offers: ['audience access', 'product samples', 'mentoring'], needs: ['video', 'photography', 'marketing strategy'], bio: 'Sold my first 140 kits through a newsletter of 2,000 coffee fans. Happy to cross-promote complementary products.', collabs: 7, rating: 4.8 },
  { id: 'fit', name: 'Move Together Club', role: 'community', title: 'Running community, 1,100 members', loc: 'Prague', mode: 'online', ind: ['fitness', 'food'], offers: ['audience access', 'events', 'product testing'], needs: ['member discounts', 'product samples'], bio: 'Weekly group runs in the park. Members like useful gear and healthy snacks; partners give a perk, not an ad.', collabs: 3, rating: 4.4 },
  { id: 'nina', name: 'Nina Duval', role: 'marketer', title: 'Freelance social media manager', loc: 'Online', mode: 'online', ind: ['beauty', 'fashion', 'fitness'], offers: ['social media', 'marketing strategy', 'mentoring'], needs: ['paid work', 'testimonials'], bio: 'Four years running brand accounts. Mix of paid and swap work; I will tell you honestly what fits.', collabs: 9, rating: 4.9 },
  { id: 'kai', name: 'Kai Lindqvist', role: 'founder', title: 'Founder, Loop knitwear', loc: 'Prague', mode: 'online', ind: ['fashion', 'accessories'], offers: ['product samples', 'audience access', 'events'], needs: ['photography', 'UGC content'], bio: 'Handmade knitwear. Planning a shared pop-up stall for small accessory brands this spring.', collabs: 2, rating: 4.6 },
  { id: 'zoe', name: 'Zoe Park', role: 'creator', title: 'Video editor, reels', loc: 'Online', mode: 'online', ind: ['music', 'fitness', 'tech'], offers: ['video', 'social media'], needs: ['portfolio projects', 'mentoring'], bio: 'I cut raw clips into reels that keep people watching. Send me footage and a brief.', collabs: 1, rating: 4.3 },
  { id: 'sam', name: 'Sam Ito', role: 'marketer', title: 'Branding student', loc: 'Prague', mode: 'online', ind: ['art', 'fashion', 'food'], offers: ['branding', 'copywriting'], needs: ['portfolio projects', 'product samples'], bio: 'I name things and write the words on the box. Looking for two real brands this semester.', collabs: 0, rating: 4.2 },
  { id: 'bea', name: 'Bea Horvat', role: 'community', title: 'Niche page: eco finds, 8k followers', loc: 'Online', mode: 'online', ind: ['fashion', 'accessories', 'beauty'], offers: ['audience access', 'product testing'], needs: ['product samples', 'member discounts'], bio: 'I feature sustainable small brands I have actually tried. No paid posts, only honest picks.', collabs: 4, rating: 4.7 }
];

const SEED_OFFERS = [
  { id: 'o1', by: 'tom', title: 'Film a cosy morning coffee reel', need: 'One creator for 2 short videos', offer: 'Two Brew Box kits + portfolio rights', type: 'Product for content', days: 21 },
  { id: 'o2', by: 'kai', title: 'Shared spring pop-up stall', need: '2 accessory brands to share a stall and costs', offer: 'Shared audience, split stand', type: 'Shared promotional campaign', days: 40 },
  { id: 'o3', by: 'uni', title: 'Member perk for the maker market', need: 'Brands with a student discount', offer: 'Newsletter spot + market table', type: 'Marketing support for audience access', days: 14 },
  { id: 'o4', by: 'mira', title: 'Logo refresh for product photos', need: 'A photographer for my portfolio site', offer: 'Brand kit or logo refresh', type: 'Photography for design', days: 30 }
];

function seedPeople(db) {
  const now = Date.now();
  const ins = db.q(`INSERT INTO users(id,kind,profile,onboarded,beginner,base_collabs,base_rating,created_at)
    VALUES(?,?,?,1,0,?,?,?) ON CONFLICT(id) DO UPDATE SET profile=excluded.profile, base_collabs=excluded.base_collabs, base_rating=excluded.base_rating`);
  const insOffer = db.q(`INSERT INTO offers(id,user_id,title,need,offer,deliv,type,people,deadline,status,created_at)
    VALUES(?,?,?,?,?,'',?,1,?,'open',?) ON CONFLICT(id) DO UPDATE SET deadline=excluded.deadline`);
  db.tx(() => {
    for (const p of SEED_PEOPLE) {
      const profile = { name: p.name, roles: [p.role], title: p.title, loc: p.loc, mode: p.mode, ind: p.ind, offers: p.offers, needs: p.needs, intro: p.bio };
      ins.run(p.id, 'seed', JSON.stringify(profile), p.collabs, p.rating, now);
    }
    // keep the sample opportunities in the future so they never look expired
    for (const o of SEED_OFFERS) insOffer.run(o.id, o.by, o.title, o.need, o.offer, o.type, addDays(o.days), now);
  });
}

const DEMO_PROFILE = { name: 'Alex Rivera', roles: ['founder'], intro: 'Student founder making handmade phone cases from recycled fabric.', loc: 'Prague', mode: 'online', ind: ['accessories', 'fashion'], skills: 'Product design, crafting', offers: ['product samples', 'portfolio projects', 'member discounts', 'testimonials'], needs: ['video', 'photography', 'audience access', 'graphic design'], biz: 'CASE STUDIO', product: 'Handmade phone cases from recycled fabric, 390 CZK each.', icp: 'Students aged 18–25 who want a unique, eco-friendly phone case.', base: 12, budget: '0', goal: 'First 100 paying customers by summer', link: 'instagram.com/casestudio' };

// me = the demo user. `from` says who opened the collab. Messages: m=1 is mine.
const DEMO_COLLABS = [
  { partner: 'emma', from: 'me', title: 'Three launch videos', type: 'Product for content', give: '2 phone cases + portfolio rights', get: '3 short videos (15–30 s)', deliv: '3 vertical videos, raw files, 1 caption each', days: 9, status: 'active', agree: [1, 1],
    tasks: [['Receive product sample', 1], ['Film three videos', 1], ['Submit first video for review', 1], ['Approve final content', 0], ['Publish agreed content', 0]],
    msgs: [[0, 'The first video is in the files. Let me know what you think!', 95], [1, 'Love the hook. Can we show the recycled label a bit longer?', 67], [0, 'Sure, I will re-cut it tonight.', 65]], files: [['first-cut-v1.mp4', 'emma']] },
  { partner: 'uni', from: 'me', title: 'Member perk at the maker market', type: 'Marketing support for audience access', give: '10% member code DESIGN10 + raffle prize', get: 'Newsletter mention + market table', deliv: 'Code live for 30 days, 1 newsletter feature, table at the market', days: 5, status: 'active', agree: [1, 1],
    tasks: [['Send logo and photo for newsletter', 1], ['Newsletter goes out', 1], ['Bring stock to the market', 0]], msgs: [[0, 'Newsletter sent to 640 members this morning.', 120]], files: [] },
  { partner: 'leo', from: 'them', title: 'Studio photos for the shop', type: 'Product for content', give: 'Product samples + credit on website', get: '12 edited product photos', deliv: '12 photos, white background and lifestyle', days: 16, status: 'proposed', agree: [0, 0],
    tasks: [['Hand over samples', 0], ['Photo shoot', 0], ['Deliver edited photos', 0]], msgs: [[0, 'Hi! I need real products for my final portfolio. Would this work for you?', 1440]], files: [] },
  { partner: 'aisha', from: 'me', title: 'Launch plan for spring', type: 'Portfolio experience for services', give: 'Case study + written testimonial', get: 'One-page launch plan and 10 captions', deliv: 'Plan, caption doc, tracking sheet', days: 20, status: 'proposed', agree: [0, 0],
    tasks: [['Kick-off call', 0], ['Draft plan', 0], ['Final plan + captions', 0]], msgs: [], files: [] },
  { partner: 'mira', from: 'me', title: 'Logo cleanup', type: 'Service for service', give: 'Phone case + testimonial', get: 'Vector logo and colour palette', deliv: 'SVG logo, 3 colours', days: -20, status: 'done', rating: 5, review: 'Clear brief and paid in product on day one.', agree: [1, 1],
    tasks: [['Brief', 1], ['Logo delivered', 1]], msgs: [[0, 'Final files are uploaded. Thanks!', 60 * 24 * 40]], files: [['logo.svg', 'mira']] }
];
// [name, source, amount, days ago, project partner (credits the project)]
const DEMO_CUSTOMERS = [['Petra K.', 'Three launch videos', 390, -12, 'emma'], ['Jonas M.', 'Three launch videos', 390, -10, 'emma'], ['Sara L.', 'Member perk at the maker market', 350, -7, 'uni'], ['Ondřej V.', 'Member perk at the maker market', 350, -6, 'uni'], ['Lena P.', 'Member perk at the maker market', 350, -3, 'uni'], ['Max T.', 'Instagram', 390, -1], ['Eva D.', 'Logo cleanup', 390, -15, 'mira']];
const DEMO_ACTIVITY = [['New customer: Max T. via Instagram', 1440], ['Leo Martins sent you a proposal', 1440], ['Emma Novak finished “Submit first video”', 1440], ['Charles Uni Design Club sent the newsletter', 120]];

/* A team project in the demo: me is the demo user. Members: [id, role, gives, gets, state, agreed, partDone]. */
const DEMO_TEAM = {
  title: 'Spring drop: one shoot, three channels', type: 'Product for content', shape: 'relay', days: 12, status: 'active',
  deliv: '', me: ['founder', 'Products, shop credit, final say on copy', 'Photos, a reel and a newsletter feature'],
  members: [
    ['leo', 'photographer', '12 product photos', 'Samples + portfolio credit'],
    ['emma', 'creator', 'One reel cut from the shoot', 'Two phone cases + credit'],
    ['uni', 'community', 'Newsletter feature to 640 members', '10% member code']
  ],
  // [text, owner, done, waits on (index)]
  tasks: [['Send samples to Leo', 'me', 1], ['Studio shoot', 'leo', 1, 0], ['Cut the reel from the shoot', 'emma', 0, 1], ['Newsletter goes out with photos', 'uni', 0, 1], ['Approve the reel', 'me', 0, 2]],
  msgs: [['leo', 'Photos are up. Emma, the lifestyle ones are best for the reel.', 300], ['emma', 'On it, first cut by Friday.', 240]],
  files: [['spring-shoot-selects.zip', 'leo']]
};

/** Fill a user's data with the demo sample. Expects an existing user row; wipes their own data first. */
function fillDemo(db, uid) {
  const now = Date.now(), min = m => now - m * 60000;
  db.q('DELETE FROM collabs WHERE organizer_id=?').run(uid);
  db.q('DELETE FROM collabs WHERE id IN (SELECT collab_id FROM collab_members WHERE user_id=?)').run(uid);
  for (const t of ['connections', 'swipes', 'offers', 'customers', 'mission_progress', 'tests', 'reads', 'activity', 'portfolio_items']) db.q(`DELETE FROM ${t} WHERE user_id=?`).run(uid);
  db.q('UPDATE users SET profile=?, onboarded=1, beginner=1, pledge=0 WHERE id=?').run(JSON.stringify(DEMO_PROFILE), uid);
  const insC = db.q(`INSERT INTO collabs(id,organizer_id,title,type,shape,deliv,deadline,status,created_at,updated_at,done_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  const insM = db.q(`INSERT INTO collab_members(collab_id,user_id,pos,role,gives,gets,state,agreed,part_done,last_active) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const insT = db.q('INSERT INTO tasks(id,collab_id,pos,text,done,owner_id,waits_on) VALUES(?,?,?,?,?,?,?)');
  const insMsg = db.q('INSERT INTO messages(collab_id,sender_id,body,created_at) VALUES(?,?,?,?)');
  const insF = db.q('INSERT INTO files(id,collab_id,uploader_id,name,mime,size,stored,created_at) VALUES(?,?,?,?,?,0,0,?)');
  const ids = {};

  for (const c of DEMO_COLLABS) {
    const id = newId(), mine = c.from === 'me', org = mine ? uid : c.partner, other = mine ? c.partner : uid;
    ids[c.partner] = id;
    // give = what the demo user gives; get = what the partner gives
    const orgGives = mine ? c.give : c.get, otherGives = mine ? c.get : c.give;
    const status = c.status === 'proposed' ? 'forming' : c.status;
    const joined = c.status !== 'proposed';
    const doneAt = c.status === 'done' ? now + (c.days - 2) * 864e5 : null;
    insC.run(id, org, c.title, c.type, 'pair', c.deliv, addDays(c.days), status, now, now, doneAt);
    insM.run(id, org, 0, null, orgGives, otherGives, 'joined', c.agree[0], c.status === 'done' ? 1 : 0, now);
    insM.run(id, other, 1, null, otherGives, orgGives, joined ? 'joined' : 'invited', c.agree[1], c.status === 'done' ? 1 : 0, now);
    c.tasks.forEach(([t, d], i) => insT.run(newId(), id, i, t, d, null, null));
    for (const [m, t, ago] of c.msgs) insMsg.run(id, m ? uid : c.partner, t, min(ago));
    for (const [name, by] of c.files) insF.run(newId(), id, by, name, 'application/octet-stream', now);
    if (c.rating) {
      db.q('INSERT INTO ratings(collab_id,rater_id,ratee_id,stars,review,created_at) VALUES(?,?,?,?,?,?)').run(id, uid, c.partner, c.rating, '', now);
      db.q('INSERT INTO ratings(collab_id,rater_id,ratee_id,stars,review,created_at) VALUES(?,?,?,?,?,?)').run(id, c.partner, uid, 5, c.review || '', now);
    }
  }

  const T = DEMO_TEAM, tid = newId(), who = x => x === 'me' ? uid : x;
  insC.run(tid, uid, T.title, T.type, T.shape, T.deliv, addDays(T.days), T.status, now, now + 1000, null);
  insM.run(tid, uid, 0, T.me[0], T.me[1], T.me[2], 'joined', 1, 0, now);
  T.members.forEach(([m, role, gives, gets], i) => insM.run(tid, m, i + 1, role, gives, gets, 'joined', 1, 0, now));
  const taskIds = T.tasks.map(() => newId());
  T.tasks.forEach(([t, o, d, w], i) => insT.run(taskIds[i], tid, i, t, d, who(o), w == null ? null : taskIds[w]));
  for (const [m, t, ago] of T.msgs) insMsg.run(tid, m, t, min(ago));
  for (const [name, by] of T.files) insF.run(newId(), tid, by, name, 'application/octet-stream', now);

  // the finished logo project is already proof
  db.q(`INSERT INTO portfolio_items(id,user_id,collab_id,title,summary,result,sample,created_at) VALUES(?,?,?,?,?,?,1,?)`)
    .run(newId(), uid, ids.mira, 'Logo cleanup with Mira', 'Swapped phone cases and a testimonial for a vector logo.', 'New logo on the shop and packaging', now);

  for (const id of ['emma', 'uni', 'leo', 'aisha', 'mira', 'bea']) db.q('INSERT OR IGNORE INTO connections(user_id,target_id,created_at) VALUES(?,?,?)').run(uid, id, now);
  for (const [name, src, amt, d, p] of DEMO_CUSTOMERS) db.q('INSERT INTO customers(id,user_id,name,src,amt,date,collab_id,created_at) VALUES(?,?,?,?,?,?,?,?)').run(newId(), uid, name, src, amt, addDays(d), p ? ids[p] : null, now);
  for (const [m, v] of [['m1', 5], ['m3', 2], ['m4', 1]]) db.q('INSERT INTO mission_progress(user_id,mission_id,value) VALUES(?,?,?)').run(uid, m, v);
  db.q(`INSERT INTO offers(id,user_id,title,need,offer,deliv,type,people,deadline,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,'open',?)`).run(newId(), uid,
    'Help us launch our phone case brand', 'One content creator, one photographer, one person with access to a student community',
    'Free products, portfolio rights, a discount code, potential long-term collaboration', 'Promotional content and an introduction to relevant potential customers', 'Product for content', 3, addDays(25), now);
  for (const [t, ago] of DEMO_ACTIVITY) db.q('INSERT INTO activity(user_id,text,created_at) VALUES(?,?,?)').run(uid, t, min(ago));
}

function createDemoUser(db) {
  return db.tx(() => {
    const uid = 'demo_' + newId(10);
    db.q(`INSERT INTO users(id,kind,profile,created_at) VALUES(?,'demo','{}',?)`).run(uid, Date.now());
    fillDemo(db, uid);
    return uid;
  });
}

module.exports = { seedPeople, createDemoUser, fillDemo, today, addDays };
