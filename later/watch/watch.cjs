'use strict';
// Watches up to 10 Hyperliquid accounts (the exchange allows 10 users per address in its live feed) and says what they do: opened,
// added, reduced, closed, turned round, liquidated. Read-only: it knows addresses, no keys, and places nothing.
// WRITTEN AND TESTED, NOT RUNNING: nothing in server/ loads this file. How to put it on the server: README.md in this folder.
//
// api: { connect(key, name, options) and drop(key) as in server/liq.cjs, log, file (state), event(e, text) called for every step,
//   fill(u, f) every fill as it comes (for ../paper/live.cjs, may be left out), now() for tests }
// A step: { u, coin, act, long, usd, px, before, after, pnl, liq, t, n } sizes in coins, signed: + long, - short.
const fs = require('fs');
const LIMIT = 10, QUIET = 20000, LONGEST = 5 * 60000, LATE = 60 * 60000, BUSY = 40; // more than 40 steps an hour: a machine, only counted
const near = (a, b) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(a) * 1e-9, Math.abs(b) * 1e-9);

// What a run of fills of one coin was, seen from before and after.
function step(u, coin, l) {
  const f = l[0], z = x => (x.side === 'B' ? 1 : -1) * +x.sz, before = +f.startPosition, after0 = before + l.reduce((n, x) => n + z(x), 0), after = near(after0, 0) || Math.abs(after0) < 1e-9 * Math.max(1, Math.abs(before)) ? 0 : after0, size = l.reduce((n, x) => n + +x.sz, 0), usd = l.reduce((n, x) => n + x.sz * x.px, 0);
  const act = !before ? '开' : !after ? '平' : before * after < 0 ? '反手' : Math.abs(after) > Math.abs(before) ? '加' : '减';
  return { u, coin, act, long: (after || before) > 0, usd, px: usd / size, before, after, pnl: l.reduce((n, x) => n + (+x.closedPnl || 0) - (+x.fee || 0), 0), liq: l.some(x => x.liquidation && x.liquidation.liquidatedUser?.toLowerCase() === u), t: l.at(-1).time, n: l.length };
}
const wan = v => { v = Math.abs(v); return v >= 1e8 ? (v / 1e8).toFixed(2) + '亿' : v >= 1e4 ? (v / 1e4).toFixed(v < 1e5 ? 1 : 0) + '万' : '$' + Math.round(v); }, price = p => p >= 1000 ? Math.round(p).toLocaleString('en-US') : +p.toPrecision(5);
function text(e, name) {
  const who = name || e.u.slice(0, 6) + '…' + e.u.slice(-4), side = e.long ? '多' : '空', c = e.coin.replace(/^xyz:/, ''), left = Math.abs(e.after) * e.px;
  if (e.liq) return `${who} ${c} ${side}单被强平 ${wan(e.usd)}，均价 ${price(e.px)}` + (e.after ? `，还剩 ${wan(left)}` : '');
  const what = { 开: '开' + side, 加: '加' + side, 减: '减' + side, 平: '平掉' + side + '单', 反手: '反手做' + side }[e.act];
  return `${who} ${what} ${c} ${wan(e.usd)}，均价 ${price(e.px)}` + (e.act === '加' || e.act === '减' ? `，现在 ${wan(left)}` : '') + (e.act === '平' || e.act === '减' || e.act === '反手' ? `，这次${e.pnl >= 0 ? '赚' : '亏'} ${wan(e.pnl)}` : '');
}

