'use strict';
// Trading on announcements: what a title says, and what a recording would have earned. Nothing here goes online or looks at a clock; all is
// worked out from what event-run.cjs has recorded. Paper only. As a program: node event-book.cjs <folder of one recording> -> the result as JSON.
// The rules are fixed before the first event. Any change of a number needs a new RV; results of different RV are never added up.
// 2 (2026-12-28, before the first event): one clock for all, funding on what was held at that moment, no price from before the stop, see EVENT.md.
// 3 (2026-12-29, before the first event): a trade we had received before we sold cannot stop us out; the minutes' highs are on our clock too.
const RV = 3, MIN = 60000, HOLD = 4 * 3600000, STOP = 1.2, WAIT = 150, TRY = 3000, FRESH = 1000, SOON = 300, BUDGET = 2000, LATE = 130000, OWN = .97, NOW = .98;
const FEE = { Binance: .0005, Bybit: .00055, OKX: .0005 }, DELAYS = [2, 3, 4, 5, 10, 30, 60, 120];
const { split } = require('./arb-venues.cjs');

// 'Binance Will Delist A, B and C on 2026-12-22' -> ['A', 'B', 'C']; anything else -> null
function delist(title) {
  const m = /^Binance Will Delist (.+?) on \d{4}-\d\d-\d\d$/.exec(String(title || '').replace(/\s+/g, ' ').trim()); if (!m) return null;
  const l = m[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/).filter(Boolean); return l.length && l.every(c => /^[A-Z0-9]{1,15}$/.test(c)) ? [...new Set(l)] : null;
}
const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 90);

// Index of the first element whose key is not below t; l is in order.
function from(l, t, k = 0) { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m][k] < t) a = m + 1; else b = m; } return a; }
// An order that gets there at T meets the book that comes next, if one comes at once; else the one before, if it is fresh and not older (by the
// exchange's time) than `after`, the trade that set it off; else the next one until end. -> [when it can be used, book]
function bookAt(books, T, end, after = 0) { const i = from(books, T), o = books[i - 1], n = books[i]; if (n && n[0] - T <= SOON && n[0] <= end && n[1] >= after) return [n[0], n]; if (o && T - o[0] <= FRESH && o[1] >= after) return [T, o]; for (let k = i; k < books.length && books[k][0] <= end; k++) if (books[k][1] >= after) return [books[k][0], books[k]]; return null; }
// Eats levels; what was eaten in the last minute is not there a second time. ok(price): still wanted?
function eat(levels, want, step, eaten, t, ok) {
  let q = 0, usd = 0; for (const [p, z] of levels) { if (q >= want - step / 2 || !ok(p)) break; const e = eaten.get(p), had = e && t - e[1] < MIN ? e[0] : 0, n = Math.min(Math.floor((z - had) / step + 1e-9) * step, want - q); if (n <= 0) continue; q += n; usd += n * p; eaten.set(p, [had + n, t]); }
  return [q, usd];
}

