'use strict';
// Paper copying: what 10,000 dollars that follow one account would have made. No orders anywhere: numbers in memory, nothing else.
// Rules: the same share of its own money as the leader has of his, at most `lever` times it; what the leader held before the start is not
// followed until he has been out of that coin once; every trade pays the fee and comes `slip` worse than his price (that is the delay
// and the spread: replay.cjs measures it); funding is paid every hour like the exchange does.
module.exports = function createPaper({ start = 10000, fee = .00045, slip = .0005, lever = 3, least = 10 } = {}, kept = null) { // kept: what dump() gave
  let cash = kept ? kept.cash : start; const pos = new Map(kept?.pos), before = new Set(kept?.before), mark = new Map(kept?.mark), stat = { trades: 0, fees: 0, slipped: 0, funding: 0, skipped: 0, volume: 0, ...kept?.stat };
  const z = c => pos.get(c)?.z || 0, worth = () => { let v = cash; for (const [c, p] of pos) v += p.z * ((mark.get(c) ?? p.px) - p.px); return v; }, used = () => { let v = 0; for (const [c, p] of pos) v += Math.abs(p.z) * (mark.get(c) ?? p.px); return v; };
  function trade(c, d, px) { // d coins, signed, at a price already made worse
    const p = pos.get(c) || { z: 0, px }, n = p.z + d; cash -= Math.abs(d) * px * fee; stat.fees += Math.abs(d) * px * fee; stat.volume += Math.abs(d) * px; stat.trades++;
    if (p.z && p.z * d < 0) { const q = Math.min(Math.abs(d), Math.abs(p.z)) * Math.sign(p.z); cash += q * (px - p.px); if (p.z * n < 0) p.px = px; } else p.px = (p.px * Math.abs(p.z) + px * Math.abs(d)) / Math.abs(n);
    p.z = Math.abs(n) * px < 1e-6 ? 0 : n; if (p.z) pos.set(c, p); else pos.delete(c);
  }
  return {
    // The leader held these when the copying began.
    held(list) { for (const c of list) before.add(c); },
    // One step of his: his position before and after in coins, his price, and what he was worth then. px2: the price we really got, if known.
    follow(c, was, after, px, his, px2) {
      if (!mark.has(c)) mark.set(c, px); if (before.has(c)) { if (was === 0) before.delete(c); else if (after === 0) { before.delete(c); return; } else if (was * after > 0) { stat.skipped++; return; } else { before.delete(c); was = 0; } }
      mark.set(c, px); const mine = worth(); if (!(his > 0) || mine <= 0) return; let want = after * mine / his; const others = used() - Math.abs(z(c)) * px, room = Math.max(0, mine * lever - others); if (Math.abs(want) * px > room) want = Math.sign(want) * room / px;
      if (after !== 0 && Math.sign(z(c)) === Math.sign(after) && Math.abs(after) < Math.abs(was)) want = z(c) * after / was; // he takes some off: the same share of ours, whatever the sums say
      if (after !== 0 && Math.abs(after) > Math.abs(was) && Math.sign(z(c)) === Math.sign(want) && Math.abs(want) < Math.abs(z(c))) return; // he adds, we are full
      const d = want - z(c); if (Math.abs(d) * px < least && after !== 0) { stat.skipped++; return; } if (!d) return; const got = px2 ?? px * (1 + Math.sign(d) * slip); stat.slipped += Math.abs(d) * Math.abs(got - px); trade(c, d, got);
    },
    // p: what was held on that hour, if it is not what is held now.
    fund(c, rate, p = z(c)) { const px = mark.get(c) ?? pos.get(c)?.px; if (!p || !(px > 0)) return; const v = -p * px * rate; cash += v; stat.funding += v; },
    // He is out of a coin and we did not see it happen: out as well, at this price.
    out(c, px) { const p = pos.get(c); if (p) { mark.set(c, px); trade(c, -p.z, px * (1 - Math.sign(p.z) * slip)); } before.delete(c); },
    knows: c => mark.has(c) || before.has(c), dump: () => ({ cash, pos: [...pos], before: [...before], mark: [...mark], stat }), start,
    price(c, px) { if (px > 0) mark.set(c, px); }, worth, broke: () => worth() <= start * .02, positions: () => [...pos].map(([c, p]) => [c, p.z, p.px]), coins: () => [...pos.keys()], status: () => ({ ...stat, worth: worth(), cash }),
  };
};
