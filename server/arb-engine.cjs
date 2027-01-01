'use strict';
// Arbitrage between exchanges, on paper: the rules, the simulated orders, the positions and the accounts. No network and no clock of its
// own: arb-run.cjs feeds it and calls step(). It places nothing and knows no keys. Plan, reasons and limits: ARB.md.
//
// A pair always reads: short at a (sold there), long at b (bought there). Gaps are 100 x ln(price at a / price at b), so about per cent.
// Spot markets are exchanges of their own (api.spot: { name: the exchange }), used only by the two rules that pair a coin with the contract of the same
// exchange: sold there means borrowed first, and the interest comes every hour as funding does.
// Money: every rule has a paper account of its own (CAPITAL); one leg of one position is at most LEG dollars.
const RV = 5; // the version of the rules, kept with every trade: change it with any threshold, and never mix two versions in one statement
const HOUR = 3600000, MIN = 60000, SIZES = [250, 500, 1000, 2000], LEG = 2000, CAPITAL = 10000, MAX_OPEN = 8, VOLUME = 1e6, SPOT_VOLUME = 3e5;
const LATENCY = 150; // ms from a decision to the fill, on both legs: 5-12 ms for the prices, the way back, the exchange's own work, and room
const STEADY = 500; // since version 5 (29 Dec 2026): ms that a chance has to stand, looked at again with every change of a book and every 100 ms, before anything is ordered. In version 4 most orders of 'gap' were filled on one side only: the price had just jumped and one book was older than the other
const PROTECT = .001, SMALL = 100; // how far beyond the last level seen an order may go; the smallest fill worth keeping, in dollars
const LEG_MOVE = .35, EDGE = MIN, CALM = 5 * MIN, THIN = .3; // a leg at 2x is near its end when its price has moved this far; ms around a settlement in which nobody can say whether one is still in (OKX takes up to a minute over it);
// after a settlement the next rate is counted afresh and jumps about for some minutes: nothing is begun on it; a book is thin while closing costs this much more than its middle price
const RULES = {
  gap: { name: '价差+费率', hint: '价差比平时多 0.7% 以上，费率也在自己这边', stop: 5, hours: 24 },
  shut: { name: '充提关闭', hint: '币搬不动时吃费率；一开放就反过来等价差合上', stop: 8, hours: 14 * 24 },
  clock: { name: '结算错位', hint: '两家结算时间不同，多收少付', stop: 3, hours: 12 },
  fund: { name: '只追费率（对照）', hint: '8 小时费率差超过 0.5% 就进，反过来就走；不管划不划算，只用来对照', stop: 0, hours: 0 },
  loan: { name: '借币卖现货', hint: 'OKX 一家做完：借币卖掉，同时做多合约，吃负费率，利息照扣。借不借得到只能猜：利息一天超过 0.15% 的算“多半借不到”', stop: 5, hours: 72, pair: 'loan' },
  spot: { name: '买现货', hint: '同一家买现货、做空合约，吃正费率', stop: 3, hours: 72, pair: 'spot' },
};
const WHY = { closed: '价差合上了', norm: '平时的价差变了', flip: '费率不划算了', stop: '亏到线了', time: '拿满时间', leg: '一条腿快爆了', reopen: '充提开了', shut: '充提关了', back: '从高点回落', done: '该收的收完了', gone: '合约要下架', single: '只成交一条腿' };