// All times by this server's clock (tidy() turns the exchange's into it; off: how far they may still be apart).
// One coin on one exchange, sold at `at`. x: books [[received, exchange's time, bids, asks]], trades [[exchange's time, price, seller took it, received or 0]],
// gaps [[from, to]] without trades, highs [[start of the minute, high]], funding [[time, rate]], step, min, usd (smallest order), ends, until.
function account(x, o) {
  const hold = o.hold || HOLD, r = { usd: 0, pnl: 0, worst: 0, why: '', flags: [] }, no = why => ({ ...r, why });
  const first = bookAt(x.books, o.at, o.at + TRY); if (!first) return no('没有盘口'); const go = first[0], ref = first[1][2][0]?.[0]; if (!(ref > 0)) return no('没有买盘');
  const target = Math.floor(o.share / ref / x.step + 1e-9) * x.step; if (target <= 0 || target < x.min - x.step / 2 || target * ref < x.usd) return no('不够最小下单量');
  const shut = x.ends > 0 ? x.ends - 5 * MIN : Infinity; if (go + WAIT >= shut) return no('合约快停了，不开');
  const eaten = new Map(); let fills = [], left = target;
  for (let T = go + WAIT; T <= go + TRY && T < shut && left > x.step / 2; T += 1000) { const b = bookAt(x.books, T, go + TRY); if (!b || b[0] >= shut) break; const bids = b[1][2], low = Math.max(ref * OWN, (bids[0]?.[0] || 0) * NOW), [q, usd] = eat(bids, left, x.step, eaten, b[0], p => p >= low); if (q > 0) { fills.push([b[0], q, usd]); left -= q; } if (b[0] > T) T = b[0]; }
  if (!fills.length) return { ...no('价格跑了，没卖到'), ref };
  const t0 = fills[0][0], end = Math.min(t0 + hold, shut), avg = t => { let q = 0, u = 0; for (const f of fills) if (f[0] <= t) { q += f[1]; u += f[2]; } return u / q; };
  let hit = null, top = 0; let struck = 0; for (let i = from(x.trades, t0 - (x.off || 0)); i < x.trades.length; i++) { const [t, p, , got] = x.trades[i]; if (t > end) break; if (t < t0 && got && got <= t0) continue; /* it was here before we sold */ const a = p / avg(Math.max(t, t0)); if (a > top) top = a; if (a >= STOP) { hit = [Math.max(t, got || 0, t0), p]; struck = t; if (t < t0) r.flags.push('止损的先后说不准'); break; } }
  // Where trades are missing, the minute's high tells whether the stop was reached; it counts if the trades that are known do not explain it.
  // The exchange's minutes on our clock begin `shift` earlier than ours.
  const minute = t => Math.floor((t + (x.shift || 0)) / MIN) * MIN - (x.shift || 0); let hole = null; for (const [a, b] of x.gaps) {
    if (b <= t0 || a >= (hit ? hit[0] : end)) continue; const m = x.highs.filter(h => h[0] + MIN > Math.max(a, t0) && h[0] < Math.min(b, end)), need = avg(b) * STOP; let whole = true; for (let t = minute(Math.max(a, t0)); t < Math.min(b, end); t += MIN) if (!m.some(h => h[0] === t)) whole = false;
    if (!whole) { r.flags.push('缺成交'); if (!hole || a < hole[0]) hole = [Math.max(a, t0), need]; continue; }
    for (const [t, high] of m) if (high >= need) { let known = 0; for (let i = from(x.trades, t - (x.off || 0)); i < x.trades.length && x.trades[i][0] < t + MIN + (x.off || 0); i++) known = Math.max(known, x.trades[i][1]); if (high > known * 1.0001) { r.flags.push('缺口里碰到止损'); if (!hole || a < hole[0]) hole = [Math.max(a, t0), high]; break; } }
  }
  const stopped = !!(hole || hit), start = hole ? hole[0] : hit ? hit[0] : end; if (stopped) fills = fills.filter(f => f[0] <= start); const q = fills.reduce((s, f) => s + f[1], 0), e = fills.reduce((s, f) => s + f[2], 0) / q;
  let out = 0, need = q, T = start + WAIT, done = start; const outs = []; if (hole) { out = q * hole[1]; need = 0; outs.push([start, q]); } else {
    const gone = new Map(); for (; need > x.step / 2 && T <= x.until; T += 1000) { const b = bookAt(x.books, T, x.until, stopped ? struck - (x.off || 0) : 0); if (!b) break; const [n, usd] = eat(b[1][3], need, x.step, gone, b[0], () => true); if (n > 0) { need -= n; out += usd; done = b[0]; outs.push([done, n]); } if (b[0] > T) T = b[0]; }
    if (need > x.step / 2) { r.flags.push('没有盘口可以平'); const last = x.trades.at(-1)?.[1] || 0; out += need * Math.max(e * STOP, last); done = x.until; }
  }
  const back = out / q, price = t => x.trades[from(x.trades, t) - 1]?.[1] || e, had = t => fills.reduce((s, f) => s + (f[0] < t ? f[1] : 0), 0) - outs.reduce((s, f) => s + (f[0] < t ? f[1] : 0), 0), fund = x.funding.filter(f => f[0] > t0 && f[0] <= done).reduce((s, f) => s + f[1] * had(f[0]) * price(f[0]), 0); if (x.nofund) r.flags.push('缺资金费');
  let high = back; if (stopped) for (let i = from(x.trades, start); i < x.trades.length && x.trades[i][0] <= start + 10000; i++) high = Math.max(high, x.trades[i][1]);
  const sum = b => q * (e - b) - (o.fee || 0) * q * (e + b) + fund;
  return { ...r, ref, usd: q * e, q, in: e, out: back, t0, t1: done, waited: t0 - o.at, slip: (e / ref - 1) * 100, against: Math.max(0, top - 1) * 100, fund, why: stopped ? '止损' : end < t0 + hold ? '合约要停了' : '时间到', pnl: sum(back), worst: sum(high), part: q < target - x.step / 2 };
}

