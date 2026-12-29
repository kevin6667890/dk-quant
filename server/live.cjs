'use strict';
// Paper copying from now on: one book of 10,000 dollars behind each watched account, fed by watch.cjs (fill), checked against the
// account itself every ten minutes. Numbers only.
// What he is worth: the whole account as the page shows it (portfolio), because many keep their money outside the margin account.
// api: { ask(body) -> answer of the exchange (4 points an account every ten minutes, 20 an hour, 40 an hour for the funding rates), file, log, now() }
const fs = require('fs'), Paper = require('./engine.cjs'), MIN = 60000, HOUR = 60 * MIN;
module.exports = function createLive(api) {
  const now = api.now || Date.now, S = new Map(), stat = { issue: '' }, born = now(); let busy = false;
  // The exchange settles on the full hour: what was held at that moment pays. x.hour: the last hour written down; x.owe: [hour, [[coin, coins held]]] still to be paid.
  // Written down before a step of his is followed and, without one, a minute after the hour; after a start only once the steps that were missed have had three minutes to come in.
  // Until 29 December 2026 all hours of an outage were charged on what was held after it.
  function hours(x, upto) { x.hour ??= upto; if (upto <= x.hour) return; const pos = x.book.positions().map(([c, z]) => [c, z]); if (pos.length) for (let h = Math.max(x.hour + 1, upto - 47); h <= upto; h++) (x.owe ||= []).push([h, pos]); x.hour = upto; }
  try { for (const [u, x] of JSON.parse(fs.readFileSync(api.file, 'utf8'))) S.set(u, { ...x, book: Paper(x.rules, x.book) }); } catch { /* the first time */ }
  const save = () => { try { fs.writeFileSync(api.file + '.new', JSON.stringify([...S].map(([u, x]) => [u, { ...x, book: x.book.dump() }]))); fs.renameSync(api.file + '.new', api.file); } catch (e) { stat.issue = e.message; } };
  const dexes = l => [...new Set(['', 'xyz', ...l.filter(c => c.includes(':')).map(c => c.split(':')[0])])]; // the exchange keeps its parts apart, each with its own positions
  async function look(u, x) { let worth = 0, pos = []; for (const dex of dexes(x?.book.coins() || [])) { const a = await api.ask({ type: 'clearinghouseState', user: u, ...(dex ? { dex } : {}) }); worth += +a.marginSummary?.accountValue || 0; pos.push(...(a.assetPositions || []).map(p => p.position).filter(p => +p.szi)); }
    let all = x?.all || 0, at = x?.allAt || 0; if (now() - at >= HOUR) { const p = await api.ask({ type: 'portfolio', user: u }), d = Array.isArray(p) && p.find(q => q[0] === 'day')?.[1]?.accountValueHistory; all = +d?.at?.(-1)?.[1] || 0; at = now(); } return { worth: Math.max(worth, all), all, at, pos }; }
  const touched = new Map(); // when a coin of an account was traded last: an answer asked for before that is too old to say he is out
  // From this moment. What he holds now is not followed until he has been out of it once.
  async function start(u, rules = {}) { if (S.has(u)) return S.get(u); const q = await look(u), x = { at: now(), rules, his: q.worth, all: q.all, allAt: q.at, seen: now(), hour: Math.floor(now() / HOUR), days: [], book: Paper(rules) }; x.book.held(q.pos.map(p => p.coin)); S.set(u, x); save(); return x; }
  function stop(u) { if (S.delete(u)) save(); }
  function fill(u, f) { const x = S.get(u); if (!x || f.time < x.at || x.book.broke()) return; const was = +f.startPosition, after0 = was + (f.side === 'B' ? 1 : -1) * f.sz, after = Math.abs(after0) < 1e-9 * Math.max(1, Math.abs(was)) ? 0 : after0; hours(x, Math.floor(f.time / HOUR)); touched.set(u + f.coin, now()); if (was && !x.book.knows(f.coin)) x.book.held([f.coin]); /* he had it already and we never saw it begin */ x.book.follow(f.coin, was, after, +f.px, x.his); }
  // Every minute from outside. Ten minutes after the last look at an account: what it is worth, what it holds, and today's line.
  async function tick() {
    if (busy) return; busy = true;
    try {
      if (now() - born >= 3 * MIN) for (const x of S.values()) hours(x, Math.floor((now() - MIN) / HOUR));
      let n = 0; for (const [u, x] of S) if (now() - x.seen >= 10 * MIN && n++ < 2) { // two accounts a minute, or ten of them would ask at once
        x.seen = now(); const asked = now(), q = await look(u, x); x.his = q.worth; x.all = q.all; x.allAt = q.at; const px = new Map(q.pos.map(p => [p.coin, p.positionValue / Math.abs(p.szi)])); for (const c of x.book.coins()) if (px.has(c)) x.book.price(c, px.get(c)); else if (!(touched.get(u + c) > asked - 5000)) x.book.out(c, x.book.dump().mark.find(m => m[0] === c)?.[1] ?? 0);
        const day = new Date(now()).toISOString().slice(0, 10), w = Math.round(x.book.worth() * 100) / 100; if (x.days.at(-1)?.[0] === day) x.days.at(-1)[1] = w; else x.days.push([day, w]); if (x.days.length > 400) x.days.shift();
      }
      // Each hour once, at today's rate. First all answers, then the books: a failure in between leaves nothing half done. A coin without a rate waits, for a day at most.
      const due = [...S.values()].filter(x => x.owe?.length);
      if (due.length) {
        const rate = new Map(), coins = due.flatMap(x => x.owe.flatMap(([, l]) => l.map(([c]) => c))); for (const dex of dexes(coins)) { const [m, l] = await api.ask({ type: 'metaAndAssetCtxs', ...(dex ? { dex } : {}) }); m.universe.forEach((a, i) => rate.set(a.name, l[i])); }
        for (const x of due) { const rest = []; for (const [h, l] of x.owe) { const no = []; for (const [c, z] of l) { const a = rate.get(c); if (!a || !Number.isFinite(+a.funding) || !(+a.markPx > 0)) { no.push([c, z]); continue; } x.book.price(c, +a.markPx); x.book.fund(c, +a.funding, z); } if (no.length) { if (now() - h * HOUR < 24 * HOUR) rest.push([h, no]); else x.miss = (x.miss || 0) + no.length; } } x.owe = rest; }
      }
    } catch (e) { stat.issue = e.message; } busy = false; save();
  }
  const say = (u, x) => { const s = x.book.status(); return { u, since: x.at, worth: Math.round(s.worth * 100) / 100, gain: s.worth / x.book.start - 1, trades: s.trades, costs: Math.round(s.fees + s.slipped), funding: Math.round(s.funding), miss: x.miss || 0, positions: x.book.positions(), days: x.days, over: x.book.broke() }; };
  return { start, stop, fill, tick, save, of: u => S.has(u) ? say(u, S.get(u)) : null, all: () => [...S].map(([u, x]) => say(u, x)), status: () => ({ ...stat, books: S.size }) };
};