const median = l => { if (!l.length) return NaN; const s = [...l].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
const gapOf = (x, y) => 100 * Math.log(x / y);
// Eats into a list of levels: up to q coins, no worse than limit. -> { got, usd, last }
function take(levels, q, limit, sell) { let got = 0, usd = 0, last = 0; for (const [p, z] of levels) { if (limit && (sell ? p < limit : p > limit)) break; const n = Math.min(z, q - got); got += n; usd += n * p; last = p; if (q - got <= q * 1e-9) { got = q; break; } } return { got, usd, last }; }
// What both exchanges can trade: the smallest common step.
function lot(x, y) { const S = 1e8, g = (a, b) => b ? g(b, a % b) : a, a = Math.round(x * S), b = Math.round(y * S); if (!(a > 0) || !(b > 0) || a > 9e15 || b > 9e15) return Math.max(x, y); const l = a / g(a, b) * b; return l > 9e15 ? Infinity : l / S; }
const down = (q, l) => Math.floor(q / l + 1e-9) * l, round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

// api: { names, fee: { venue: rate }, spec(venue, coin) -> { step, min, usd, ends, rwa } or undefined, alive(venue) -> are its books arriving,
//        log, trade(t): a finished one, for the file, event(text, coin) }
module.exports = function createEngine(api) {
  const off = new Set(api.off || []); // rules that open nothing new; what they hold is closed by its own rule, and the accounts stay
  const Q = new Map(), B = new Map(), H = new Map(), C = new Map(), R = new Map(), normals = new Map(), cool = new Map(); // quotes, books, prices of the last 30 days, deposits and withdrawals, settled funding
  const fails = new Map(), shares = { n: 0, net: 0 }; let coinsAt = 0, loose = []; // how often in a row only one leg came; coins that came on one side only and are on their way back
  let positions = [], pending = [], settling = [], done = [], seq = 1, watch = new Map(), opps = [], wants = { hist: [], settled: [], chains: [] }, curve = [];
  // n: finished ones; bad: those among them with a hole in their figures; ev: how many separate moves of the market they came from; hi, dd: highest worth and deepest fall from it, open positions included
  const empty = () => ({ net: 0, n: 0, win: 0, fund: 0, fee: 0, price: 0, usd: 0, worst: 0, hi: 0, dd: 0, miss: 0, bad: 0, ev: 0, last: {}, coins: {}, kinds: {} }), book = Object.fromEntries(Object.keys(RULES).map(k => [k, empty()])), stat = { signals: 0, missed: 0, single: 0, blind: 0, since: 0 };

  // ---- What comes in ----
  function quote(v, l, now) { for (const [c, b, a, vol, r, next, h] of l) { let o = Q.get(c); if (!o) Q.set(c, o = {}); const x = o[v] ||= { vol: 0, r: null, next: 0, h: 8 }; x.b = b; x.a = a; x.t = now; if (vol != null) x.vol = vol; if (r != null) { x.r = r; x.rt = now; } if (next) x.next = next; if (h) x.h = h; } }
  function funding(v, l, now) { for (const [c, r, next, h] of l) { const x = Q.get(c)?.[v]; if (!x) continue; if (r != null) { x.r = r; x.rt = now ?? x.t; } x.next = next; x.h = h; } }
  function volumes(v, l) { for (const [c, vol] of l) { const x = Q.get(c)?.[v]; if (x) x.vol = vol; } }
  // t: the exchange's own time. What was sent ten seconds ago or before the book we have is no news, however fresh it arrives.
  function levels(v, c, b, a, t, now) { if (!b.length || !a.length || a[0][0] < b[0][0] || now - t > 10000) return false; let o = B.get(c); if (!o) B.set(c, o = {}); if (o[v] && t < o[v].t) return false; o[v] = { b, a, t, at: now }; return true; }
  function forget(v, c) { for (const [k, o] of c ? [[c, B.get(c)]] : B) if (o) delete o[v]; } // its line was cut or it is not asked for any more: a book from before is worth nothing
  function history(v, c, hour, four, now) { H.set(v + '|' + c, { at: now, hour: new Map(hour), four: new Map(four) }); for (const k of normals.keys()) if (k.startsWith(c + '|')) normals.delete(k); }
  function rates(v, c, l, now) { R.set(v + '|' + c, { at: now, l, none: !l.some(x => x[0] > now - 8 * HOUR) }); }
  // Deposits and withdrawals of one coin at one exchange. A change from shut to open is an event of its own.
  function chain(v, l, now) { for (const [c, open] of l) { let o = C.get(c); if (!o) C.set(c, o = { at: {}, opened: {}, since: {} }); const before = (o.seen ||= {})[v]; o.seen[v] = now; if (o.at[v] === open) continue; const known = v in o.at; o.at[v] = open; if (known) { o.since[v] = now; if (open && now - before < 25 * MIN) o.opened[v] = now; // not looked at for longer: nobody knows when it opened
      if (Q.has(c) && Object.values(Q.get(c)).filter(x => x.vol >= VOLUME).length > 1) api.event?.(`${c} ${v} 充提${open ? '开了' : '关了'}`, c); } } }

  // ---- What it means ----
  const SPOTS = api.spot || {}, ALL = [...api.names, ...Object.keys(SPOTS)], enough = (o, v) => o[v]?.vol >= (SPOTS[v] ? SPOT_VOLUME : VOLUME), cash = new Map(); // coins that a spot rule is near to: only these need the books of the spot markets
  const pairOf = (a, b) => !SPOTS[a] && !SPOTS[b] ? 'perp' : SPOTS[a] === b ? 'loan' : SPOTS[b] === a ? 'spot' : ''; // which kind of pair this is; others are nobody's
  // The coin cannot be moved between these two: one of them says so (1), or neither tells and all others say so (2, a guess).
  function shut(c, a, b) { const o = C.get(c)?.at; if (!o || SPOTS[a] || SPOTS[b]) return 0; if (o[a] === false || o[b] === false) return 1; if (a in o || b in o) return 0; const l = Object.values(o); return l.length > 0 && l.every(x => !x) ? 2 : 0; }
  function opened(c, a, b, now) { const o = C.get(c)?.opened; if (!o || shut(c, a, b)) return false; const l = a in o || b in o ? [o[a], o[b]] : Object.values(o); return l.some(t => t && now - t < HOUR); }
  // The usual gap: the middle of the last 72 hours (hour by hour), and of 30 days. same: the prices were together at some time, so the two
  // contracts are about the same coin (two coins of one name never are).
  function normal(c, a, b, now) {
    const k = c + '|' + a + '|' + b, o = normals.get(k); if (o && now - o.now < 5 * MIN) return o; const x = H.get(a + '|' + c), y = H.get(b + '|' + c); if (!x || !y) return null;
    const both = (m, n, from, long) => { const l = []; for (const [t, p] of m) if (t >= from && t + long <= now && n.has(t)) l.push(gapOf(p, n.get(t))); return l; }, h = both(x.hour, y.hour, now - 73 * HOUR, HOUR), f = both(x.four, y.four, now - (30 * 24 + 4) * HOUR, 4 * HOUR); // finished candles only
    const r = { now, at: Math.min(x.at, y.at), usual: h.length >= 50 ? median(h) : NaN, month: median(f), same: f.length >= 12 && f.filter(g => Math.abs(g) < 1.5).length >= Math.max(3, f.length * .1) }; normals.set(k, r); return r;
  }
  // The legs hold the same number of coins, not the same money: each leg's rate counts by its share of the average leg.
  const parts = (x, y) => { const p = x.b + x.a, q = y.b + y.a; return p > 0 && q > 0 ? [2 * p / (p + q), 2 * q / (p + q)] : [1, 1]; };
  // Funding in % of one leg for being short at a and long at b, from one time to another, if the present rates stay. best: the highest sum on the way; one: the next settlement alone.
  function flow(c, a, b, from, to) {
    const x = Q.get(c)?.[a], y = Q.get(c)?.[b], l = []; if (!x || !y || x.r == null || !SPOTS[b] && y.r == null || !(x.next > from - 15 * MIN) || !SPOTS[b] && !(y.next > from - 15 * MIN)) return { sum: 0, best: 0, bestAt: 0, first: 0, one: 0, l, unknown: true };
    const [wx, wy] = parts(x, y); for (const [o, s] of [[x, wx], [y, SPOTS[b] ? 0 : -wy]]) { if (!s) continue; let t = o.next; while (t <= from) t += o.h * HOUR; for (; t <= to; t += o.h * HOUR) l.push([t, s * o.r * 100]); }
    l.sort((p, q) => p[0] - q[0]); let sum = 0, best = 0, bestAt = 0, one = null; for (let i = 0; i < l.length; i++) { sum += l[i][1]; if (l[i + 1] && l[i + 1][0] - l[i][0] < MIN) continue; one ??= sum; if (sum > best) { best = sum; bestAt = l[i][0]; } } return { sum, best, bestAt, first: l[0]?.[0] || 0, one: one || 0, l };
  }
  const daily = (c, a, b) => { const x = Q.get(c)?.[a], y = Q.get(c)?.[b]; return !x || !y || x.r == null || !SPOTS[b] && y.r == null ? 0 : (x.r / x.h * parts(x, y)[0] - (SPOTS[b] ? 0 : y.r / y.h * parts(x, y)[1])) * 2400; };
  const settledAgo = (c, vs, now) => Math.min(...vs.map(v => { const x = Q.get(c)?.[v]; if (!x || !(x.next > 0)) return 0; let t = x.next; while (t <= now) t += x.h * HOUR; return Math.min(now - (t - x.h * HOUR), now % HOUR); }));
  // Either exchange has just settled (rates are counted afresh then), or is about to.
  function restless(c, a, b, now, calm) { for (const v of [a, b]) { if (SPOTS[v]) continue; const x = Q.get(c)?.[v]; if (!x || !(x.next > 0)) return true; let t = x.next; while (t <= now) t += x.h * HOUR; const since = Math.min(now - (t - x.h * HOUR), now % HOUR); if (since < calm || t - now < 1.5 * EDGE) return true; } return false; }
  // A book that may be used: its feed is alive and it agrees with the quotes asked for separately, so it is not stuck. That the exchange sends
  // other coins proves nothing about this one: after ten seconds of silence newer quotes have to say the same on both sides, after a minute it is not used.
  function fresh(c, v, now) { const k = B.get(c)?.[v], q = Q.get(c)?.[v]; if (!k || !q || !api.alive(v)) return null; const d = Math.abs(gapOf((k.b[0][0] + k.a[0][0]) / 2, (q.b + q.a) / 2)), age = now - k.at; return now - q.t > MIN || d > 3 || age > MIN || age > 10000 && q.t > k.at && (Math.abs(gapOf(k.b[0][0], q.b)) > .1 || Math.abs(gapOf(k.a[0][0], q.a)) > .1) ? null : k; }
  // Shares, metals and indices are left alone since 28 December (they made two thirds of the loss of the first night): one exchange calling it that is enough.
  // limited: an exchange has said from when on nothing new may be opened. What is held is held on.
  const stock = c => ALL.some(v => api.spec(v, c)?.rwa), limited = (c, v, now) => { const t = api.spec(v, c)?.shutAt; return !!t && t - now < 24 * HOUR; };
  // What a rule has eaten is gone for it: the exchange goes on showing those orders, because nothing was really sent. For a minute.
  const ate = new Map(), NEW = 60000;
  function left(levels, key, now) { const m = ate.get(key); if (!m) return levels; for (const [p, x] of m) if (now - x.t > NEW) m.delete(p); if (!m.size) { ate.delete(key); return levels; } return levels.map(([p, z]) => [p, z - (m.get(p)?.n || 0)]).filter(x => x[1] > 0); }
  function eat(levels, key, q, now) { let m = ate.get(key); if (!m) ate.set(key, m = new Map()); for (const [p, z] of levels) { if (!(q > 0)) break; const n = Math.min(z, q), x = m.get(p); q -= n; if (x) x.n += n; else m.set(p, { n, t: now }); } }
  const mid = k => (k.b[0][0] + k.a[0][0]) / 2, delisted = (c, v, now) => { const s = api.spec(v, c); return (api.known?.(v) ?? true) && (!s || !!s.ends && s.ends - now < 2 * 24 * HOUR); }; // while an exchange has not told its contracts yet, nothing is gone

  // One pair at one size: what going in and out costs with these books. null: too small, or not enough on offer.
  function price(c, a, b, usd, ka, kb) {
    const sa = api.spec(a, c), sb = api.spec(b, c); if (!sa || !sb || SPOTS[a] && !(sa.loan?.quota * ka.b[0][0] >= usd)) return null; const l = lot(sa.step, sb.step), pa = ka.b[0][0], pb = kb.a[0][0]; let q = down(usd / Math.max(pa, pb) / (1 + PROTECT), l), y = take(kb.a, q); if (y.usd > usd) y = take(kb.a, q = down(q * usd / y.usd, l)); // neither leg above usd
    if (!(q > 0) || q < sa.min || q < sb.min || q * pa < sa.usd || q * pb < sb.usd || q * Math.min(pa, pb) < SMALL) return null;
    const s = take(ka.b, q), s2 = take(ka.a, q), y2 = take(kb.b, q); if ([s, y, s2, y2].some(x => x.got < q)) return null;
    const inn = gapOf(s.usd, y.usd), out = gapOf(s2.usd, y2.usd), now = gapOf(mid(ka), mid(kb)); return { q, usd: Math.max(s.usd, y.usd), lot: l, inn, spread: out - inn, exit: out - now, fees: 200 * (api.fee[a] + api.fee[b]), sell: s.last, buy: y.last };
  }
  const open = (rule, c) => positions.some(p => p.rule === rule && p.coin === c) || pending.some(p => p.rule === rule && p.coin === c) || loose.some(p => !p.p && p.rule === rule && p.coin === c);
  // What is lost cannot be put in again. At twice the money, both legs of a position need as much as its larger leg is worth.
  function room(rule) { const l = [...positions, ...pending, ...loose.filter(x => !x.p)].filter(p => p.rule === rule); return l.length >= MAX_OPEN ? 0 : CAPITAL + Math.min(0, worth(rule)) - l.reduce((n, p) => n + (p.big || p.usd), 0); }

  // What a rule thinks of a pair: { ok, net (expected, % of a leg), why not, ... }. x: from price(), or null for a first look at the quotes.
  const LOOK = {
    gap(c, a, b, g, n, x, now, quick) {
      if (!n || !(Number.isFinite(n.usual))) return { why: '历史不够' }; if (!n.same) return { why: '可能不是同一个币' }; const dev = g - n.usual; if (quick && dev < .7) return {}; const day = daily(c, a, b), f = flow(c, a, b, now, now + 6 * HOUR).sum, cost = x ? x.fees + x.spread : 200 * (api.fee[a] + api.fee[b]) + .1, net = (x ? x.inn - n.usual - x.exit - x.fees : dev - cost) + f, o = { dev, day, net };
      return dev < .7 ? { ...o, why: '价差不够大' } : shut(c, a, b) ? { ...o, why: '充提关着，价差合不上' } : day < .3 ? { ...o, why: day < 0 ? '费率在对面' : '费率太小' } : net < .2 ? { ...o, why: x ? '扣完成本不够' : '等盘口' } : { ...o, ok: true };
    },
    shut(c, a, b, g, n, x, now, quick) {
      if (quick && !C.has(c)) return {}; if (!n) return { why: '历史不够' }; if (!n.same) return { why: '可能不是同一个币' }; const day = daily(c, a, b), cost = x ? x.fees + x.spread : 200 * (api.fee[a] + api.fee[b]) + .1;
      if (opened(c, a, b, now)) { const dev = g - n.month, net = dev - cost; return dev < 1.5 ? { dev, day, net, why: '开了，但价差不大' } : net < .3 ? { dev, day, net, why: '扣完成本不够' } : { dev, day, net, ok: true, kind: 'close' }; }
      const f = flow(c, a, b, now, now + 8 * HOUR).sum, o = { dev: g - n.month, day, net: f - cost }; return !shut(c, a, b) ? { ...o, why: '' } : day < 3 ? { ...o, why: '费率不够高' } : o.net < .5 ? { ...o, why: '扣完成本不够' } : { ...o, ok: true, kind: 'eat' };
    },
    clock(c, a, b, g, n, x, now, quick) {
      if (quick && n && g - n.usual < .3) return {}; if (!n || !Number.isFinite(n.usual)) return { why: '历史不够' }; if (!n.same) return { why: '可能不是同一个币' }; const u = Q.get(c)[a], w = Q.get(c)[b], f = flow(c, a, b, now, now + 4 * HOUR), dev = g - n.usual, cost = x ? x.fees + x.spread : 200 * (api.fee[a] + api.fee[b]) + .1, o = { dev, day: daily(c, a, b), net: f.best - cost, till: f.bestAt };
      return Math.abs(u.next - w.next) < 30 * MIN && u.h === w.h ? { ...o, why: '' } : shut(c, a, b) ? { ...o, why: '充提关着' } : o.net < .2 ? { ...o, why: '能多收的不够成本' } : dev < .3 ? { ...o, why: '价差不在自己这边' } : f.first - now > 45 * MIN ? { ...o, why: '还没到时间' } : f.first - now < 15000 ? { ...o, why: '太晚了' } : { ...o, ok: true };
    },
    fund(c, a, b, g, n, x, now) {
      if (!n) return { why: '历史不够' }; if (!n.same) return { why: '可能不是同一个币' }; const d = trail(c, a, b, now), cost = x ? x.fees + x.spread : 200 * (api.fee[a] + api.fee[b]) + .1; if (d == null) return { why: '历史不够' };
      return d < .5 ? { net: d - cost, why: '' } : new Date(now).getUTCMinutes() < 5 ? { net: d - cost, why: '等整点过 5 分' } : { net: d - cost, pull: d, day: daily(c, a, b), ok: true };
    },
  };
  // A coin against its own contract on one exchange. 88 days of OKX (later/arb/loan*.py): of 71 chances to borrow and sell, 67 came while the
  // interest was above half a per cent a day, when the pool is nearly or quite empty. Those are kept apart (dry): they only show what one would earn if one got the coin.
  // Checked on 27 December: nothing to borrow at .97, .83, .68, .43 and .31% a day, a small part at .19%, all of it at .003% (DOGE).
  const DRY = .15;
  const own = (least, start) => (c, a, b, g, n, x, now, quick) => {
    if (SPOTS[a] && !api.spec(a, c)?.loan) return { why: '' }; const day = daily(c, a, b); if (quick && day < least) return {}; if (!n || !Number.isFinite(n.usual)) return { why: '历史不够' }; if (!n.same) return { why: '可能不是同一个币' };
    const dev = g - n.usual, f = flow(c, a, b, now, now + 8 * HOUR).sum, cost = x ? x.fees + x.spread : 200 * (api.fee[a] + api.fee[b]) + .1, net = (x ? x.inn - n.usual - x.exit - x.fees : dev - cost) + f, o = { dev, day, net };
    return day < least ? { ...o, why: SPOTS[a] ? '扣掉利息不够多' : '费率不够高' } : dev < -.3 ? { ...o, why: '价差不在自己这边' } : net < start ? { ...o, why: x ? '扣完成本不够' : '等盘口' } : { ...o, ok: true, kind: SPOTS[a] ? api.spec(a, c).loan.day > DRY ? 'dry' : 'easy' : '' };
  };
  LOOK.loan = own(1, .5); LOOK.spot = own(.5, .3);
  // The funding of the last eight hours as it was really settled, short at a and long at b, in %.
  function trail(c, a, b, now) { const x = R.get(a + '|' + c), y = R.get(b + '|' + c); if (!x || !y || Math.min(x.at, y.at) < now - now % HOUR + 60000) return null; const s = r => { const l = r.l.filter(([t]) => t > now - 8 * HOUR && t <= now); return l.length ? l.reduce((n, [, v]) => n + v, 0) : NaN; }, d = 100 * (s(x) - s(y)); return Number.isFinite(d) ? d : null; } // every contract settles at least once in eight hours: an empty list is a missing one, not a zero

  // Close enough to going in that the order book decides. Books cost far more work than quotes, and the machine is small.
  const NEAR = new Set(['扣完成本不够', '等盘口', '能多收的不够成本', '等整点过 5 分', '太晚了']), close = (rule, c, r) => !open(rule, c) && (r.ok || NEAR.has(r.why) && r.net > -.2 || rule === 'gap' && r.dev >= .55 && r.day >= .2 && r.why !== '充提关着，价差合不上');
  // ---- The whole market, from the quotes alone: which coins deserve a full order book ----
  function scan(now) {
    const l = [], hist = new Map(), settled = new Map(), ask = (m, c, a, b, s) => { for (const v of [a, b]) { const k = v + '|' + c; m.set(k, Math.max(s, m.get(k) ?? -1e9)); } }; let coins = 0; const near = new Map();
    for (const [c, o] of Q) {
      for (const v in o) if (o[v].r != null && (now - o[v].rt > 10 * MIN || !(o[v].next > now - 15 * MIN))) o[v].r = null; // quotes that arrive say nothing about the rate, and a rate without its time is none
      if (stock(c)) continue; const vs = ALL.filter(v => o[v] && now - o[v].t < MIN && enough(o, v) && !delisted(c, v, now) && !limited(c, v, now)); if (vs.length < 2) continue; if (vs.filter(v => !SPOTS[v]).length > 1) coins++; const best = {};
      for (const a of vs) for (const b of vs) {
        const kind = a === b ? '' : pairOf(a, b); if (!kind) continue; const x = o[a], y = o[b], g = gapOf((x.b + x.a) / 2, (y.b + y.a) / 2), day = daily(c, a, b), n = normal(c, a, b, now), rough = (Math.abs(g) > .5 ? g : 0) + Math.min(6, day / 4);
        if (Math.abs(g) >= .5 || Math.abs(day) >= 1) { if (!n || now - n.at > HOUR) ask(hist, c, a, b, Math.abs(rough) + (n ? 0 : 5)); if (day >= 1 && kind === 'perp') ask(settled, c, a, b, day); }
        for (const rule in LOOK) { if (off.has(rule) || (RULES[rule].pair || 'perp') !== kind) continue; const r = LOOK[rule](c, a, b, g, n, null, now); if (r.net == null || r.why === '' || r.why === '历史不够') continue; if (close(rule, c, r) && kind !== 'perp') cash.set(c, now); if (close(rule, c, r)) near.set(c, Math.max(near.get(c) ?? -9, r.net)); const s = { c, a, b, rule, gap: g, ...r, score: r.net + (r.ok ? 3 : 0) + (r.why === '等盘口' || r.why === '扣完成本不够' ? 1 : 0) - (r.why === '可能不是同一个币' ? 100 : 0) }; if (s.score > -.3 && (!best[rule] || s.score > best[rule].score)) best[rule] = s; }
      }
      l.push(...Object.values(best)); // one line per rule and coin: another rule may look at the same coin for other reasons
    }
    l.sort((p, q) => q.score - p.score); const hold = new Set([...positions, ...pending, ...loose].map(p => p.coin)), next = new Map(); // a coin stays for two minutes after it was last near, so the exchanges are not asked to and fro
    for (const [c] of [...near].sort((p, q) => q[1] - p[1]).slice(0, 12)) next.set(c, now); for (const [c, t] of watch) if (!next.has(c) && t && now - t < 2 * MIN && next.size < 14) next.set(c, t); for (const c of hold) if (!next.has(c)) next.set(c, 0); watch = next; // 0: only held, not near anything new
    for (const c of B.keys()) if (!watch.has(c)) B.delete(c);
    for (const p of [...positions]) { ask(hist, p.coin, p.a, p.b, 50); if (p.rule === 'fund') ask(settled, p.coin, p.a, p.b, 50); }
    const order = (m, age, known) => [...m].filter(([k]) => { const x = known.get(k); return !x || now - x.at > age || x.none && now - x.at > 10 * MIN; }).sort((p, q) => q[1] - p[1]).slice(0, 40).map(([k]) => k.split('|'));
    wants = { hist: order(hist, HOUR, H), settled: now % HOUR < 90000 ? [] : order(settled, now % HOUR - 60000, R), chains: [...new Set([...watch.keys(), ...l.slice(0, 12).map(s => s.c)])].filter(c => { const s = C.get(c)?.at; return s && Object.values(s).includes(false); }).slice(0, 8) }; opps = l.filter(s => !open(s.rule, s.c)).slice(0, 24); for (const [c, t] of cash) if (now - t > 2 * MIN) cash.delete(c); stat.coins = coins; stat.scan = now;
    for (const m of [H, R]) for (const [k, x] of m) if (now - x.at > 6 * HOUR) m.delete(k); for (const [k, n] of normals) if (now - n.now > HOUR) normals.delete(k); return coins;
  }

  // ---- Deciding ----
  const hold = new Map(), STEADY_MS = api.steady ?? STEADY; // rule, coin and pair -> since when it has been good without a break. api.steady: tests
  function enter(c, now, news) { for (const [k, x] of hold.size > 300 ? hold : []) if (now - x.last > 2000) hold.delete(k); // news: the exchanges whose books changed; only pairs with one of them can look different
    const o = Q.get(c); if (!o || stock(c)) return; const vs = ALL.filter(v => o[v] && enough(o, v) && !delisted(c, v, now) && !limited(c, v, now)), k = {}; for (const v of vs) { const x = fresh(c, v, now); if (x) k[v] = x; }
    const l = Object.keys(k); if (l.length < 2) return; for (const rule in LOOK) {
      if (off.has(rule) || open(rule, c) || (cool.get(rule + '|' + c) || 0) > now) continue; const left = room(rule); if (left < SIZES[0]) continue; let best = null;
      for (const a of l) for (const b of l) {
        if (a === b || !news.has(a) && !news.has(b) || pairOf(a, b) !== (RULES[rule].pair || 'perp')) continue; const pk = rule + '|' + c + '|' + a + '|' + b, h = hold.get(pk), from = h && now - h.last < 2000 ? h.t : now, steady = now - from >= STEADY_MS; hold.delete(pk); let on = false; const g = gapOf(mid(k[a]), mid(k[b])), n = normal(c, a, b, now), first = LOOK[rule](c, a, b, g, n, null, now, true); if (!first.ok && first.why !== '扣完成本不够' && first.why !== '等盘口' && first.why !== '能多收的不够成本') continue;
        for (const s of SIZES) { if (s > left) break; const x = price(c, a, b, s, k[a], k[b]); if (!x || RULES[rule].stop && x.fees + x.spread > RULES[rule].stop / 2) continue; /* going in and out at once would already be half the way to the stop */ const r = LOOK[rule](c, a, b, g, n, x, now); if (r.ok && !restless(c, a, b, now, rule === 'gap' ? MIN : CALM)) { on = true; if (steady && (!best || (r.pull ?? r.net) * x.usd > (best.r.pull ?? best.r.net) * best.x.usd)) best = { a, b, x, r, g, n }; } }
        if (on) { hold.set(pk, { t: from, last: now }); if (!steady) { let s = touched.get(c); if (!s) touched.set(c, s = new Set()); s.add(a).add(b); } }
      }
      if (!best) continue; const { a, b, x, r, g, n } = best; stat.signals++;
      pending.push({ rule, kind: r.kind || '', coin: c, a, b, q: x.q, usd: x.usd, lot: x.lot, at: now + LATENCY, t: now, sell: x.sell * (1 - PROTECT), buy: x.buy * (1 + PROTECT), exp: r.net, day: r.day || 0, dev: r.dev ?? 0, gap: g, usual: Number.isFinite(n?.usual) && r.kind !== 'close' ? n.usual : n?.month ?? 0, till: r.till || 0, shut: shut(c, a, b), rwa: !!(api.spec(a, c)?.rwa || api.spec(b, c)?.rwa) });
    }
  }
  function fill(o, now) { // the moment the orders arrive: whatever is there now, within the limits
    const ka = fresh(o.coin, o.a, now), kb = fresh(o.coin, o.b, now), w = book[o.rule], rest = t => cool.set(o.rule + '|' + o.coin, now + t); if (!ka || !kb) { if (now - o.at < 3000) { pending.push(o); return; } stat.blind++; if (!ka && !kb) { rest(MIN); return; } } // no prices for one leg: nobody can say whether it was filled. Counted as the worse case, the other leg alone
    const key = o.rule + '|' + o.coin + '|', K = [key + o.a + 'b', key + o.b + 'a'], bids = ka ? left(ka.b, K[0], now) : [], asks = kb ? left(kb.a, K[1], now) : [], s = take(bids, o.q, o.sell, true), y = take(asks, o.q, o.buy, false), q = down(Math.min(s.got, y.got), o.lot), keep = q > 0 && q * kb.a[0][0] >= SMALL, fa = api.fee[o.a], fb = api.fee[o.b]; if (!s.got && !y.got) { w.miss++; stat.missed++; rest(20000); return; }
    eat(bids, K[0], s.got, now); eat(asks, K[1], y.got, now); const m = keep ? q : 0; const part = (levels, n, lim, sell) => take(levels, n, lim, sell).usd;
    // What was filled on one side only goes back at that exchange's other side: as soon as we know of it and a second order has got there.
    const legs = []; for (const [side, v, t, book, sell, lim] of [['a', o.a, s, bids, true, o.sell], ['b', o.b, y, asks, false, o.buy]]) { const x = t.got - m; if (x > o.q * 1e-6) legs.push({ side, v, q: x, left: x, inn: t.usd - (m ? part(book, m, lim, sell) : 0), out: 0, last: t.usd / t.got }); }
    const back = extra => { if (!legs.length) return; const l = { rule: o.rule, coin: o.coin, a: o.a, b: o.b, legs, fee: legs.reduce((n, x) => n + x.inn * api.fee[x.v], 0), net: 0, t: now, due: now + LATENCY, ...extra }; worthLoose(l); loose.push(l); };
    if (!m) {
      stat.single++; const usd = Math.max(s.usd, y.usd), n = (fails.get(o.rule + '|' + o.coin) || 0) + 1; back({ usd, one: { id: seq++, v: RV, rule: o.rule, kind: o.kind, coin: o.coin, a: o.a, b: o.b, usd, q: Math.max(s.got, y.got), t0: now, gap0: o.gap, usual: o.usual, dev0: o.dev, day0: o.day, exp: o.exp, fund: 0, why: 'single', rwa: o.rwa, wait: now - o.t, ua: s.usd, ub: y.usd, bad: ka && kb ? '' : '另一边没行情，按没成交算' } });
      if (n < 2) { fails.set(o.rule + '|' + o.coin, n); rest(10 * MIN); } else { fails.delete(o.rule + '|' + o.coin); rest(6 * HOUR); api.event?.(`${RULES[o.rule].name}：${o.coin} 连着 2 次只成交一边，停 6 小时`, o.coin); } return;
    }
    fails.delete(o.rule + '|' + o.coin); back({ p: seq }); let fee = 0;
    const us = part(bids, m, o.sell, true), uy = part(asks, m, o.buy, false); fee += us * fa + uy * fb; const usd = (us + uy) / 2;
    positions.push({ id: seq++, v: RV, rule: o.rule, kind: o.kind, coin: o.coin, a: o.a, b: o.b, q: m, la: m, lb: m, usd, ua: us, ub: uy, big: Math.max(us, uy), ra: fa, rb: fb, cuts: { a: [], b: [] }, xa: 0, xb: 0, nx: {}, must: {}, ok: {}, ask: {}, dark: 0, bad: '', t0: now, pa: us / m, pb: uy / m, gap0: gapOf(us, uy), usual: o.usual, dev0: o.dev, day0: o.day, exp: o.exp, till: o.till, shut: o.shut, rwa: o.rwa, cash: us - uy, fee, fund: 0, funds: [], seen: {}, hours: {}, peak: 0, low: 0, net: 0, pct: 0, at: 0, wait: now - o.t }); track(positions.at(-1), now);
    api.event?.(`${RULES[o.rule].name}：${o.coin} 开仓，${o.a} 空 $${Math.round(us)}，${o.b} 多 $${Math.round(uy)}`, o.coin);
  }
  // The way back of what came on one side only: into the book of that moment, the rest again every second.
  const worthLoose = l => { let n = -l.fee; for (const x of l.legs) { const rest = x.left * x.last; n += (x.side === 'a' ? x.inn - x.out - rest : x.out + rest - x.inn) - rest * api.fee[x.v]; } l.net = n; };
  function undo(l, now) {
    let ok = true; for (const x of l.legs) {
      if (!(x.left > 0)) continue; const k = fresh(l.coin, x.v, now), gone = now - l.t > (delisted(l.coin, x.v, now) ? 10 * MIN : 24 * HOUR); let got = 0, usd = 0;
      if (k) { const key = l.rule + '|' + l.coin + '|' + x.v + x.side, levels = left(k[x.side], key, now), t = take(levels, x.left); eat(levels, key, t.got, now); got = t.got; usd = t.usd; x.last = mid(k); } else if (gone) { got = x.left; usd = got * x.last * (x.side === 'a' ? 1.05 : .95); if (l.one) l.one.bad ||= '没价格，按最后价算的'; }
      x.out += usd; l.fee += usd * api.fee[x.v]; x.left = x.left - got < x.q * 1e-9 ? 0 : x.left - got; if (x.left) ok = false;
    }
    worthLoose(l); if (!ok) { l.due = now + 1000; return; } loose = loose.filter(x => x !== l);
    if (l.one) { l.t1 ||= now; if (!finish({ ...l.one, t1: l.t1, fee: l.fee, net: l.net, pct: 100 * l.net / l.usd }, now)) { l.due = now + 5000; loose.push(l); } } else { const p = [...positions, ...settling].find(p => p.id === l.p); if (p) { p.cash += l.net + l.fee; p.fee += l.fee; p.net += l.net; p.pct = 100 * p.net / p.usd; } }
  }
  // Everything has to go: beyond the last level that is seen the price goes on as steeply as up to there, five per cent at most, and always to our disadvantage.
  function sweep(levels, q, sell) { const t = take(levels, q); if (t.got >= q) return t.usd; const p = levels.at(-1)[0], slope = Math.max(.002, Math.abs(p / levels[0][0] - 1)), far = Math.min(.05, .001 + slope * (q / t.got - 1) / 2); return t.usd + (q - t.got) * p * (sell ? 1 - far : 1 + far); }

  function mark(p, now) {
    const ka = fresh(p.coin, p.a, now), kb = fresh(p.coin, p.b, now); if (!ka || !kb) return null; if (p.at && now - p.at > 5000) { p.r1 = ''; p.r0 = 0; if (now - p.at > 30000) p.dark += now - p.at; } // it was not seen for a while: nothing lasted through that
    const oa = sweep(ka.a, p.la, false), ob = sweep(kb.b, p.lb, true), fee = oa * api.fee[p.a] + ob * api.fee[p.b];
    p.net = p.cash - oa + ob - p.fee - fee + p.fund; p.pct = 100 * p.net / p.usd; p.peak = Math.max(p.peak, p.pct); p.low = Math.min(p.low, p.pct); p.gap = gapOf(mid(ka), mid(kb)); if (p.la > 0 && p.lb > 0) p.thin = gapOf(oa / p.la, ob / p.lb) - p.gap; p.day = daily(p.coin, p.a, p.b); p.at = now; p.ma = mid(ka); p.mb = mid(kb); high(p.rule); return { ka, kb };
  }
  // A reason has to last: some come and go with a thin book or a fresh rate. now or never ones do not wait.
  const LAST = { stop: 10000, closed: 0, flip: 10 * MIN, back: 10000, done: MIN, time: 0, norm: 0 }, SOFT = new Set(['closed', 'norm', 'flip', 'time', 'done', 'back']);
  function leave(p, now) { const r = RULES[p.rule], w = reason(p, now); if (!w) { p.r0 = 0; p.r1 = ''; return null; } if (p.r1 !== w) { p.r1 = w; p.r0 = now; } let need = LAST[w] || 0; if (w === 'flip' || w === 'done') { if (p.rule === 'fund') need = 0; else { const f = flow(p.coin, p.a, p.b, now, now + 3 * MIN); if (f.sum < (r.pair ? -.1 : 0)) need = 0; } } // about to pay: at once (an hour's interest is not worth the hurry)
    const since = now - p.r0; if (since < need) return null; return SOFT.has(w) && p.thin > THIN && since < need + 5 * MIN ? null : w; } // no hurry: not into a thin book, for five minutes
  function reason(p, now) {
    const r = RULES[p.rule], hours = p.kind === 'close' ? 24 : r.hours, n = normal(p.coin, p.a, p.b, now), left = p.gap - (Number.isFinite(n?.usual) ? n.usual : p.usual), age = now - p.t0, far = Math.max(p.ma / p.pa - 1, 1 - p.mb / p.pb);
    if (delisted(p.coin, p.a, now) || delisted(p.coin, p.b, now)) return 'gone'; if (far > LEG_MOVE && !r.pair) return 'leg'; /* on one exchange the two legs stand for each other */ if (r.stop && p.pct <= -r.stop) return 'stop'; if (hours && age > hours * HOUR) return 'time';
    const f = h => flow(p.coin, p.a, p.b, now, now + h * HOUR), closed = shut(p.coin, p.a, p.b);
    const known = !f(8).unknown;
    if (r.pair) { const s = f(8).sum; return !known ? null : left + s < 0 ? 'flip' : left <= .1 && s < .15 ? 'closed' : null; }
    if (p.rule === 'gap') return closed ? 'shut' : left <= .1 ? p.gap - p.usual <= .3 ? 'closed' : 'norm' : known && left + f(6).sum < 0 ? 'flip' : null;
    if (p.rule === 'shut') return p.kind === 'close' ? closed ? 'shut' : p.gap - (Number.isFinite(n?.month) ? n.month : p.usual) <= .3 ? 'closed' : null : !closed && C.has(p.coin) ? 'reopen' : known && f(8).sum < .15 ? 'flip' : p.peak >= 10 && p.pct < p.peak * .6 ? 'back' : null;
    if (p.rule === 'clock') { const x = f(4); if (closed) return 'shut'; if (!known) return null; if (x.one < -.3 && x.first - now < 5 * MIN) return 'done'; // to pay more now than going out and in again costs: out before it
      return settledAgo(p.coin, [p.a, p.b], now) < EDGE + 5000 ? null : now < p.till ? x.best < .1 ? 'flip' : null : x.best < .1 || x.one < -.3 ? 'done' : null; } // what was just settled has to be ours for certain
    const d = trail(p.coin, p.a, p.b, now); return d != null && new Date(now).getUTCMinutes() >= 5 && d <= 0 ? 'flip' : null;
  }
  function exit(p, now) { // the closing orders arrive; what does not fit into the book is tried again a second later
    const ka = fresh(p.coin, p.a, now), kb = fresh(p.coin, p.b, now); const end = delisted(p.coin, p.a, now) || delisted(p.coin, p.b, now), long = now - p.out > (end ? 10 * MIN : 24 * HOUR); let ok = true;
    for (const [k, v, has, side] of [[ka, p.a, 'la', 'a'], [kb, p.b, 'lb', 'b']]) {
      if (!(p[has] > 0)) continue; const last = side === 'a' ? p.ma || p.pa : p.mb || p.pb; let q = 0, usd = 0;
      if (k) { const key = p.rule + '|' + p.coin + '|' + v + side, l = left(k[side], key, now), t = take(l, p[has]); eat(l, key, t.got, now); q = t.got; usd = t.usd; } else if (long) { q = p[has]; usd = q * last * (side === 'a' ? 1.05 : .95); p.bad ||= '没价格，按最后价算的'; } // no price for ten minutes and the contract is gone: five per cent worse than the last one. A line that is down is waited for
      p.cash += side === 'a' ? -usd : usd; p.fee += usd * api.fee[v]; if (q > 0) { p.cuts[side].push([now, q]); p['x' + side] += usd; } p[has] = p[has] - q < p.q * 1e-9 ? 0 : p[has] - q; if (p[has]) ok = false;
    }
    if (!ok) { p.due = now + 1000; return; } p.t1 = now; for (const [k, [t, v]] of Object.entries(p.must)) if (after(p, v === p.a ? 'a' : 'b', t)) delete p.must[k]; p.net = p.cash - p.fee + p.fund; p.pct = 100 * p.net / p.usd; p.gap = gapOf(p.xa, p.xb); p.peak = Math.max(p.peak, p.pct); p.low = Math.min(p.low, p.pct); p.at = now; positions = positions.filter(x => x !== p); settling.push(p);
    cool.set(p.rule + '|' + p.coin, now + (p.why === 'stop' ? 2 * HOUR : p.why === 'leg' ? 30 * MIN : 10 * MIN)); // after a leg ran out, money first has to be moved between the exchanges
    api.event?.(`${RULES[p.rule].name}：${p.coin} 平仓，${p.net >= 0 ? '赚' : '亏'} $${Math.abs(p.net).toFixed(2)}，${WHY[p.why]}`, p.coin);
  }

  // ---- Funding that was really settled ----
  // How many coins a leg held around a settlement: least and most within a minute of it. Nobody can say more exactly whether one was still
  // in: what we get counts for the least, what we pay for the most.
  // Interest on a loan is taken on the full hour, on what is owed at that moment, and not when one borrows (OKX, "How to calculate borrowing interest").
  // So a loan pays for the hours it really stood over, no minute's grace either way. Until 29 December 2026 an hour was charged on borrowing and one that had
  // passed just before it could be charged too.
  const lent = (p, s) => s === 'a' && !!SPOTS[p.a], after = (p, s, t) => p.t1 && t > p.t1 + (lent(p, s) ? -1 : EDGE);
  const held = (p, s, t) => t < p.t0 ? 0 : p.cuts[s].reduce((n, [at, q]) => at <= t ? n - q : n, p.q);
  function around(p, s, t) { const x = held(p, s, t - EDGE), y = held(p, s, t + EDGE), z = t + EDGE < p.t0 ? 0 : held(p, s, Math.max(t - EDGE, p.t0)), f = n => n < p.q * 1e-9 ? 0 : n; return [f(Math.min(x, y)), f(z)]; }
  // Which settlements have to be found on the bill of each leg (must), also those that passed while this program was not running.
  const bills = p => [['a', p.a], ['b', p.b]].filter(([s, v]) => s === 'a' || !SPOTS[v]); // a coin that was bought costs nothing by the hour
  function track(p, now) {
    for (const [s, v] of bills(p)) {
      const x = Q.get(p.coin)?.[v]; let n = p.nx[s]; if (!n) { if (!(x?.next > 0)) continue; n = p.nx[s] = [x.next, x.h]; while (n[0] <= p.t0) n[0] += n[1] * HOUR; }
      while (n[0] <= now && !after(p, s, n[0])) { const k = v + Math.round(n[0] / MIN); if (!p.seen[k]) p.must[k] = [n[0], v]; n[0] += n[1] * HOUR; } if (x?.next > now && x.next !== n[0]) { if (n[0] > now && x.next > n[0] && n[0] - now < 90000 && !p.t1 && !p.seen[v + Math.round(n[0] / MIN)]) p.must[v + Math.round(n[0] / MIN)] = [n[0], v]; /* some name the next one moments before the present one is settled: that one is still to be found */ n[0] = x.next; n[1] = x.h; }
    }
  }
  function settle(v, c, l, now) {
    for (const p of [...positions, ...settling]) {
      if (p.coin !== c || p.a !== v && p.b !== v) continue; const s = p.a === v ? 'a' : 'b'; if (s === 'b' && SPOTS[v]) continue;
      for (const [t, r] of l) {
        const m = Math.round(t / MIN), k = v + m; if (now < t + EDGE || p.seen[k] || (lent(p, s) ? t <= p.t0 : t < p.t0 - EDGE) || after(p, s, t)) continue; const h = p.hours[Math.round(t / HOUR)], px = h ? h[s === 'a' ? 0 : 1] : s === 'a' ? p.ma || p.pa : p.mb || p.pb, one = (s === 'a' ? 1 : -1) * r * px, [least, most] = lent(p, s) ? [held(p, s, t - 1), held(p, s, t - 1)] : around(p, s, t), usd = one * (one > 0 ? least : most);
        p.seen[k] = 1; delete p.must[k]; if (!usd) continue; p.fund += usd; p.net += usd; p.pct = 100 * p.net / p.usd; p.funds.push([m * MIN, v, r, round(usd, 4), px]); if (p.funds.length > 800) p.funds.shift();
      }
      for (const [k, [t, w]] of Object.entries(p.must)) if (w === v && l.some(x => x[0] > t + 30 * MIN) && l.some(x => x[0] < t - MIN)) delete p.must[k]; // one before and one after it are listed, this one is not: there was none
      p.ok[s] = now; p.ask[s] = 0;
    }
  }
  // Which bills have to be asked for now: [exchange, coin, from when]. A leg asks when a settlement of it is not found yet, once every full
  // hour (the exchange may have settled out of turn), and once more after it was closed. Every answer covers three hours before the last one too.
  function due(now) {
    const l = new Map(); for (const p of [...positions, ...settling]) for (const [s, v] of bills(p)) {
      const open = Object.values(p.must).filter(x => x[1] === v && now >= x[0] + EDGE + 5000).map(x => x[0]), last = p.ok[s] || 0, hour = now - now % HOUR, end = p.t1 && now > p.t1 + 3 * MIN && last < p.t1 + 3 * MIN;
      if (!(open.length || end || !p.t1 && now % HOUR > 100000 && last < hour + 100000 && p.t0 < hour) || (p.ask[s] || 0) > now) continue; const from = Math.min(...open.map(t => t - 9 * HOUR), /* so that the one before is in the answer too */ Math.max(p.t0 - EDGE, last - 3 * HOUR)), k = v + '|' + p.coin, x = l.get(k); if (!x || from < x[2]) l.set(k, [v, p.coin, from]);
    } return [...l.values()];
  }
  function asked(v, c, now) { for (const p of [...positions, ...settling]) if (p.coin === c) for (const [s, w] of [['a', p.a], ['b', p.b]]) if (w === v) p.ask[s] = now + (now % HOUR < 6 * MIN || p.t1 ? 40000 : 5 * MIN); } // no answer, or not yet the whole one: again later
  // All settlements found and both legs asked for after the end. After a day it is closed as it is, and marked.
  function whole(p, now) { if (now - p.t1 < 5 * MIN || loose.some(l => l.p === p.id)) return false; if (!Object.keys(p.must).length && bills(p).every(([s]) => p.ok[s] > p.t1 + 3 * MIN)) return true; if (now - p.t1 < 24 * HOUR) return false; p.bad ||= '费率账单没拿全'; return true; }

  function tally(o) { // one finished trade into the account of its rule; the accounts can always be made again from the file of trades
    if (o.rwa) { shares.n++; shares.net += o.net; return; } const w = book[o.rule]; w.net += o.net; w.n++; if (o.net > 0) w.win++; w.fund += o.fund; w.fee += o.fee; w.price += o.price; w.usd += o.usd; w.worst = Math.min(w.worst, o.pct); w.coins[o.coin] = (w.coins[o.coin] || 0) + o.net; if (o.bad) w.bad++; if (o.kind) w.kinds[o.kind] = (w.kinds[o.kind] || 0) + o.net;
    if (!(o.t0 - w.last[o.coin] < 24 * HOUR)) w.ev++; w.last[o.coin] = Math.max(w.last[o.coin] || 0, o.t1); // the same coin again within a day is the same story
  }
  function finish(t, now) { // into the books
    const price = t.net - t.fund + t.fee; if (t.dark > HOUR) t.bad ||= '有一小时以上没行情';
    const o = { id: t.id, v: t.v, rule: t.rule, kind: t.kind, coin: t.coin, a: t.a, b: t.b, usd: round(t.usd), q: t.q, t0: t.t0, t1: t.t1, pa: t.pa, pb: t.pb, gap0: round(t.gap0, 3), gap1: round(t.gap ?? t.gap0, 3), usual: round(t.usual, 3), dev0: round(t.dev0, 3), day0: round(t.day0, 3), exp: round(t.exp, 3), fund: round(t.fund, 4), fee: round(t.fee, 4), price: round(price, 4), net: round(t.net, 4), pct: round(t.pct, 3), peak: round(t.peak || 0), low: round(t.low || 0), why: t.why, rwa: t.rwa ? 1 : 0, shut: t.shut ? 1 : 0, paid: (t.funds || []).length, wait: t.wait || 0, ua: round(t.ua || 0), ub: round(t.ub || 0), ra: t.ra, rb: t.rb, dark: Math.round((t.dark || 0) / MIN), bad: t.bad || '' };
    // On the disk first: what could not be written stays where it is and is tried again. Else a restart would have lost it.
    if (api.trade?.({ ...o, funds: t.funds, cuts: t.cuts, xa: t.xa, xb: t.xb }, now) === false) return false; tally(o); done.push(o); if (done.length > 400) done.shift(); return true;
  }

  // ---- The clock ----
  const touched = new Map(), looked = new Map(); let slow = 0; // a coin is looked at within 50 ms of a change, ten times a second at most
  function touch(c, v) { if (!watch.has(c)) return; const s = touched.get(c); if (s) s.add(v); else touched.set(c, new Set([v])); }
  function step(now) {
    if (!stat.since) stat.since = now; const ready = pending.filter(o => o.at <= now); if (ready.length) { pending = pending.filter(o => o.at > now); for (const o of ready) fill(o, now); } for (const l of [...loose]) if (l.due <= now) undo(l, now);
    for (const p of [...positions]) {
      const h = Math.round(now / HOUR); if (p.ma && Math.abs(now - h * HOUR) < 5000 && now - p.at < 10000 && (now <= h * HOUR || !p.hours[h])) p.hours[h] = [p.ma, p.mb]; if (p.why) { if (p.due <= now) exit(p, now); else if (now - p.at >= 250) mark(p, now); continue; }
      if (now - p.at < 250 && !touched.has(p.coin)) continue; const k = mark(p, now); if (!k) { if (delisted(p.coin, p.a, now) || delisted(p.coin, p.b, now)) { p.why = 'gone'; p.out = now; p.due = now + LATENCY; } else { const h = p.kind === 'close' ? 24 : RULES[p.rule].hours; if (h && now - p.t0 > h * HOUR) { p.why = 'time'; p.out = now; p.due = now + LATENCY; } } continue; } /* without prices the clock still runs: it is sold as soon as they are back */ const why = leave(p, now); if (why) { p.why = why; p.out = now; p.due = now + LATENCY; }
    }
    for (const [c, news] of touched) { if (now - (looked.get(c) || 0) < 100) continue; looked.set(c, now); touched.delete(c); enter(c, now, news); }
    if (now - slow > 5000) { slow = now; if (looked.size > 200) looked.clear(); for (const c of watch.keys()) for (const v of ALL) touch(c, v); for (const p of [...positions, ...settling]) track(p, now);
      for (const p of [...settling]) if (whole(p, now) && finish(p, now)) settling = settling.filter(x => x !== p); for (const k in book) high(k); }
  }
  // One point of the curve per rule: closed and open together. Every five minutes for two days, then one an hour.
  function point(now) { const x = [now]; for (const k in RULES) x.push(round(worth(k))); curve.push(x); const cut = now - 48 * HOUR; if (curve.length > 700) { let last = -1; curve = curve.filter(q => { if (q[0] > cut) return true; const h = Math.floor(q[0] / HOUR); if (h === last) return false; last = h; return true; }).slice(-3000); } return x; }
  const high = k => { const w = book[k], x = worth(k); w.hi = Math.max(w.hi, x); w.dd = Math.max(w.dd, w.hi - x); };
  const worth = k => book[k].net + [...positions, ...settling, ...loose].filter(p => p.rule === k && !p.rwa && !p.one?.rwa).reduce((n, p) => n + p.net, 0);

  // ---- For the page ----
  const top = w => { const l = Object.values(w.coins).sort((a, b) => b - a); return w.net - l.slice(0, 3).filter(x => x > 0).reduce((n, x) => n + x, 0); };
  function view(now) {
    // both: what would be left if the two prices became the same now, whatever that price is
    const both = p => p.la === p.lb && p.la > 0 && p.ma ? round(p.cash - p.fee + p.fund - (p.ma + p.mb) / 2 * p.la * (p.ra + p.rb)) : null, line = p => ({ id: p.id, ua: round(p.ua, 0), ub: round(p.ub, 0), both: both(p), at: p.at, la: round(p.la / p.q, 3), lb: round(p.lb / p.q, 3), dark: Math.round((p.dark + (!p.t1 && p.at && now - p.at > 30000 ? now - p.at : 0)) / MIN), bad: p.bad, r: p.rule, k: p.kind, w: p.rwa ? 1 : 0, c: p.coin, a: p.a, b: p.b, usd: round(p.usd, 0), t0: p.t0, t1: p.t1 || 0, net: round(p.net), pct: round(p.pct), fund: round(p.fund), fee: round(p.fee), gap0: round(p.gap0), gap: round(p.gap ?? p.gap0), usual: round(p.usual), day: round(p.day ?? p.day0), exp: round(p.exp), low: round(p.low), peak: round(p.peak), why: p.why ? WHY[p.why] : '', ...nextOf(p, now) });
    return { t: now, since: stat.since, v: RV, capital: CAPITAL, rules: Object.keys(RULES).map(k => { const w = book[k], l = positions.filter(p => p.rule === k && !p.rwa); return { k, name: RULES[k].name, hint: off.has(k) ? '已关：不赚钱，不再开新单' : RULES[k].hint, all: round(worth(k)), net: round(w.net), open: l.length, used: round(l.reduce((n, p) => n + p.usd, 0), 0), n: w.n, win: w.win, avg: w.usd ? round(100 * w.net / w.usd) : 0, fund: round(w.fund), fee: round(w.fee), price: round(w.price), worst: round(w.worst), dd: round(w.dd), rest: round(top(w)), miss: w.miss, bad: w.bad, ev: w.ev, easy: k === 'loan' ? round((w.kinds.easy || 0) + [...positions, ...settling].filter(p => p.rule === k && p.kind === 'easy').reduce((n, p) => n + p.net, 0)) : null, hard: round(w.net - w.fee / 2) }; }),
      pos: [...positions].sort((x, y) => y.t0 - x.t0).map(line), wait: settling.map(line), done: done.slice(-60).reverse(), opp: opps.slice(0, 16).map(s => ({ c: s.c, a: s.a, b: s.b, r: s.rule, gap: round(s.gap), dev: s.dev == null ? null : round(s.dev), day: round(s.day ?? daily(s.c, s.a, s.b)), net: round(s.net), why: s.ok ? '' : s.why, shut: shut(s.c, s.a, s.b), k: s.kind || '' })), coins: stat.coins || 0, watch: watch.size, signals: stat.signals, missed: stat.missed, single: stat.single, blind: stat.blind, shares: { n: shares.n, net: round(shares.net), open: positions.filter(p => p.rwa).length } };
  }
  const nextOf = (p, now) => { const f = flow(p.coin, p.a, p.b, now, now + 8 * HOUR), l = f.l; if (!l.length) return {}; let s = 0; for (const [t, r] of l) if (t - l[0][0] < MIN) s += r; return { nt: l[0][0], nr: round(s, 3) }; };
  const save = () => ({ v: RV, seq, coinsAt, positions, settling, loose, fails: [...fails], ate: [...ate].map(([k, m]) => [k, [...m]]), book, stat: { signals: stat.signals, missed: stat.missed, single: stat.single, blind: stat.blind, since: stat.since }, cool: [...cool].filter(x => x[1] > Date.now() - HOUR), chain: [...C].filter(([, o]) => Object.keys(o.opened).length || Object.values(o.at).includes(false)) });
  // The file of trades is the truth: the accounts are added up from it again, each trade once. So nothing is lost or counted twice if the
  // program ended between writing a trade and writing its state, or if the state is gone.
  function load(s, trades, points) {
    const seen = new Set(), l = (trades || []).filter(t => t.v === RV && book[t.rule] && !seen.has(t.id) && seen.add(t.id)); if (s?.v !== RV) s = null; seq = Math.max(s?.seq || 1, ...[...seen].map(x => x + 1)); for (const k in book) { const o = s?.book?.[k]; book[k] = { ...empty(), miss: o?.miss || 0, hi: s?.coinsAt && o?.hi || 0, dd: s?.coinsAt && o?.dd || 0 }; } shares.n = shares.net = 0; for (const t of l) { tally(t); const w = book[t.rule]; w.hi = Math.max(w.hi, w.net); w.dd = Math.max(w.dd, w.hi - w.net); }
    // Until coinsAt the curve and the falls held the shares too: what these had made by then is taken out.
    coinsAt = s?.coinsAt || Date.now(); points = (points || []).map(p => p[0] >= coinsAt ? p : p.map((x, i) => i ? round(x - l.filter(t => t.rwa && t.rule === Object.keys(RULES)[i - 1] && t.t1 <= p[0]).reduce((n, t) => n + t.net, 0)) : x));
    if (s) { positions = (s.positions || []).filter(p => !seen.has(p.id)); settling = (s.settling || []).filter(p => !seen.has(p.id)); Object.assign(stat, s.stat); for (const [k, t] of s.cool || []) cool.set(k, t); loose = (s.loose || []).filter(l => !l.one || !seen.has(l.one.id)); for (const [k, n] of s.fails || []) fails.set(k, n); for (const [k, m] of s.ate || []) ate.set(k, new Map(m)); for (const [c, o] of s.chain || []) C.set(c, o); for (const p of [...positions, ...settling]) { p.ask = {}; const f = p.funds?.[0]; if (f && lent(p, 'a') && f[0] === p.t0 && f[1] === p.a) { p.funds.shift(); p.fund -= f[3]; p.net -= f[3]; p.pct = 100 * p.net / p.usd; } } /* the hour that was charged on borrowing */ }
    done = l.slice(-400).map(({ funds, cuts, ...o }) => o); curve = points || [];
  }
  return { told: (v, c) => !!C.get(c) && v in C.get(c).at, quote, funding, volumes, levels, forget, asked, history, rates, chain, scan, step, touch, settle, due, point, view, save, load, wants: () => wants, watch: v => [...watch.keys()].filter(c => !v || watch.get(c) && (!SPOTS[v] || cash.has(c)) && enough(Q.get(c) || {}, v) || [...positions, ...pending, ...loose].some(p => p.coin === c && (p.a === v || p.b === v))), // of one exchange: where the coin is really traded, or a leg of ours is
    curve: () => curve, positions: () => positions, counts: () => ({ quotes: Q.size, books: B.size, hist: H.size, rates: R.size, chains: C.size, positions: positions.length, settling: settling.length, pending: pending.length, loose: loose.length }) };
};
Object.assign(module.exports, { take, lot, median, RULES, WHY, RV, LATENCY, STEADY, CAPITAL, LEG });