function createWatch(api) {
  const now = api.now || Date.now, S = { users: [], seen: {} }, runs = new Map(), rate = new Map(), ids = new Set(), stat = { steps: 0, quiet: 0, busy: 0, late: 0, issue: '' }; let link = 0;
  try { Object.assign(S, JSON.parse(fs.readFileSync(api.file, 'utf8'))); } catch { /* the first time */ }
  const save = () => { try { fs.writeFileSync(api.file + '.new', JSON.stringify(S)); fs.renameSync(api.file + '.new', api.file); } catch (e) { stat.issue = e.message; } };
  const of = u => S.users.find(x => x.u === u);
  // users: [{ u: address, name?, least?: dollars from which a step is told }]
  function set(l) {
    const good = []; for (const x of Array.isArray(l) ? l : []) { const u = String(x?.u || '').toLowerCase(); if (/^0x[0-9a-f]{40}$/.test(u) && !good.some(y => y.u === u) && good.length < LIMIT) good.push({ u, name: String(x.name || '').slice(0, 20), least: +x.least > 0 ? +x.least : 5e4 }); }
    S.users = good; for (const u of Object.keys(S.seen)) if (!of(u)) delete S.seen[u]; for (const x of good) S.seen[x.u] ||= now(); for (const k of runs.keys()) if (!of(k.split(' ')[0])) runs.delete(k); save(); link++; open(); return good;
  }
  function open() {
    const mine = link; if (!S.users.length) { api.drop?.('w:watch'); return; }
    api.connect('w:watch', 'Hyperliquid', { url: 'wss://api.hyperliquid.xyz/ws', pace: 60, stale: 90000, alive: () => true, ping: () => JSON.stringify({ method: 'ping' }), subs: () => S.users.map(x => JSON.stringify({ method: 'subscribe', subscription: { type: 'userFills', user: x.u, aggregateByTime: true } })), handle: q => { if (mine === link) take(q); } });
  }
  // The feed begins with the last 2,000 fills. Those of a break of up to an hour are told late, older ones are not told any more.
  function take(q) {
    if (q?.channel !== 'userFills' || !q.data) return; const u = String(q.data.user || '').toLowerCase(), x = of(u); if (!x) return; const from = S.seen[u] || now();
    for (const f of (q.data.fills || []).slice().sort((a, b) => a.time - b.time)) {
      const id = u + f.coin + f.tid + f.time + f.startPosition; if (f.coin[0] === '@' || f.coin.includes('/') || f.time <= from - 2000 || ids.has(id)) continue; ids.add(id); if (ids.size > 20000) ids.delete(ids.values().next().value);
      if (q.data.isSnapshot && now() - f.time > LATE) { stat.late++; continue; }
      const k = u + ' ' + f.coin; let r = runs.get(k); if (r && !near(r.after, +f.startPosition)) { tell(k); r = null; } // a piece is missing: what came before is a step of its own
      if (!r) runs.set(k, r = { l: [], at: now() }); r.l.push(f); r.last = now(); r.after = +f.startPosition + (f.side === 'B' ? 1 : -1) * f.sz; if (f.time > S.seen[u]) S.seen[u] = f.time; try { api.fill?.(u, f); } catch (err) { stat.issue = err.message; }
      if (r.last - r.at > LONGEST) tell(k);
    }
  }
  function tell(k) {
    const r = runs.get(k); if (!r) return; runs.delete(k); const i = k.indexOf(' '), u = k.slice(0, i), x = of(u); if (!x || !r.l.length) return; const e = step(u, k.slice(i + 1), r.l); stat.steps++;
    const l = (rate.get(u) || []).filter(t => now() - t < 3600000); l.push(now()); rate.set(u, l); e.busy = l.length > BUSY; e.small = e.usd < x.least && !e.liq; if (e.busy) stat.busy++; if (e.small) stat.quiet++;
    try { api.event(e, e.busy || e.small ? null : text(e, x.name)); } catch (err) { stat.issue = err.message; api.log('watch:', err.message); }
  }
  function tick() { for (const [k, r] of runs) if (now() - r.last >= QUIET) tell(k); }
  const timer = setInterval(tick, 1000), keep = setInterval(save, 60000); timer.unref?.(); keep.unref?.(); if (S.users.length) open();
  return { set, take, tick, users: () => S.users, status: () => ({ ...stat, users: S.users.length, open: runs.size }), close() { clearInterval(timer); clearInterval(keep); for (const k of [...runs.keys()]) tell(k); save(); } };
}
module.exports = createWatch; Object.assign(createWatch, { step, text, LIMIT });
