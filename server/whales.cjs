'use strict';
// Positions, liquidation prices and stop orders on Hyperliquid, whose accounts are public. There is no market-wide list: each
// account is asked by itself. Addresses come from the leaderboard and from the two sides of every trade; whoever is close to
// being liquidated is asked most often. Kept in whales/: accounts.jsonl (state, so that a restart goes on) and one file per UTC
// day with the changes of larger positions: [time, account, coin, size, entry, liquidation price] and events {t, u, c, ...}.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises');
const J = JSON.stringify, URL_ = 'https://api.hyperliquid.xyz/info', MIN = 60000;
// Hyperliquid allows 1200 points a minute per address. A position costs 2, an account's orders 20.
// Stocks and metals are a separate area ("xyz") with its own positions: an account seen there has a second entry, address@xyz,
// and its coins are called xyz:NVDA. The page uses Binance's names (ALIAS).
const LIMIT = 1180, POINTS = 960 /* the routine; what is left is there at once when many prices are reached together */, ORDERS = 300, MAX = 60000, BIG = 1e5, KEEP = 1e4, MIN_FREE = 3e9;

// api: { connect, tap(coin, trade), log, dir, liq(x) a confirmed liquidation of 25,000 dollars or more, seconds old }
const ALIAS = { XAU: 'GOLD', XAG: 'SILVER', XPT: 'PLATINUM', XPD: 'PALLADIUM', BZ: 'BRENTOIL', SKHYNIX: 'SKHX', SAMSUNG: 'SMSN' };
// Names as the other venues have them: kPEPE is PEPE, xyz:GOLD is XAU.
const BACK = Object.fromEntries(Object.entries(ALIAS).map(([a, b]) => [b, a])), baseOf = c => { const [a, b] = c.split(':'); return b ? BACK[b] || b : a.replace(/^k(?=[A-Z])/, ''); };
const whose = key => { const [user, dex] = key.split('@'); return dex ? { user, dex } : { user }; };
module.exports = function createWhales(api) {
  const { connect, log, dir } = api, accounts = new Map(), mids = {}, oi = {}, marks = {}, lev = {}; // lev: the highest leverage of a coin
  const stat = { asked: 0, failed: 0, limited: 0, gone: 0, confirmed: 0, triggered: 0, confirmedUSD: 0, withdrawn: 0, hot: 0, forgotten: 0, peak: 0, unchecked: 0, unsure: 0, quiet: 0, quietFound: 0, quietLeft: 0, gate: 0, byFeed: 0, early: 0, earlyWrong: 0, issue: '' };
  // What happened lately at a level, per coin: [time, step, kind, dollars]; s stop, p take profit, l liquidation,
  // n triggered but nothing filled, g closed, r reduced (its fills were seen and none was a liquidation), u position closed or reduced and v order gone, nobody knows how.
  // Orders that went without triggering once the price was there: w withdrawn, h moved to another price, j made smaller at the same price,
  // k void because the position or its twin went first. In capitals (WHJK) if the price came close but was not seen there: the page shows
  // those only if its own price touched the level.
  // For r and u (and j) also what the position (the order) was worth, so that the page can say how much of it went.
  // tell gives the entry back: mend changes the amount later or takes it away (v = 0).
  const done = {}, news = new Set(), tell = (c, price, kind, v, was = v) => { if (!(v >= 1000)) return null; const l = done[c] ||= [], e = [Date.now(), Math.round(Math.log(price) * 2000), kind, v, was]; l.push(e); if (l.length > 3000) l.splice(0, 1000); news.add(c); return e; };
  const mend = (c, e, v) => { if (!e) return; if (v) e[3] = v; else { const i = done[c].indexOf(e); if (i >= 0) done[c].splice(i, 1); } news.add(c); };
  // Lowest and highest price of every quarter minute for two hours, so that a wick between two questions is not missed. Fixed arrays
  // per coin, never copied: until V38 the whole record of each coin was copied every 0.9 s, more with every minute that passed.
  // s, lo, hi: the quarters; from, fromHi: lowest and highest from a quarter up to the last finished one, worked out once a quarter.
  const track = new Map(), SLOT = 15000, SLOTS = 500;
  const record = c => { let t = track.get(c); if (!t) track.set(c, t = { n: 0, done: 0, s: new Float64Array(SLOTS), lo: new Float64Array(SLOTS), hi: new Float64Array(SLOTS), from: new Float64Array(SLOTS), fromHi: new Float64Array(SLOTS) }); return t; };
  // The seconds of the last 20 as well: the quarter in which an account was asked used to count only from its end, so a wick right after it was lost.
  function move(c, m) {
    const sec = Math.floor(Date.now() / 1000), q = record(c).f ||= [], e = q[q.length - 1]; if (e && e[0] === sec) { if (m < e[1]) e[1] = m; if (m > e[2]) e[2] = m; } else { q.push([sec, m, m]); if (q.length > 20) q.shift(); }
    const s = Math.floor(Date.now() / SLOT), t = record(c), i = t.n - 1; if (i >= 0 && t.s[i] === s) { if (m < t.lo[i]) t.lo[i] = m; if (m > t.hi[i]) t.hi[i] = m; return; }
    if (t.n === SLOTS) { for (const a of [t.s, t.lo, t.hi]) a.copyWithin(0, 20); t.n -= 20; } t.s[t.n] = s; t.lo[t.n] = t.hi[t.n] = m; t.n++; t.done = 0;
  }
  // Lowest and highest price since a moment (from the first full slot after it, and the price now).
  function since(c, at) {
    const x = slots(c, at); if (!x || at < Date.now() - 20000) return x; const s = Math.floor(at / 1000); for (const [k, a, b] of track.get(c)?.f || []) if (k > s) { if (a < x[0]) x[0] = a; if (b > x[1]) x[1] = b; } return x;
  }
  function slots(c, at) {
    const m = mids[c]; if (!m) return null; const t = track.get(c); if (!t || !t.n) return [m, m]; const last = t.n - 1;
    if (!t.done) { let a = Infinity, b = 0; for (let k = last - 1; k >= 0; k--) { if (t.lo[k] < a) a = t.lo[k]; if (t.hi[k] > b) b = t.hi[k]; t.from[k] = a; t.fromHi[k] = b; } t.done = 1; }
    const s = Math.floor(at / SLOT) + 1; if (s > t.s[last]) return [m, m]; let a = 0, b = last; while (a < b) { const k = (a + b) >> 1; if (t.s[k] < s) a = k + 1; else b = k; }
    let lo = Math.min(m, t.lo[last]), hi = Math.max(m, t.hi[last]); if (a < last) { if (t.from[a] < lo) lo = t.from[a]; if (t.fromHi[a] > hi) hi = t.fromHi[a]; } return [lo, hi];
  }
  const crossed = (c, p, at, by = 0) => { if (!(p[2] > 0)) return false; const r = since(c, at); return !!r && (p[0] > 0 ? r[0] <= p[2] * (1 + by) : r[1] >= p[2] * (1 - by)); };
  let pause = 0, points = 0, orderPoints = 0, busy = 0, lines = [], writing = false, saving = false, sent = 0;
  // What was really spent in the last 60 s, by the exchange's own prices: whoever goes over 1200 gets nothing for a while, so a
  // question that would is held back. Fills cost more the more there are (one point per 20), known only afterwards.
  const COST = { clearinghouseState: 2, orderStatus: 2, frontendOpenOrders: 20, userFillsByTime: 20, metaAndAssetCtxs: 20, portfolio: 20 }, spent = []; let sum = 0;
  for (let k = 0; k < 60; k++) { spent.push([Date.now() - 60000 + k * 1000, POINTS / 60]); sum += POINTS / 60; } // the program before a restart spent too
  const pay = n => { spent.push([Date.now(), n]); sum += n; stat.peak = Math.max(stat.peak, Math.round(spentNow())); };
  const spentNow = () => { const from = Date.now() - 60500; while (spent.length && spent[0][0] < from) sum -= spent.shift()[1]; return sum; };
  // One gate for every question: nobody goes over the limit, nobody asks during a pause, and those that wait are let in by rank, then by
  // age. 0 an order the price has reached, 1 a position it has reached, 2 the fills of a liquidation, 3 all else.
  const gate = []; const room60 = (n, rank = 3) => Date.now() >= pause && !(gate.length && gate[0][0] <= rank) && spentNow() + n <= (rank < 3 ? LIMIT : POINTS + 20);
  function open() { const now = Date.now(); while (gate.length) { const [, t, need, cost, ok, no] = gate[0]; if (now - t > 3 * MIN) { gate.shift(); no(Error('no room')); continue; } if (now < pause || spentNow() + need > LIMIT) return; gate.shift(); pay(cost); ok(); } }
  let opening = false; const keepOpen = () => { open(); if (!gate.length || opening) return; opening = true; setTimeout(() => { opening = false; keepOpen(); }, 50); };
  const post = async (body, rank = 3) => {
    const cost = COST[body.type] || 20, need = body.type === 'userFillsByTime' ? cost + 20 : cost; // many fills cost more, known only afterwards
    await new Promise((ok, no) => { const e = [rank, Date.now(), need, cost, ok, no]; let i = gate.length; while (i && gate[i - 1][0] > rank) i--; gate.splice(i, 0, e); stat.gate = Math.max(stat.gate, gate.length); keepOpen(); });
    sent++; const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(body), signal: AbortSignal.timeout(12000) });
    if (r.status === 429) { stat.limited++; pause = Date.now() + 60000; } if (!r.ok) { await r.body?.cancel(); throw Error('HTTP ' + r.status); } const d = await r.json(); if (body.type === 'userFillsByTime' && Array.isArray(d) && d.length >= 20) pay(Math.floor(d.length / 20)); return d;
  };
  // An account: v value on the leaderboard, at last answer, due next question, p { coin: [size, entry, liquidation, first seen] }, o [orders], oat
  // When the list is full, a tenth of it makes room: accounts found without a position, those without a value first. Not those that
  // the hourly file or their own trades say hold something again (hot).
  let cleared = 0;
  function room() {
    if (accounts.size < MAX) return true; const now = Date.now(); if (now - cleared < 10 * MIN) return false; cleared = now;
    const l = []; for (const [u, a] of accounts) if (a.at && a.n > 0 && !a.o && !a.hot) l.push([a.v, a.at, u]); l.sort((x, y) => x[0] - y[0] || x[1] - y[1]); for (const x of l.slice(0, MAX / 10)) accounts.delete(x[2]); return accounts.size < MAX;
  }
  function add(u, v = 0, later = 0) {
    u = u.toLowerCase(); const a = accounts.get(u); if (a) { if (v) a.v = v; return; }
    if (!room()) return; accounts.set(u, { v, b: Date.now(), at: 0, due: Date.now() + later + (v >= BIG ? 0 : v >= 1e4 ? 5 * MIN : v ? 60 * MIN : 10 * MIN), p: null, o: null, oat: 0, n: 0 });
  }
  const usd = (c, p) => Math.abs(p[0]) * (mids[c] || p[1]);
  // How far the nearest liquidation of any position worth showing is, as a share of the price.
  function near(a) { let d = 9; for (const c in a.p) { const p = a.p[c]; if (p[2] > 0 && mids[c] && usd(c, p) >= 2.5e4) d = Math.min(d, Math.abs(p[2] / mids[c] - 1)); } return d; }
  const size = a => { let s = 0; for (const c in a.p) s += usd(c, a.p[c]); return s; };
  // How often an account is asked. This is only for what nobody sees, such as margin moved: whose price is reached is asked within a
  // second (reached), who trades within minutes (traded). Empty ones once a day.
  function wait(a, s = size(a), d = s < 1000 ? 9 : near(a)) { if (s < 1000) return a.n > 1 ? 24 * 60 * MIN : 3 * 60 * MIN; const big = s >= BIG; if (d < .03) return big ? 2 * MIN : 8 * MIN; if (d < .1) return big ? 5 * MIN : 20 * MIN; if (d < .2) return big ? 25 * MIN : 90 * MIN; return big ? 45 * MIN : 180 * MIN; }
  // Among those that are due: 0 price reached or within 3%, 1 within 10%, 2 just traded, 3 large, 4 small, 5 never asked, 6 empty.
  function rank(a) { if (a.hit) return 0; if (!a.p) return 5; const s = size(a); if (s < 1000) return a.hot ? 2 : 6; const d = near(a); return d < .03 ? 0 : d < .1 ? 1 : a.hot ? 2 : s >= BIG ? 3 : 4; }
  // Orders: every 20 minutes where some are known, whatever the size of the position (40 if the nearest is more than 5% away); every eight hours
  // for positions of 500,000 dollars or more without any: 15 questions a minute do not allow more. Sooner after they traded: 10 minutes, twice as long
  // each time nothing was found (on), or those who trade all day and never have a stop would take every turn.
  // Close to the price more often: somebody who moves or withdraws a stop does it there.
  const stopNear = a => { let d = 9; for (const x of a.o) if (mids[x[0]]) d = Math.min(d, Math.abs(x[2] / mids[x[0]] - 1)); return d; };
  const orderWait = a => { if (!a.o) return a.oh ? 10 * 2 ** Math.min(5, a.on || 0) * MIN : 480 * MIN; const d = stopNear(a); return (d < .01 ? 5 : d < .05 ? 20 : 40) * MIN; };
  let spare = 0, nth = 0; // every fourth question goes to those without orders (bare), or the known ones take them all
  function nextOrders(now, bare) {
    let best = null, top = 0; for (const e of accounts) { const a = e[1]; if (!a.p || bare && a.o || now < (a.owait || 0)) continue; const over = (now - a.oat) / orderWait(a); if (over < 1) continue; const s = size(a); if (a.o ? s < 1000 : s < 5e5) continue; const r = Math.min(20, over) * (a.o ? 1000 : (a.oh ? 100 : 1) * (near(a) < .1 ? 3 : 1)) * Math.cbrt(Math.min(s, 5e7) / 5e5); if (r > top) { top = r; best = e; } } return best;
  }
  // The next to be asked, 60 at most: ranks 0 to 2 in order; then large, never asked and small ones share what is left, so that none
  // of them waits for ever, the large ones with the most turns; empty ones only when nobody else is due.
  function queue(now) {
    const by = [[], [], [], [], [], [], []]; let n = 0; for (const [u, a] of accounts) if (a.due <= now) { n++; const r = rank(a); by[r].push([a.hit ? -a.hit : r === 5 && a.v < BIG ? 2 : 1, a.due, u, a]); }
    stat.waiting = n; spare = by[0].length + by[1].length + by[2].length + by[3].length > 40 ? 0 : by[4].length + by[5].length + by[6].length > 100 ? 80 : 240; for (const l of by) l.sort((x, y) => x[0] - y[0] || x[1] - y[1]); const out = [...by[0], ...by[1], ...by[2]].slice(0, 60), at = [0, 0, 0, 0, 0, 0, 0];
    while (out.length < 60) { const before = out.length; for (const r of [3, 5, 3, 4, 3, 5, 3]) if (at[r] < by[r].length && out.length < 60) out.push(by[r][at[r]++]); if (out.length === before) break; }
    return out.concat(by[6].slice(0, 60 - out.length));
  }
  // A known account trades: once it adds up to 25,000 dollars (for a holder also a tenth of what it holds) its position is asked again.
  // took: it bought (1) or sold (-1) at market itself. Taking 25,000 away from a known position is enough: a liquidation does that, and one
  // of 25,000 to 50,000 dollars used to pass without a question.
  function traded(a, v, c, took) { a.tr = (a.tr || 0) + v; const p = took && a.p?.[c]; if (p && p[0] * took < 0) a.cut = (a.cut || 0) + v; if (a.hot || a.tr < 2.5e4 || !a.at) return; const s = size(a); if (s >= 1000 && a.tr < Math.max(5e4, s / 10) && !(a.cut >= Math.max(2.5e4, s / 10))) return; a.hot = 1; a.oh = 1; stat.hot++; a.n = 0; a.due = Math.min(a.due, Math.max(Date.now() + 5000, a.at + 2 * MIN)); }
  // Without a position on four days, or not asked for four days since (with a full list the empty ones get no turn): forgotten until it trades again or the leaderboard, read once a day, names it again.
  function tidy() { for (const [u, a] of accounts) if (a.at && (a.n > 4 || a.n && Date.now() - a.at > 5760 * MIN) && !a.o && !a.hot && size(a) < 1000) { accounts.delete(u); stat.forgotten++; } }
  const note = x => { lines.push(J(x)); if (lines.length > 50000) lines = lines.slice(-50000); };
  async function ask(u, a) {
    a.due = Date.now() + 10 * MIN; let d;
    try { d = await post({ type: 'clearinghouseState', ...whose(u) }, a.hit ? 1 : 3); } catch (e) { stat.failed++; stat.issue = e.message; a.due = Date.now() + (e.message === 'HTTP 422' ? 24 * 60 : 2) * MIN; return; }
    const now = Date.now(), prev = a.at, old = a.p || {}, p = {}, real = {}, over = a.over || [], through = Object.keys(old).filter(c => crossed(c, old[c], prev)), gone = Object.keys(old).filter(c => through.includes(c) || over.includes(c)); stat.asked++; a.over = null;
    for (const x of d.assetPositions || []) { const q = x.position, z = +q.szi; if (!z) continue; const c = q.coin; real[c] = z; const row = [z, +q.entryPx, +q.liquidationPx || 0, old[c]?.[3] || now, old[c]?.[4] || 0]; if (Math.abs(z) * (mids[c] || +q.entryPx) >= 1000) p[c] = row; }
    for (const c in p) { const x = p[c], w = old[c]; if (usd(c, x) < BIG || now - x[4] < 10 * MIN) continue; if (!w || Math.abs(x[0] / w[0] - 1) > .02 || Math.abs((x[2] || 1) / (w[2] || 1) - 1) > .003 || !x[4]) { x[4] = now; note([now, u, c, x[0], x[1], x[2]]); } }
    a.p = p; a.at = now; a.hit = 0; a.hot = 0; a.tr = 0; a.cut = 0; a.n = Object.keys(p).length ? 0 : a.n + 1;
    for (const c in old) if (old[c][4] && !p[c]) note([now, u, c, 0, 0, 0]);
    // The position is closed or turned round: its stops are gone too. Those the price reached stay until the orders have been asked.
    if (a.o && !a.ohit) { const l = a.o.filter(x => p[x[0]] && p[x[0]][0] * x[1] < 0 || passed(x, a.oat)); a.o = l.length ? l : null; }
    a.due = now + wait(a) * (.9 + Math.random() * .2);
    let stays = false; for (const c of gone) { // the price went through these; what is left of the position?
      const w = old[c], left = Math.max(0, (real[c] || 0) / w[0]); if (left >= .9) { if (through.includes(c)) { stays = true; (a.over ||= []).push(c); } continue; } const lost = (1 - left) * Math.abs(w[0]) * w[2]; stat.gone++;
      note({ t: now, u, c, was: w.slice(0, 3), left: +left.toFixed(3), seen: prev }); /* seen: when it was last known to be there */ if (lost >= 2.5e4) { doubt.push({ u, c, from: Math.max(prev - MIN, now - 120 * MIN), level: w[2], lost, left, size: w[0], now: real[c] || 0, since: prev, t: now }); early(doubt[doubt.length - 1]); doubts(); } else tell(c, w[2], 'u', lost, lost / (1 - left)); // too small to look up
    }
    // Liquidations follow the mark price: a position the last price has passed can still be there. Asked again after 15 s, 30 s ... 5 min.
    // The price may be back by then: asked once more all the same, and what went in between counts as reached (over).
    a.dull = stays ? Math.min(5 * MIN, (a.dull || 7500) * 2) : 0; a.quiet = now + a.dull; if (stays) a.due = Math.min(a.due, now + a.dull);
    if (prev) vanished(u, old, real, gone, prev, now, +d.crossMarginSummary?.accountValue);
  }
  // Positions that went although their liquidation price was never seen: with one margin for all coins it moves with the others, and it
  // follows the mark price, not ours. Looked up (20 points, at most three a minute) if the price came within half a percent of it, or if the account has no more
  // left (its isolated positions apart) than the exchange liquidates at (half of what the highest leverage asks). Accounts that keep their money in spot show 0 as well: checked in vain.
  const hush = [], missed = [];
  function vanished(u, old, real, gone, prev, now, value) {
    let best = null, need = 0; for (const c in old) {
      const w = old[c], px = mids[c] || w[1]; need += Math.abs(w[0]) * px / 2 / (lev[c] || 50); const left = Math.max(0, (real[c] || 0) / w[0]), lost = (1 - left) * Math.abs(w[0]) * px;
      if (gone.includes(c) || left >= .9 || lost < 2.5e4) continue; missed.push([u, c, prev, now]); if (missed.length > 3000) missed.shift(); if (!best || lost > best.lost) best = { u, c, from: Math.max(prev - MIN, now - 120 * MIN), level: w[2], lost, left, size: w[0], now: real[c] || 0, since: prev, t: now, quiet: 1 };
    }
    if (!best || !(value <= need * 1.3 || crossed(best.c, old[best.c], prev, .005))) return; while (hush.length && hush[0] < now - MIN) hush.shift();
    if (hush.length >= 3) { stat.quietLeft++; return; } hush.push(now); stat.quiet++; doubt.push(best); doubts();
  }
  // The price went through a liquidation price and the position is gone: were its fills liquidations?
  // This goes before everything else (work() waits meanwhile), the largest first, three at a time. Until V37 it needed points left
  // over, and there were none while others were due: every liquidation was called a closed position.
  // The feed of trades names both sides, at no cost. What a known account takes from the market against its own position is added up here;
  // if that is all that went (within 2%) right after the price was at its liquidation price, it is called liquidated at once and looked
  // up afterwards: of 367 real liquidation fills all were taken by the account itself. Only for the chart: the live list and the sums of
  // the day wait for the fills. If they say otherwise, the word is taken back.
  const took = new Map(), swept = (u, c) => { const q = took.get(u + ' ' + c); return q && Date.now() - q.t < 2 * MIN ? q : null; };
  function sweep(u, c, z, px) { const k = u + ' ' + c, now = Date.now(); let q = took.get(k); if (!q || now - q.t > 20000) took.set(k, q = { t: now, z: 0, usd: 0 }); q.t = now; q.z += z; q.usd += z * px; }
  setInterval(() => { const old = Date.now() - 3 * MIN; for (const [k, q] of took) if (q.t < old) took.delete(k); }, MIN).unref?.();
  function early(x) { const q = swept(x.u, x.c), z = (1 - x.left) * Math.abs(x.size); if (!q || Math.abs(q.z / z - 1) > .02 || Math.abs(q.usd / q.z / x.level - 1) > .03) return; stat.early++; x.early = tell(x.c, x.level, 'l', q.usd); }
  // A whole position taken off at its liquidation price, by the feed alone: gone, without spending a question on it. In the fall of 25 December,
  // 22:55, three hundred of them waited up to a minute for one. The account is asked a minute later all the same.
  function sold() {
    const now = Date.now(); for (const [k, q] of took) {
      if (q.done || now - q.t < 300 || now - q.t > 5000) continue; const [u, c] = k.split(' '), a = accounts.get(u), w = a?.p?.[c]; if (!w || Math.abs(q.z / Math.abs(w[0]) - 1) > .02 || !crossed(c, w, a.at)) continue;
      q.done = 1; stat.gone++; stat.byFeed++; const lost = Math.abs(w[0]) * w[2], prev = a.at; delete a.p[c]; if (a.o) { const l = a.o.filter(x => x[0] !== c || passed(x, a.oat)); a.o = l.length ? l : null; }
      if (!Object.keys(a.p).some(c => crossed(c, a.p[c], a.at))) a.hit = 0; a.due = Math.min(a.hit ? a.due : Infinity, now + MIN); note({ t: now, u, c, was: w.slice(0, 3), left: 0, seen: prev, feed: 1 });
      if (lost < 2.5e4) { tell(c, w[2], 'u', lost); continue; } const x = { u, c, from: Math.max(prev - MIN, now - 120 * MIN), level: w[2], lost, left: 0, size: w[0], now: 0, since: prev, t: now }; doubt.push(x); early(x); doubts();
    }
  }
  setInterval(sold, 250).unref?.();
  const doubt = []; let looking = 0;
  function doubts() {
    while (looking < 3 && doubt.length) {
      doubt.sort((a, b) => (b.quiet || 0) - (a.quiet || 0) || !!b.early - !!a.early || a.lost - b.lost); const x = doubt.pop(); if (Date.now() - x.t > (x.early ? 30 : 10) * MIN) { if (x.quiet) continue; stat.unchecked++; unsure(x, 'late'); continue; }
      looking++; points -= 20; verify(x).finally(() => { looking--; doubts(); });
    }
  }
  const told = new Set(); // fills already counted: a position can be liquidated in several steps
  // What is not known is called unknown: no answer, no fill of this coin to be seen, or more fills than one answer holds. Asked three times.
  function unsure(x, why) { if (x.quiet) return; stat.unsure++; mend(x.c, x.early, 0); tell(x.c, x.level, 'u', x.lost, x.lost / (1 - x.left)); note({ t: Date.now(), u: x.u, c: x.c, unknown: why }); }
  function again(x, why) { x.tries = (x.tries || 0) + 1; if (x.tries > 2) unsure(x, why); else setTimeout(() => { doubt.push(x); doubts(); }, 5000 * x.tries); }
  // Do this coin's fills lead from the size it had when it was last seen to the size it has now? Only fills after that moment (the answer
  // is up to three seconds older than its time here), each beginning where the one before it ended, and to the last unit: the exchange's
  // numbers are exact, only the sums here are rounded. A trade after that, still before this look, must not have led away again (program 51). Until program 47 a sale before the last look could vouch for a later one.
  function addsUp(l, x) {
    const near = (a, b) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b)), f = l.filter(f => f.coin === x.c && f.time >= x.since - 3000).sort((a, b) => a.time - b.time);
    // Several fills of one moment can come in any order: the one that begins where we are is next.
    for (let i = 0; i < f.length; i++) {
      if (f[i].startPosition === undefined ? i : !near(+f[i].startPosition, x.size)) continue; const rest = f.slice(f.findIndex(q => q.time === f[i].time)); let z = x.size, good = false;
      while (rest.length) { const t = rest[0].time, k = rest.findIndex(q => q.time === t && (q.startPosition === undefined || near(+q.startPosition, z))); if (k < 0) break; const q = rest.splice(k, 1)[0]; z += (q.side === 'B' ? 1 : -1) * q.sz; if (near(z, x.now)) good = true; else if (q.time < x.t - 3000) good = false; }
      if (good) return true;
    }
    return false;
  }
  async function verify(x) {
    const { u, c, from, level, lost, left } = x; try {
      const l = await post({ type: 'userFillsByTime', user: whose(u).user, startTime: from }, 2); let old = 0; const by = new Map();
      // Only what was really taken: large positions are liquidated a fifth at a time. An account with one margin for all its coins can lose
      // some of another coin too, whose own price reached nothing: those of the last ten minutes count as well.
      for (const f of l) if ((f.coin === c || f.time > Date.now() - 10 * MIN) && f.coin[0] !== '@' && f.liquidation && f.liquidation.liquidatedUser?.toLowerCase() === whose(u).user) { const id = f.coin + f.tid; if (told.has(id)) { if (f.coin === c) old++; continue; } told.add(id); if (told.size > 20000) told.delete(told.values().next().value); let q = by.get(f.coin); if (!q) by.set(f.coin, q = { n: 0, sum: 0, z: 0, end: f, first: f.time, ids: [], lost: 0 }); q.n++; q.lost += (+f.fee || 0) - (+f.closedPnl || 0); q.sum += f.px * f.sz; q.z += +f.sz; if (f.time >= q.end.time) q.end = f; if (f.time < q.first) q.first = f.time; q.ids.push(f.tid); }
      if (x.quiet) { if (by.size) stat.quietFound++; } else if (!by.has(c) && !old) { if (l.length >= 2000) unsure(x, 'too many fills'); else if (!addsUp(l, x)) again(x, l.some(f => f.coin === c) ? 'fills do not add up' : 'no fill'); else { if (x.early) { stat.earlyWrong++; mend(c, x.early, 0); } tell(c, level, left > 0 ? 'r' : 'g', lost, lost / (1 - left)); note({ t: Date.now(), u, c, closed: Math.round(lost), left: +left.toFixed(3) }); } }
      for (const [k, q] of by) {
        if (q.sum >= 2.5e4) api.liq?.({ venue: 'Hyperliquid', symbol: k, base: baseOf(k), side: q.end.side === 'A' ? 'SELL' : 'BUY', t: q.end.time, price: q.sum / q.z, qty: q.z, amount: q.sum, id: 'w' + q.end.tid, part: true, u, fills: q.ids, lost: Math.round(q.lost) });
        stat.confirmed++; stat.confirmedUSD = Math.round(stat.confirmedUSD + q.sum); if (k === c && x.early) mend(c, x.early, q.sum); else tell(k, k === c && !x.quiet ? level : q.sum / q.z, 'l', q.sum); note({ t: Date.now(), u, c: k, liquidated: Math.round(q.sum), fills: q.n, at: [q.first, q.end.time] }); } // at: when it happened; t: when it was known here
    } catch (e) { stat.failed++; again(x, e.message); }
  }
  const stale = o => o[7] > 0 && Date.now() - o[7] > 2 * MIN;
  // o[8]: when this one was asked by its number.
  const passed = (o, at) => { const r = since(o[0], Math.max(at, o[8] || 0)); return !!r && (o[5] > 0 ? r[1] >= o[2] : r[0] <= o[2]); };
  // An order whose price was reached is gone: triggered, or withdrawn? A changed order gets a new number, the old one counts as withdrawn.
  // Without a clear answer it is neither.
  // The answer by number costs 2 points and says how much is filled: orig - left. Three tries.
  async function fate(u, x, group = null, hit = true, tries = 0) {
    let s = '', at, q; try { const d = (await post({ type: 'orderStatus', user: whose(u).user, oid: x[6] }, 0)).order; s = d?.status || ''; at = d?.statusTimestamp; q = d?.order; } catch { stat.failed++; } const row = { t: Date.now(), u, c: x[0], order: x[4], price: x[2], size: x[3], at };
    if (s === 'filled' || s === 'triggered') { stat.triggered++; await really(u, x, row, s, q); }
    else if (/cancel/i.test(s)) {
      stat.withdrawn++; const all = +q?.origSz, left = +q?.sz; if (left > 0 && left < all) { tell(x[0], x[2], x[4] === 'sl' ? 's' : 'p', (all - left) * x[2]); x = [...x]; x[3] = Math.min(x[3], left); } // filled in part, the rest withdrawn
      if (!/^(canceled|scheduledCancel)$/.test(s)) { tell(x[0], x[2], hit ? 'k' : 'K', x[2] * x[3]); note({ ...row, withdrawn: s }); } else if (group) group.push([x, row, hit]); else settle([[x, row, hit]], []);
    } else if (tries < 0) return s; else if (tries < 2) setTimeout(() => fate(u, x, null, hit, tries + 1), 5000 * (tries + 1)); else lost(x, row, s || 'no answer');
    return s;
  }
  // Withdrawn by hand: what became of them? Price by price, all orders of one kind together, because one can be split into several or several
  // become one: what is there again at the same price was not withdrawn. Moved: a new one elsewhere of about the same size. If more than one
  // could be meant, where it went is not written down.
  function settle(l, fresh) {
    const free = new Set(fresh), by = new Map(), id = y => [y[0], y[1], y[4], y[2].toPrecision(9)].join(' '); for (const e of l) { const k = id(e[0]); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
    for (const [k, es] of by) {
      const x = es[0][0], was = es.reduce((a, e) => a + e[0][2] * e[0][3], 0), hit = es.some(e => e[2]); let now = 0; for (const y of fresh) if (id(y) === k) { free.delete(y); now += y[2] * y[3]; }
      const gone = Math.max(0, was - now), K = z => hit ? z : z.toUpperCase(); if (now > 0) { if (gone > was * .001) tell(x[0], x[2], K('j'), gone, was); for (const e of es) note({ ...e[1], withdrawn: 'canceled', left: +(1 - gone / was).toFixed(3) }); continue; }
      for (const e of es) { const y = [...free].filter(y => y[0] === x[0] && y[1] === x[1] && y[4] === x[4] && Math.abs(y[3] / e[0][3] - 1) < .1); if (y.length) free.delete(y[0]); tell(x[0], x[2], K(y.length ? 'h' : 'w'), e[0][2] * e[0][3]); note({ ...e[1], withdrawn: 'canceled', ...(y.length === 1 ? { to: y[0][2] } : {}) }); }
    }
  }
  // An order whose price is reached: asked by its number instead of reading all orders of the account (2 points instead of 20 and more).
  // Only what was withdrawn by hand needs the whole list, to see what took its place; so do many at once.
  async function byNumber(u, a) {
    const l = a.o.filter(x => a.ohit.has(x[6])); if (!l.length || l.length > 8) return askOrders(u, a); const from = Date.now(); a.ohit = 0; a.osee = from; let whole = null;
    for (const x of l) { const group = [], s = await fate(u, x, group, true, -1); if (s === 'open') { x[8] = from; x[7] = passed(x, from) ? x[7] || from : 0; continue; } if (s === 'filled' || s === 'triggered' || /cancel/i.test(s) && !group.length) a.o = a.o?.filter(y => y !== x) || null; else (whole ||= new Set()).add(x[6]); if (group.length) stat.withdrawn--; }
    if (a.o && !a.o.length) a.o = null; if (whole && a.o) { a.ohit = new Set([...a.ohit || [], ...whole]); await askOrders(u, a); }
  }
  // How much of a triggered order was really traded. The answer by its number says it; if it does not, its fills do (same number: 73 of 73
  // real ones). A limit order can trigger and fill in part or not at all (n): then it is asked again after one and after five minutes.
  async function really(u, x, row, s, q, tries = 0) {
    const kind = x[4] === 'sl' ? 's' : 'p', order = x[2] * x[3], all = +q?.origSz, left = +q?.sz; if (order < 2.5e4 && !(all > 0)) { tell(x[0], x[2], kind, order); note({ ...row, triggered: 1 }); return; }
    if (all > 0 && left >= 0) { const v = (all - left) * x[2]; let e = tell(x[0], x[2], v ? kind : 'n', v || order); note({ ...row, triggered: 1, filled: +(all - left).toPrecision(8), usd: Math.round(v) }); if (s === 'filled' || left === 0 || order < 2e5) return;
      for (const wait of [MIN, 4 * MIN]) setTimeout(async () => { try { const d = (await post({ type: 'orderStatus', user: whose(u).user, oid: x[6] })).order, w = (d.order.origSz - d.order.sz) * x[2]; if (d.order.origSz > 0 && w > v) { if (e?.[2] === 'n') { mend(x[0], e, 0); e = tell(x[0], x[2], kind, w); } else mend(x[0], e, w); note({ ...row, t: Date.now(), triggered: 1, later: Math.round(w) }); } } catch { stat.failed++; } }, wait); return; }
    if (!row.at) { tell(x[0], x[2], kind, order); note({ ...row, triggered: 1 }); return; }
    let z = 0, sum = 0, failed = false; try { for (const f of await post({ type: 'userFillsByTime', user: whose(u).user, startTime: row.at - 2000 }, 2)) if (f.oid === x[6] && f.coin === x[0]) { z += +f.sz; sum += f.px * f.sz; } } catch { stat.failed++; failed = true; }
    if ((failed || z < x[3] * .999) && tries < 1) { setTimeout(() => really(u, x, row, s, q, tries + 1), 6000); return; }
    if (failed) { tell(x[0], x[2], kind, order); note({ ...row, triggered: 1 }); return; }
    if (sum) tell(x[0], x[2], kind, sum); else tell(x[0], x[2], 'n', order); note({ ...row, triggered: 1, filled: +z.toPrecision(8), usd: Math.round(sum) });
  }
  function lost(x, row, why) { stat.unsure++; tell(x[0], x[2], 'v', x[2] * x[3]); note({ ...row, unknown: why }); }
  async function askOrders(u, a) {
    const old = a.o, before = a.oat, hit = a.ohit; let was = hit;
    // A routine question can fall into the second in which the price gets there and our own price has not yet: orders within 0.2% of it are looked up too.
    const by = x => { const r = since(x[0], before); return !!r && (x[5] > 0 ? r[1] >= x[2] * .999 : r[0] <= x[2] * 1.001); }; // or came within 0.1% of them since they were last asked
    const at = old ? old.filter(x => mids[x[0]] && (Math.abs(x[2] / mids[x[0]] - 1) < .002 || by(x))).map(x => x[6]) : []; if (at.length) was = new Set([...was || [], ...at]);
    a.oat = Date.now(); a.ohit = 0; a.oh = 0; try {
      const l = await post({ type: 'frontendOpenOrders', ...whose(u) }, hit ? 0 : 3), o = [];
      // Only orders that close a position: others open one when the price gets there (6 of 34 in a sample). Size 0 is the whole position.
      for (const x of l) if (x.isTrigger && +x.triggerPx > 0) { const held = a.p?.[x.coin]?.[0] || 0, side = x.side === 'B' ? 1 : -1; if (!x.reduceOnly && !(held * side < 0)) continue; const z = Math.min(+x.sz || Infinity, Math.abs(held) || +x.sz); if (z > 0 && z < Infinity) o.push([x.coin, side, +x.triggerPx, z, /^Take/.test(x.orderType) ? 'tp' : 'sl', /above/.test(x.triggerCondition) ? 1 : -1, x.oid, 0]); }
      // An order can stay listed although its condition is met: from 2 minutes after that was first seen it is neither shown nor asked about.
      for (const x of o) if (passed(x, a.oat)) x[7] = old?.find(y => y[6] === x[6])?.[7] || a.oat;
      a.o = o.length ? o.slice(0, 200) : null; a.on = o.length ? 0 : (a.on || 0) + 1;
      // Stops of 100,000 dollars or more that went although the price never came: withdrawn or moved. Without them a study would only know the ones that were hit.
      if (old) { const left = new Set(o.map(x => x[6])); for (const x of old) if (x[2] * x[3] >= BIG && !left.has(x[6]) && !(was && was.has(x[6]))) note({ t: a.oat, u, c: x[0], order: x[4], price: x[2], size: x[3], removed: 1, seen: before }); }
      if (was && old) { const left = new Set(o.map(x => x[6])); const l = old.filter(x => was.has(x[6]) && !left.has(x[6])).sort((x, y) => y[2] * y[3] - x[2] * x[3]); const had = new Set(old.map(x => x[6])), fresh = o.filter(x => !had.has(x[6])), group = []; for (const x of l) await fate(u, x, group, !!hit?.has(x[6]) || passed(x, before)); if (group.length) settle(group, fresh); }
    } catch { stat.failed++; a.ohit = hit; a.oat = before; a.owait = Date.now() + 15000; } // as if it had not been asked: nothing the price reached is forgotten
  }
  // Holders of 100,000 dollars or more in an hour that ended at t (hl.cjs): asked within 20 minutes unless they were asked since.
  function seen(users, t) {
    let n = 0; const now = Date.now(); for (const [u, dex, v] of users) { const k = (u + (dex ? '@' + dex : '')).toLowerCase(), a = accounts.get(k), soon = Math.random() * 20 * MIN; if (!a) { add(k, v, soon); if (accounts.has(k)) n++; } else if (a.at && a.at < t && !size(a)) { a.hot = 1; a.due = Math.min(a.due, now + soon); } } return n;
  }
  let turn = [], turnAt = 0, idleAt = 0, lowAt = 0; const lows = []; // questions of traders.cjs, one every 12 s at most
  const reach = new Set(); let atOnce = 0; // accounts with an order whose price is reached
  function work() {
    const now = Date.now(); if (now < pause) return; points = Math.min(POINTS / 6, points + (POINTS - ORDERS - spare) / 60 / 4); orderPoints = Math.min(80, orderPoints + (ORDERS + spare) / 60 / 4);
    if (now - turnAt > 2000) { // who is due: price reached first, then the closest to it, then the longest overdue
      turnAt = now; turn = queue(now);
    }
    if (!turn.length && points > POINTS / 12 && now - idleAt > 1000) { // nothing is due: the largest positions that were asked longest ago
      idleAt = now; const l = []; for (const [u, a] of accounts) if (a.p && now - a.at > 2 * MIN && size(a) >= BIG) l.push([0, a.at, u, a]); l.sort((x, y) => x[1] - y[1]); turn = l.slice(0, 12);
    }
    // Those whose price is reached need no points saved up, only room in the last minute; everyone else waits for doubts().
    while (busy < 12 && turn.length && room60(2, turn[0][3].hit ? 1 : 3) && (turn[0][3].hit || points >= 2 && !looking && !doubt.length)) { const [, , u, a] = turn.shift(); points -= 2; busy++; ask(u, a).catch(e => { stat.issue = e.message; }).finally(() => { busy--; }); }
    // Orders the price has reached wait for nobody: however many liquidations are being looked up, two accounts at a time get their turn.
    if (atOnce < 2 && now >= pause) for (const u of reach) { const a = accounts.get(u); if (!a?.ohit || !a.o) { reach.delete(u); continue; } if (now - Math.max(a.oat, a.osee || 0) <= 4000 || now <= (a.owait || 0)) continue; reach.delete(u); atOnce++; byNumber(u, a).catch(e => { stat.issue = e.message; }).finally(() => { atOnce--; if (a.ohit) reach.add(u); }); if (atOnce >= 2) break; }
    if (looking || doubt.length) return;
    if ((orderPoints >= 20 || points >= 40) && busy < 14 && room60(20)) {
      let best;
      if (orderPoints < 20) return; if (lows.length && now - lowAt >= 11500) { lowAt = now; orderPoints -= 20; const [body, ok, no] = lows.shift(); busy++; post(body).then(ok, no).finally(() => { busy--; }); return; }
      best = (++nth % 4 ? null : nextOrders(now, 1)) || nextOrders(now);
      if (best) { orderPoints -= 20; busy++; askOrders(...best).finally(() => { busy--; }); }
    }
  }
  function reached() { // positions whose liquidation price has been passed are asked at once
    const now = Date.now(); for (const [u, a] of accounts) { const last = Math.max(a.oat, a.osee || 0); if (a.o && !a.ohit && now - last > (a.o.some(x => !stale(x) && passed(x, a.oat)) ? a.odull || 0 : Infinity)) { a.ohit = new Set(a.o.filter(x => passed(x, a.oat)).map(x => x[6])); reach.add(u); a.odull = Math.min(10 * MIN, (now - last < 2 * MIN ? a.odull || 0 : 0) * 2 + 15000); }
      if (!a.p || a.hit || now - a.at < 3000 || now < (a.quiet || 0)) continue; let v = 0; for (const c in a.p) if (crossed(c, a.p[c], a.at)) v = Math.max(v, usd(c, a.p[c])); if (v) { a.hit = v; a.due = Math.min(a.due, now); turnAt = 0; } }
  }
  // The leaderboard is a 30 MB file, so it is read in pieces and never held as a whole.
  async function leaderboard() {
    const r = await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw Error('HTTP ' + r.status);
    const re = /"ethAddress":\s*"(0x[0-9a-fA-F]{40})",\s*"accountValue":\s*"([\d.]+)"/g, text = new TextDecoder(); let rest = '', n = 0;
    for await (const part of r.body) { rest += text.decode(part, { stream: true }); let m, end = 0; re.lastIndex = 0; while ((m = re.exec(rest))) { end = re.lastIndex; if (+m[2] >= 3000) { add(m[1], +m[2]); n++; if (+m[2] >= BIG) add(m[1] + '@xyz', +m[2], (30 + Math.random() * 180) * MIN); } } rest = rest.slice(Math.max(end, rest.length - 200)); }
    if (!n) throw Error('leaderboard unreadable'); return n;
  }
  async function daily() { for (; ;) { let next = 24 * 60 * MIN; try { stat.board = await leaderboard(); } catch (e) { stat.issue = 'leaderboard ' + e.message; log('Hyperliquid leaderboard:', e.message); next = 10 * MIN; } await new Promise(r => setTimeout(r, next)); } }
  let coins = [], midAt = 0;
  async function market() { try { const [[m, x], [sm, sx]] = [await post({ type: 'metaAndAssetCtxs' }), await post({ type: 'metaAndAssetCtxs', dex: 'xyz' })]; m.universe.push(...sm.universe); x.push(...sx); m.universe.forEach((a, i) => { lev[a.name] = +a.maxLeverage || 0; oi[a.name] = +x[i].openInterest; if (!mids[a.name]) mids[a.name] = +x[i].markPx; }); points -= 40; const l = m.universe.filter(a => !a.isDelisted).map(a => a.name); if (l.length && J(l) !== J(coins)) { coins = l; feed(); } /* a new coin is subscribed too */ } catch (e) { stat.issue = 'market ' + e.message; if (!coins.length) setTimeout(market, 15000); } }
  function feed() {
    connect('f:hyper-all', 'Hyperliquid', { url: 'wss://api.hyperliquid.xyz/ws', pace: 40, stale: 30000, alive: q => q.channel === 'allMids' || q.channel === 'trades', subs: () => [J({ method: 'subscribe', subscription: { type: 'allMids' } }), J({ method: 'subscribe', subscription: { type: 'allMids', dex: 'xyz' } }), ...['BTC', 'ETH'].map(coin => J({ method: 'subscribe', subscription: { type: 'activeAssetCtx', coin } })), ...coins.map(coin => J({ method: 'subscribe', subscription: { type: 'trades', coin } }))], ping: () => J({ method: 'ping' }),
      handle(q) {
        if (q.channel === 'allMids') { midAt = Date.now(); const m = q.data?.mids || {}; for (const c of coins) if (m[c]) move(c, mids[c] = +m[c]); }
        else if (q.channel === 'activeAssetCtx') { const x = q.data?.ctx; if (+x?.markPx > 0) marks[q.data.coin] = { mark: +x.markPx, oracle: +x.oraclePx || null, oi: +x.openInterest || null, at: Date.now() }; if (+x?.markPx > 0 && mids[q.data.coin]) move(q.data.coin, +x.markPx); } // the price that liquidations and stops follow
        else if (q.channel === 'trades') for (const t of q.data || []) { const stock = t.coin.startsWith('xyz:'); if (!stock) api.tap(t); if (mids[t.coin] && Math.abs(t.px / mids[t.coin] - 1) < .05) move(t.coin, +t.px); const n = t.users || [], me = t.side === 'B' ? 0 : 1, key = n[me] && (stock ? n[me] + '@xyz' : n[me]), z0 = key && accounts.get(key)?.p?.[t.coin]?.[0]; if (z0 && (z0 > 0) === (me === 1)) sweep(key, t.coin, +t.sz, +t.px); if (t.px * t.sz >= 500) for (let i = 0; i < (t.users || []).length; i++) { const u = t.users[i], k = stock ? u + '@xyz' : u, a = accounts.get(k); /* users: buyer, seller; side: who took */ if (a) traded(a, t.px * t.sz, t.coin, i === 0 && t.side === 'B' ? 1 : i === 1 && t.side === 'A' ? -1 : 0); else add(k, 0, stock ? -9 * MIN : 0); } }
      } });
  }
  // --- kept on disk ---
  const file = path.join(dir, 'accounts.jsonl'), dayFile = () => path.join(dir, new Date().toISOString().slice(0, 10) + '.jsonl');
  async function flush() {
    if (writing || !lines.length) return; writing = true; const l = lines; lines = [];
    try { const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); await fs.promises.appendFile(dayFile(), l.join('\n') + '\n'); } catch (e) { stat.issue = e.message; } writing = false;
  }
  const text = function* () { let s = ''; for (const [u, a] of accounts) { s += J([u, a.v, a.at, a.due, a.n, a.p, a.o, a.oat, a.on || 0]) + '\n'; if (s.length > 65536) { yield s; s = ''; } } if (s) yield s; };
  async function save() { if (saving) return; saving = true; try { await pipeline(text(), fs.createWriteStream(file + '.new')); await fs.promises.rename(file + '.new', file); } catch (e) { stat.issue = 'save ' + e.message; } saving = false; }
  function restore() {
    let t; try { t = fs.readFileSync(file, 'utf8'); } catch { return; } const now = Date.now(); let k = 0;
    for (const s of t.split('\n')) { if (!s) continue; try { const [u, v, at, due, n, p, o, oat, on = 0] = JSON.parse(s); const good = !o || o.every(x => x.length > 6); accounts.set(u, { v: v === BIG && u.endsWith('@xyz') ? 0 : v, at, due: Math.max(due, now + (k++ % 300) * 100), n, p, o: good ? o : null, oat: good ? oat : 0, on }); } catch { /* a torn last line */ } }
  }
  async function pack() { try { const now = path.basename(dayFile()); for (const f of await fs.promises.readdir(dir)) if (/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) && f < now) { const a = path.join(dir, f); await pipeline(fs.createReadStream(a), zlib.createGzip(), fs.createWriteStream(a + '.gz.new')); await fs.promises.rename(a + '.gz.new', a + '.gz'); await fs.promises.unlink(a); } } catch (e) { stat.issue = 'pack ' + e.message; } }
  // --- answers ---
  function cover(c) { let l = 0, s = 0, n = 0; for (const [, a] of accounts) { const p = a.p?.[c]; if (!p) continue; n++; if (p[0] > 0) l += p[0]; else s -= p[0]; } const o = oi[c]; return { n, long: o ? +(100 * l / o).toFixed(1) : null, short: o ? +(100 * s / o).toFixed(1) : null }; }
  // [step, long, short, passed and not answered yet] and [step, stops, take profits, passed]: thousands of dollars per step of 0.05% of price, price = exp(step / 2000). The steps
  // are fixed, so a level stays where it is when the price moves. Within 25% of the price; no addresses leave the server.
  function levels(c) {
    const px = mids[c]; if (!px) return null; const at = Math.log(px) * 2000, liq = new Map(), st = new Map(), put = (m, price, i, v) => { const k = Math.round(Math.log(price) * 2000); if (Math.abs(k - at) > 500) return; let r = m.get(k); if (!r) m.set(k, r = [0, 0, 0]); r[i] += v / 1000; };
    for (const [, a] of accounts) {
      const p = a.p?.[c]; const over = p && crossed(c, p, a.at); if (p && p[2] > 0 && !(over && a.dull > 2 * MIN)) put(liq, p[2], over ? 2 : p[0] > 0 ? 0 : 1, Math.abs(p[0]) * p[2]);
      for (const o of a.o || []) if (o[0] === c && !stale(o)) put(st, o[2], passed(o, a.oat) ? 2 : o[4] === 'sl' ? 0 : 1, o[2] * o[3]);
    }
    const out = m => [...m].filter(([, r]) => r[0] + r[1] + r[2] >= 1).sort((x, y) => x[0] - y[0]).map(([k, r]) => [k, ...r.map(Math.round)]);
    return { px, cover: cover(c), liq: out(liq), stops: out(st), done: lately(c) };
  }
  function lately(c) { const l = done[c], from = Date.now() - 10 * MIN, m = new Map(); if (!l) return []; while (l.length && l[0][0] < from) l.shift(); for (const [t, k, kind, v, was] of l) { const q = m.get(k + kind); if (q) { q[0] = t; q[3] += v; q[4] += was; } else m.set(k + kind, [t, k, kind, v, was]); } return [...m.values()].map(q => [q[0], q[1], q[2], Math.max(1, Math.round(q[3] / 1000)), ...('rujJ'.includes(q[2]) ? [q[4] > q[3] * (1 + 1e-9) ? Math.max(1, Math.min(99, Math.round(100 * q[3] / q[4]))) : 100] : [])]).sort((a, b) => b[3] - a[3]).slice(0, 80); }
  // Minutes since the positions of a coin, and its stops, were last asked: [median, 90%, median, 90%].
  function ages(c) { const now = Date.now(), p = [], o = []; for (const [, a] of accounts) { if (a.p?.[c]) p.push(now - a.at); if (a.o && a.o.some(x => x[0] === c)) o.push(now - a.oat); } const m = (l, q) => l.length ? +(l[Math.floor(l.length * q)] / MIN).toFixed(1) : null; for (const l of [p, o]) l.sort((x, y) => x - y); return [m(p, .5), m(p, .9), m(o, .5), m(o, .9)]; }
  const cache = new Map();
  // Something was found out: who looks at this coin gets the whole picture again, at once, at most once a second. It is the same message as
  // the answer to a question, so nothing can be counted twice or overtaken by an older one.
  let lastNews = 0; setInterval(() => { if (!news.size || Date.now() - lastNews < 1000) return; lastNews = Date.now(); for (const ws of api.clients?.() || []) for (const [c, q] of ws.whales || []) { if (Date.now() - q.t > 40000) ws.whales.delete(c); else if (news.has(c)) { const r = cache.get(c); if (r && r.t < lastNews) cache.delete(c); answer(ws, q); } } news.clear(); }, 200).unref?.();
  function answer(ws, q) { const s = q.s, c = q.x ? 'xyz:' + (ALIAS[s] || s) : s; let r = cache.get(c); if (!r || Date.now() - r.t > 1500) { r = { t: Date.now(), d: { k: 'whales', s, ...(levels(c) || { none: true }) } }; if (cache.size > 60) cache.clear(); cache.set(c, r); }
    // Pages up to V117 have no word for orders that were withdrawn, those up to V109 none for n, those up to V104 none for r, u and v: they do not get them.
    const k = q.v >= 4 ? 'all' : q.v === 3 ? 'text' : q.v === 2 ? 'mid' : 'early'; r[k] ||= J(k === 'all' || !r.d.done ? r.d : { ...r.d, done: r.d.done.filter(x => !({ text: '', mid: 'n', early: 'nruv' }[k] + 'whjkWHJK').includes(x[2])) }); if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(r[k]); return c; }
  // For traders.cjs: a question out of the budget for orders, once there is room and nothing urgent waits.