// As the study does it (later/event/replay.py), from trades alone, for any delay: sold at the first trade that a seller took, within 3 s and 3%. In %, less 0.5.
function guess(trades, at, hold = HOLD) {
  const a = from(trades, at), ref = trades[a - 1]?.[1]; if (!ref) return null; let i = from(trades, at + WAIT); while (i < trades.length && trades[i][0] <= at + TRY && !(trades[i][2] && trades[i][1] >= ref * OWN)) i++; if (i >= trades.length || trades[i][0] > at + TRY) return null;
  const [t, e] = trades[i], z = from(trades, t + hold); let k = i + 1; while (k < z && k < trades.length && trades[k][1] < e * STOP) k++; let j = k < z ? from(trades, trades[k][0] + WAIT) : z; while (j < trades.length && trades[j][2]) j++; return j < trades.length ? 100 * (1 - trades[j][1] / e) - .5 : null;
}

// A whole announcement. ev: { id, title, seen, release, verified, until, hold, wait, venues: { Binance: [{ coin, step, min, usd, ends }] } }; load(venue, coin) -> what was recorded
async function work(ev, load) {
  const late = ev.seen - ev.release > LATE, wait = ev.wait || MIN, out = { id: ev.id, rv: RV, title: ev.title, seen: ev.seen, release: ev.release, src: ev.src, verified: !!ev.verified, late, paired: ev.seen <= ev.release + wait, accounts: {}, coins: [] };
  const books = { A: ['Binance', ev.seen], B: ['Binance', Math.max(ev.seen, ev.release + wait)], C: ['Bybit', ev.seen] }; for (const k in books) out.accounts[k] = { n: 0, filled: 0, usd: 0, pnl: 0, worst: 0, flags: 0 };
  for (const [v, l] of Object.entries(ev.venues)) for (const s of l) {
    const x = { gaps: [], highs: [], funding: [], ...s, until: ev.until, ...await load(v, s.coin) }, before = x.trades[from(x.trades, ev.release) - 1]?.[1], seen = x.trades[from(x.trades, ev.seen) - 1]?.[1], one = { venue: v, coin: s.coin, trades: x.trades.length, books: x.books.length, gaps: x.gaps.length, before, moved: before && seen ? (seen / before - 1) * 100 : null, delays: DELAYS.map(d => guess(x.trades, ev.release + d * 1000, ev.hold)) };
    for (const [k, [w, at]] of Object.entries(books)) if (w === v && !late) { const a = account(x, { at, share: BUDGET / l.length, fee: FEE[v], hold: ev.hold }), n = out.accounts[k]; one[k] = a; n.n++; if (a.usd) n.filled++; n.usd += a.usd; n.pnl += a.pnl; n.worst += a.worst; if (a.flags.length) n.flags++; }
    out.coins.push(one);
  } return out;
}

// All accounts from all results: every one that was entered counts; those that turned out not to be real are left out only in `sure`.
function totals(results) {
  const seen = new Map(); for (const r of results) if (r && r.rv === RV && r.id) seen.set(r.id, r); const l = [...seen.values()], out = {};
  for (const k of ['A', 'B', 'C']) { const m = l.filter(r => r.accounts?.[k]?.n), days = new Map(); for (const r of m) { const d = new Date(r.release).toISOString().slice(0, 10); days.set(d, (days.get(d) || 0) + r.accounts[k].pnl); } const p = [...days.values()], add = a => Math.round(a.reduce((s, y) => s + y, 0) * 100) / 100; out[k] = { events: m.length, days: p.length, won: p.filter(y => y > 0).length, pnl: add(p), worst: add(m.map(r => r.accounts[k].worst)), sure: add(m.filter(r => r.verified).map(r => r.accounts[k].pnl)), less3: add([...p].sort((a, b) => b - a).slice(3)), flags: m.filter(r => r.accounts[k].flags).length }; }
  out.late = l.filter(r => r.late).length; out.pairs = l.filter(r => r.paired && !r.late && r.accounts.A.n).map(r => [r.accounts.A.pnl, r.accounts.B.pnl].map(y => Math.round(y * 100) / 100)).slice(-24); return out;
}
// How late the free feed is: against the complete list of the exchange, what it left out counts as left out.
function lateness(l) {
  const part = m => { const a = m.map(x => x.tree).filter(t => t != null).sort((p, q) => p - q), at = q => a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * q))] / 100) / 10 : null, in_ = s => m.filter(x => x.tree != null && x.tree <= s * 1000).length; return { n: m.length, missed: m.length - a.length, median: at(.5), p90: at(.9), in2: in_(2), in3: in_(3), in5: in_(5), in10: in_(10) }; };
  return { all: part(l), delist: part(l.filter(x => x.cat === 161)) };
}

