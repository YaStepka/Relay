'use strict';
// Who could fill a team, and trade circles: loops of people where each can help the next.

/** The first thing `a` offers that `b` needs, or null. */
const edge = (a, b) => a.offers.find(t => b.needs.includes(t)) || null;
const fit = (a, b) => (edge(a, b) ? 1 : 0) + (edge(b, a) ? 1 : 0);

/**
 * @param me     { id, offers, needs }
 * @param people [{ id, offers, needs, rating }] the people `me` can see
 * @param teamOffers tags the team already covers (for a team in progress)
 */
function suggest(me, people, teamOffers = []) {
  const others = people.filter(p => p.id !== me.id).slice(0, 120);

  // squad: for each need nobody covers yet, people who offer it: two-way fits first, then real members before samples
  const squad = me.needs.filter(n => !teamOffers.includes(n)).map(need => ({
    need,
    people: others.filter(p => p.offers.includes(need))
      .sort((a, b) => fit(me, b) - fit(me, a) || (a.sample ? 1 : 0) - (b.sample ? 1 : 0) || (b.rating ?? 4) - (a.rating ?? 4))
      .slice(0, 5).map(p => p.id)
  }));

  // circles of 3 and 4: me → A → B (→ C) → me
  const circles = [];
  const from = others.map(a => [a, edge(me, a)]).filter(([, t]) => t);
  const to = new Map(others.map(p => [p.id, edge(p, me)]));
  for (const [a, t1] of from) {
    for (const b of others) {
      if (b.id === a.id) continue;
      const t2 = edge(a, b); if (!t2) continue;
      const t3 = to.get(b.id);
      if (t3) circles.push({ people: [a.id, b.id], edges: [{ from: me.id, to: a.id, tag: t1 }, { from: a.id, to: b.id, tag: t2 }, { from: b.id, to: me.id, tag: t3 }] });
      if (circles.length > 200) break;
      for (const c of others) {
        if (c.id === a.id || c.id === b.id) continue;
        const t3b = edge(b, c), t4 = to.get(c.id);
        if (t3b && t4) circles.push({ people: [a.id, b.id, c.id], edges: [{ from: me.id, to: a.id, tag: t1 }, { from: a.id, to: b.id, tag: t2 }, { from: b.id, to: c.id, tag: t3b }, { from: c.id, to: me.id, tag: t4 }] });
        if (circles.length > 400) break;
      }
    }
  }
  // Prefer short loops, and loops where the people do not already have a direct two-way swap with me.
  const direct = new Set(others.filter(p => edge(me, p) && edge(p, me)).map(p => p.id));
  const score = c => c.people.length * 10 + c.people.filter(id => direct.has(id)).length * 3;
  const seen = new Set();
  const unique = circles.filter(c => { const k = [...c.people].sort().join(); if (seen.has(k)) return false; seen.add(k); return true; });
  unique.sort((x, y) => score(x) - score(y));
  return { squad, circles: unique.slice(0, 6) };
}

module.exports = { suggest };