const low = body => new Promise((ok, no) => { lows.push([body, ok, no]); });
  // The largest position of an account: [coin, long or short, dollars].
  function holding(u) { let best = null; for (const k of [u, u + '@xyz']) { const p = accounts.get(k)?.p; for (const c in p) { const v = usd(c, p[c]); if (!best || v > best[2]) best = [c, p[c][0] > 0 ? 1 : 0, Math.round(v)]; } } return best; }
  return {
    low, ask: post, holding, ages, note, // ask: at once, counted in the minute like all the others
    // Was the account known before the time t? Its own liquidation puts it on the list. b is not kept over a restart: then it counts as known.
    knows: (u, c, t = 0) => { const a = accounts.get(c.startsWith('xyz:') ? u + '@xyz' : u); return !!a && !(t && a.b > t - 2000); },
    // Why a liquidation of a known account was not seen: price (the position was known, its price never seen there), old (not asked since),
    // position (asked before and after, the position was not known or smaller).
    why: (u, c, t) => { const k = c.startsWith('xyz:') ? u + '@xyz' : u, a = accounts.get(k); return missed.some(x => x[0] === k && x[1] === c && t >= x[2] - 3000 && t <= x[3]) ? 'price' : !a || a.at < t ? 'old' : 'position'; },
    seen, levels, mark: c => marks[c], parts: () => ({ accounts: accounts.size, slots: [...track.values()].reduce((a, t) => a + t.n, 0), done: Object.values(done).reduce((a, l) => a + l.length, 0), lines: lines.length, spent: spent.length, told: told.size, cache: cache.size }),
    start() { try { fs.mkdirSync(dir, { recursive: true }); restore(); note({ t: Date.now(), start: api.version ?? null }); } catch (e) { log('Hyperliquid accounts:', e.message); } market(); setInterval(market, 5 * MIN); setTimeout(daily, accounts.size > 5000 ? 30 * MIN : 5000); setInterval(work, 250); setInterval(tidy, 60 * MIN); setInterval(reached, 1000); setInterval(flush, 5000); setInterval(save, 5 * MIN); pack(); setInterval(pack, 60 * MIN); },
    stop() { try { if (lines.length) fs.appendFileSync(dayFile(), lines.join('\n') + '\n'); const h = fs.openSync(file + '.new', 'w'); for (const s of text()) fs.writeSync(h, s); fs.closeSync(h); fs.renameSync(file + '.new', file); } catch { /* the last regular save stays */ } },
    message(ws, q) { if (q.op !== 'whales') return false; const e = { s: String(q.s || '').slice(0, 20), x: q.x, v: q.v, t: Date.now() }, c = answer(ws, e); (ws.whales ||= new Map()).set(c, e); if (ws.whales.size > 4) ws.whales.delete(ws.whales.keys().next().value); return true; },
    // need: questions a minute that the rules above add up to, of `can`; late: how many large positions are more than ten minutes overdue, worstMinutes: the longest since one was asked
    status() { let held = 0, big = 0, stops = 0, never = 0, late = 0, worst = 0; const now = Date.now(), need = { close: 0, large: 0, small: 0, empty: 0 }, line = { close: 0, large: 0, small: 0, never: 0, empty: 0 }, stopsOf = { with: 0, withLate: 0, others: 0, othersLate: 0, othersNever: 0, can: (ORDERS + spare) / 20 }; for (const [, a] of accounts) { if (!a.at) never++; const s = a.p ? size(a) : 0;
      const r = a.p ? near(a) < .1 && s >= 1000 ? 'close' : s >= BIG ? 'large' : s >= 1000 ? 'small' : 'empty' : 'never', w = a.p ? wait(a) : 0; if (a.o && s >= 1000 || s >= 5e5) { const k = a.o ? 'with' : 'others'; stopsOf[k]++; if (!a.oat) stopsOf.othersNever++; if (now - a.oat > orderWait({ o: a.o }) * 1.25) stopsOf[k + 'Late']++; } if (a.p) need[r] += MIN / w; if (a.due < now) line[r]++; const over = now - a.at - w * 1.1; if ((r === 'large' || r === 'close' && s >= BIG) && over > 10 * MIN) { late++; worst = Math.max(worst, now - a.at); } if (s >= 1000) held++; if (s >= BIG) big++; if (a.o) stops++; } for (const k in need) need[k] = Math.round(need[k]); return { can: Math.round((POINTS - ORDERS) / 2), spent: Math.round(spentNow()), priceAge: midAt ? Math.round((now - midAt) / 1000) : null, toCheck: doubt.length + looking, stopsOf, need, line, late, worstMinutes: Math.round(worst / MIN), accounts: accounts.size, never, holding: held, over100K: big, withStops: stops, cover: Object.fromEntries(['BTC', 'ETH', 'SOL', 'HYPE', 'xyz:ANT', 'xyz:NVDA', 'xyz:GOLD', 'xyz:MU', 'xyz:SNDK'].map(c => [c, cover(c)])), ...stat }; },
  };
};
module.exports.baseOf = baseOf;