// ---- Reading a recording: <venue>-<coin>.<n>.gz, one line each; the end of a file may be missing after a crash ----
function parse(text, x) {
  for (const s of text) { let q; try { q = JSON.parse(s); } catch { continue; } if (q[0] === 'b') x.books.push([q[1], q[2], q[3], q[4]]); else if (q[0] === 't') { if (x.ids.has(q[5])) continue; x.ids.add(q[5]); x.trades.push([q[1], q[2], !!q[3], q[4], q[5]]); } else if (q[0] === 'g') x.gaps.push([q[1], q[2]]); else if (q[0] === 'k') x.highs = q[1]; else if (q[0] === 'f') { x.funding = q[1]; x.nofund = false; } else if (q[0] === 'o') x.clocks.push([q[1], q[2]]); else if (q[0] === 'x') x.nofund = true; } return x;
}
function tidy(x, venue) { // the exchange's order: by time, then by number where there is one; numbers that are missing are a gap
  // The exchange's clock against ours: the measurement with the shortest way there and back is the best; half of that way is what may be left over.
  const c = (x.clocks || []).sort((a, b) => a[1] - b[1])[0], late = c ? c[0] : 0; x.off = c ? Math.min(100, Math.max(5, Math.ceil(c[1] / 2))) : 0; x.shift = late; delete x.clocks; if (late) { for (const t of x.trades) t[0] -= late; for (const b of x.books) b[1] -= late; x.highs = x.highs.map(h => [h[0] - late, h[1]]); }
  delete x.ids; const num = venue !== 'Bybit'; x.trades.forEach((t, i) => t.push(i)); x.trades.sort((a, b) => a[0] - b[0] || (num ? a[4] - b[4] : a[5] - b[5])); x.books.sort((a, b) => a[0] - b[0]);
  if (venue === 'Binance') for (let i = 1; i < x.trades.length; i++) if (x.trades[i][4] > x.trades[i - 1][4] + 1) x.gaps.push([x.trades[i - 1][0], x.trades[i][0]]); for (const t of x.trades) t.length = 4; return x;
}
async function read(dir, venue, coin) {
  const fs = require('fs'), path = require('path'), zlib = require('zlib'), x = { books: [], trades: [], gaps: [], highs: [], funding: [], clocks: [], ids: new Set() }, own = venue + '-' + coin + '.';
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith(own) && f.endsWith('.gz')).sort((a, b) => a.slice(own.length).split('.')[0] - b.slice(own.length).split('.')[0])) {
    let rest = ''; const z = fs.createReadStream(path.join(dir, f)).pipe(zlib.createGunzip({ finishFlush: zlib.constants.Z_SYNC_FLUSH })); z.setEncoding('utf8');
    try { for await (const c of z) { const l = (rest + c).split('\n'); rest = l.pop(); parse(l, x); } } catch { /* cut off: what came before is good */ } parse([rest], x);
  } return tidy(x, venue);
}
module.exports = { RV, FEE, BUDGET, LATE, HOLD, DELAYS, split, delist, norm, account, guess, work, totals, lateness, parse, tidy, read };
if (require.main === module) { const dir = process.argv[2], ev = JSON.parse(require('fs').readFileSync(require('path').join(dir, 'event.json'), 'utf8')); work(ev, (v, c) => read(dir, v, c)).then(r => process.stdout.write(JSON.stringify(r)), e => { console.error(e.stack); process.exit(1); }); }
