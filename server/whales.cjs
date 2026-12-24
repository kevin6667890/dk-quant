'use strict';
// Positions, liquidation prices and stop orders on Hyperliquid, whose accounts are public. There is no market-wide list: each
// account is asked by itself. Addresses come from the leaderboard and from the two sides of every trade; whoever is close to
// being liquidated is asked most often. Kept in whales/: accounts.jsonl (state, so that a restart goes on) and one file per UTC
// day with the changes of larger positions: [time, account, coin, size, entry, liquidation price] and events {t, u, c, ...}.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises');
const J = JSON.stringify, URL_ = 'https://api.hyperliquid.xyz/info', MIN = 60000;
// Hyperliquid allows 1200 points a minute per address. A position costs 2, an account's orders 20.
const POINTS = 900, ORDERS = 220, MAX = 40000, BIG = 1e5, KEEP = 1e4, MIN_FREE = 3e9;

// api: { connect, tap(coin, trade), log, dir }
module.exports = function createWhales(api) {
  const { connect, log, dir } = api, accounts = new Map(), mids = {}, oi = {};
  const stat = { asked: 0, failed: 0, limited: 0, gone: 0, confirmed: 0, triggered: 0, confirmedUSD: 0, issue: '' };
  // What happened lately at a level: [time, step, kind (s stop, p take profit, l liquidation), thousands of dollars] per coin
  const done = {}, tell = (c, price, kind, v) => { if (v < 5e4) return; const l = done[c] ||= []; l.push([Date.now(), Math.round(Math.log(price) * 2000), kind, Math.round(v / 1000)]); if (l.length > 200) l.shift(); };
  let pause = 0, points = 0, orderPoints = 0, busy = 0, lines = [], writing = false, saving = false, sent = 0;
  const post = async body => {
    sent++; const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(body), signal: AbortSignal.timeout(12000) });
    if (r.status === 429) { stat.limited++; pause = Date.now() + 60000; } if (!r.ok) { await r.body?.cancel(); throw Error('HTTP ' + r.status); } return r.json();
  };
  // An account: v value on the leaderboard, at last answer, due next question, p { coin: [size, entry, liquidation, first seen] }, o [orders], oat
  function add(u, v = 0) {
    u = u.toLowerCase(); const a = accounts.get(u); if (a) { if (v) a.v = v; return; }
    if (accounts.size >= MAX) return; accounts.set(u, { v, at: 0, due: Date.now() + (v >= BIG ? 0 : v >= 1e4 ? 5 * MIN : v ? 60 * MIN : 10 * MIN), p: null, o: null, oat: 0, n: 0 });
  }
  const usd = (c, p) => Math.abs(p[0]) * (mids[c] || p[1]);
  // How far the nearest liquidation of any position worth showing is, as a share of the price.
  function near(a) { let d = 9; for (const c in a.p) { const p = a.p[c]; if (p[2] > 0 && mids[c] && usd(c, p) >= 2.5e4) d = Math.min(d, Math.abs(p[2] / mids[c] - 1)); } return d; }
  const size = a => { let s = 0; for (const c in a.p) s += usd(c, a.p[c]); return s; };
  function wait(a) { const s = size(a); if (s < 1000) return a.n > 3 ? 12 * 60 * MIN : 3 * 60 * MIN; const d = near(a); if (d < .03) return s >= BIG ? MIN : 4 * MIN; if (d < .1) return s >= BIG ? 5 * MIN : 15 * MIN; return s >= BIG ? 25 * MIN : 90 * MIN; }
  const note = x => { lines.push(J(x)); if (lines.length > 50000) lines = lines.slice(-50000); };
  async function ask(u, a) {
    const hit = a.hit; a.due = Date.now() + 10 * MIN; let d;
    try { d = await post({ type: 'clearinghouseState', user: u }); } catch (e) { stat.failed++; stat.issue = e.message; a.due = Date.now() + (e.message === 'HTTP 422' ? 24 * 60 : 2) * MIN; return; }
    const now = Date.now(), old = a.p || {}, p = {}; stat.asked++;
    for (const x of d.assetPositions || []) { const q = x.position, z = +q.szi; if (!z) continue; const c = q.coin, row = [z, +q.entryPx, +q.liquidationPx || 0, old[c]?.[3] || now, old[c]?.[4] || 0]; if (Math.abs(z) * (mids[c] || +q.entryPx) >= 1000) p[c] = row; }
    for (const c in p) { const x = p[c], w = old[c]; if (usd(c, x) < BIG || now - x[4] < 10 * MIN) continue; if (!w || Math.abs(x[0] / w[0] - 1) > .02 || Math.abs((x[2] || 1) / (w[2] || 1) - 1) > .003 || !x[4]) { x[4] = now; note([now, u, c, x[0], x[1], x[2]]); } }
    a.p = p; a.at = now; a.hit = 0; a.n = Object.keys(p).length ? 0 : a.n + 1;
    for (const c in old) if (old[c][4] && !p[c]) note([now, u, c, 0, 0, 0]);
    a.due = now + wait(a) * (.9 + Math.random() * .2);
    if (hit) { const c = hit.c, w = hit.p, left = p[c] ? p[c][0] / w[0] : 0; if (left < .9) { stat.gone++; note({ t: now, u, c, hit: hit.t, price: hit.px, was: w.slice(0, 3), left: +Math.max(0, left).toFixed(3) }); if (Math.abs(w[0]) * w[2] >= 2.5e4) verify(u, c, hit.t, w[2]); } }
  }
  // The price went through a liquidation price and the position is gone: were its fills liquidations?
  async function verify(u, c, t, level) {
    if (orderPoints < 20 && points < 40) return; points -= 20;
    try {
      const l = await post({ type: 'userFillsByTime', user: u, startTime: t - 5 * MIN }); let n = 0, sum = 0;
      for (const f of l) if (f.coin === c && f.liquidation && f.liquidation.liquidatedUser?.toLowerCase() === u) { n++; sum += f.px * f.sz; }
      if (n) { stat.confirmed++; stat.confirmedUSD = Math.round(stat.confirmedUSD + sum); tell(c, level, 'l', sum); note({ t: Date.now(), u, c, liquidated: Math.round(sum), fills: n }); }
    } catch { stat.failed++; }
  }
  const passed = o => { const m = mids[o[0]]; return m && (o[5] > 0 ? m >= o[2] : m <= o[2]); };
  async function askOrders(u, a) {
    const old = a.o, was = a.ohit; a.oat = Date.now(); a.ohit = 0; try {
      const l = await post({ type: 'frontendOpenOrders', user: u }), o = [];
      // Only orders that close a position: others open one when the price gets there (6 of 34 in a sample). Size 0 is the whole position.
      for (const x of l) if (x.isTrigger && +x.triggerPx > 0) { const held = a.p?.[x.coin]?.[0] || 0, side = x.side === 'B' ? 1 : -1; if (!x.reduceOnly && !(held * side < 0)) continue; const z = Math.min(+x.sz || Infinity, Math.abs(held) || +x.sz); if (z > 0 && z < Infinity) o.push([x.coin, side, +x.triggerPx, z, /^Take/.test(x.orderType) ? 'tp' : 'sl', /above/.test(x.triggerCondition) ? 1 : -1, x.oid]); }
      a.o = o.length ? o.slice(0, 200) : null;
      if (was && old) { const left = new Set(o.map(x => x[6])); for (const x of old) if (was.has(x[6]) && !left.has(x[6])) { stat.triggered++; tell(x[0], x[2], x[4] === 'sl' ? 's' : 'p', x[2] * x[3]); note({ t: a.oat, u, c: x[0], order: x[4], price: x[2], size: x[3], triggered: 1 }); } }
    } catch { stat.failed++; }
  }
  let turn = [], turnAt = 0, idleAt = 0;
  function work() {
    const now = Date.now(); if (now < pause) return; points = Math.min(POINTS / 6, points + (POINTS - ORDERS) / 60 / 4); orderPoints = Math.min(80, orderPoints + ORDERS / 60 / 4);
    if (now - turnAt > 2000) { // who is due: price reached first, then the closest to it, then the longest overdue
      turnAt = now; turn = []; for (const [u, a] of accounts) if (a.due <= now) turn.push([a.hit ? -1 : a.p ? near(a) < .03 ? 0 : near(a) < .1 ? 1 : 3 : a.v >= BIG ? 2 : 4, a.due, u, a]);
      stat.waiting = turn.length; turn.sort((x, y) => x[0] - y[0] || x[1] - y[1]); turn.length = Math.min(turn.length, 60);
    }
    if (!turn.length && points > POINTS / 12 && now - idleAt > 1000) { // nothing is due: the largest positions that were asked longest ago
      idleAt = now; const l = []; for (const [u, a] of accounts) if (a.p && now - a.at > 2 * MIN && size(a) >= BIG) l.push([0, a.at, u, a]); l.sort((x, y) => x[1] - y[1]); turn = l.slice(0, 12);
    }
    while (points >= 2 && busy < 12 && turn.length) { const [, , u, a] = turn.shift(); points -= 2; busy++; ask(u, a).catch(e => { stat.issue = e.message; }).finally(() => { busy--; }); }
    if ((orderPoints >= 20 || points >= 40) && busy < 14) { // a stop whose price was passed goes first, also out of the other budget
      let best = null, top = 0; for (const e of accounts) if (e[1].ohit && now - e[1].oat > 4000) { best = e; break; }
      if (best) { if (orderPoints >= 20) orderPoints -= 20; else points -= 20; busy++; askOrders(...best).finally(() => { busy--; }); return; }
      if (orderPoints < 20) return; for (const [u, a] of accounts) if (a.p && now - a.oat > 30 * MIN) { const s = size(a); if (s >= 5e5) { const r = Math.min(s, 2e7) * Math.min(20, (now - a.oat) / (30 * MIN)); if (r > top) { top = r; best = [u, a]; } } }
      if (best) { orderPoints -= 20; busy++; askOrders(...best).finally(() => { busy--; }); }
    }
  }
  function reached() { // positions whose liquidation price has been passed are asked at once
    const now = Date.now(); for (const [, a] of accounts) { if (a.o && !a.ohit && now - a.oat > (a.o.some(passed) ? a.odull || 0 : Infinity)) { a.ohit = new Set(a.o.filter(passed).map(x => x[6])); a.odull = Math.min(10 * MIN, (now - a.oat < 2 * MIN ? a.odull || 0 : 0) * 2 + 15000); }
     if (a.p && !(a.hit && now - a.hit.t < 5 * MIN) && now - a.at > 5000) for (const c in a.p) { const p = a.p[c], m = mids[c]; if (p[2] > 0 && m && (p[0] > 0 ? m <= p[2] : m >= p[2]) && usd(c, p) >= 1e4) { a.hit = { t: now, c, p, px: m }; a.due = 0; turnAt = 0; break; } } }
  }
  // The leaderboard is a 30 MB file, so it is read in pieces and never held as a whole.
  async function leaderboard() {
    const r = await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw Error('HTTP ' + r.status);
    const re = /"ethAddress":\s*"(0x[0-9a-fA-F]{40})",\s*"accountValue":\s*"([\d.]+)"/g, text = new TextDecoder(); let rest = '', n = 0;
    for await (const part of r.body) { rest += text.decode(part, { stream: true }); let m, end = 0; re.lastIndex = 0; while ((m = re.exec(rest))) { end = re.lastIndex; if (+m[2] >= 3000) { add(m[1], +m[2]); n++; } } rest = rest.slice(Math.max(end, rest.length - 200)); }
    if (!n) throw Error('leaderboard unreadable'); return n;
  }
  async function daily() { for (; ;) { let next = 24 * 60 * MIN; try { stat.board = await leaderboard(); } catch (e) { stat.issue = 'leaderboard ' + e.message; log('Hyperliquid leaderboard:', e.message); next = 10 * MIN; } await new Promise(r => setTimeout(r, next)); } }
  let coins = [];
  async function market() { try { const [m, x] = await post({ type: 'metaAndAssetCtxs' }); m.universe.forEach((a, i) => { oi[a.name] = +x[i].openInterest; if (!mids[a.name]) mids[a.name] = +x[i].markPx; }); points -= 20; const l = m.universe.filter(a => !a.isDelisted).map(a => a.name); if (!coins.length) { coins = l; feed(); } } catch (e) { stat.issue = 'market ' + e.message; if (!coins.length) setTimeout(market, 15000); } }
  function feed() {
    connect('f:hyper-all', 'Hyperliquid', { url: 'wss://api.hyperliquid.xyz/ws', pace: 40, subs: () => [J({ method: 'subscribe', subscription: { type: 'allMids' } }), ...coins.map(coin => J({ method: 'subscribe', subscription: { type: 'trades', coin } }))], ping: () => J({ method: 'ping' }),
      handle(q) {
        if (q.channel === 'allMids') { const m = q.data?.mids || {}; for (const c of coins) if (m[c]) mids[c] = +m[c]; }
        else if (q.channel === 'trades') for (const t of q.data || []) { api.tap(t); if (t.px * t.sz >= 500) for (const u of t.users || []) if (!accounts.has(u)) add(u); }
      } });
  }
  // --- kept on disk ---
  const file = path.join(dir, 'accounts.jsonl'), dayFile = () => path.join(dir, new Date().toISOString().slice(0, 10) + '.jsonl');
  async function flush() {
    if (writing || !lines.length) return; writing = true; const l = lines; lines = [];
    try { const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); await fs.promises.appendFile(dayFile(), l.join('\n') + '\n'); } catch (e) { stat.issue = e.message; } writing = false;
  }
  const text = function* () { let s = ''; for (const [u, a] of accounts) { s += J([u, a.v, a.at, a.due, a.n, a.p, a.o, a.oat]) + '\n'; if (s.length > 65536) { yield s; s = ''; } } if (s) yield s; };
  async function save() { if (saving) return; saving = true; try { await pipeline(text(), fs.createWriteStream(file + '.new')); await fs.promises.rename(file + '.new', file); } catch (e) { stat.issue = 'save ' + e.message; } saving = false; }
  function restore() {
    let t; try { t = fs.readFileSync(file, 'utf8'); } catch { return; } const now = Date.now(); let k = 0;
    for (const s of t.split('\n')) { if (!s) continue; try { const [u, v, at, due, n, p, o, oat] = JSON.parse(s); const good = !o || o.every(x => x.length > 6); accounts.set(u, { v, at, due: Math.max(due, now + (k++ % 300) * 100), n, p, o: good ? o : null, oat: good ? oat : 0 }); } catch { /* a torn last line */ } }
  }
  async function pack() { try { const now = path.basename(dayFile()); for (const f of await fs.promises.readdir(dir)) if (/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) && f < now) { const a = path.join(dir, f); await pipeline(fs.createReadStream(a), zlib.createGzip(), fs.createWriteStream(a + '.gz.new')); await fs.promises.rename(a + '.gz.new', a + '.gz'); await fs.promises.unlink(a); } } catch (e) { stat.issue = 'pack ' + e.message; } }
  // --- answers ---
  function cover(c) { let l = 0, s = 0, n = 0; for (const [, a] of accounts) { const p = a.p?.[c]; if (!p) continue; n++; if (p[0] > 0) l += p[0]; else s -= p[0]; } const o = oi[c]; return { n, long: o ? +(100 * l / o).toFixed(1) : null, short: o ? +(100 * s / o).toFixed(1) : null }; }
  // [step, long, short] and [step, stops, take profits]: thousands of dollars per step of 0.05% of price, price = exp(step / 2000). The steps
  // are fixed, so a level stays where it is when the price moves. Within 25% of the price; no addresses leave the server.
  function levels(c) {
    const px = mids[c]; if (!px) return null; const at = Math.log(px) * 2000, liq = new Map(), st = new Map(), put = (m, price, i, v) => { const k = Math.round(Math.log(price) * 2000); if (Math.abs(k - at) > 500) return; let r = m.get(k); if (!r) m.set(k, r = [0, 0]); r[i] += v / 1000; };
    for (const [, a] of accounts) {
      const p = a.p?.[c]; if (p && p[2] > 0 && (p[0] > 0 ? p[2] < px : p[2] > px)) put(liq, p[2], p[0] > 0 ? 0 : 1, Math.abs(p[0]) * p[2]);
      for (const o of a.o || []) if (o[0] === c) put(st, o[2], o[4] === 'sl' ? 0 : 1, o[2] * o[3]);
    }
    const out = m => [...m].filter(([, r]) => r[0] + r[1] >= 1).sort((x, y) => x[0] - y[0]).map(([k, r]) => [k, ...r.map(Math.round)]);
    return { px, cover: cover(c), liq: out(liq), stops: out(st), done: (done[c] || []).filter(x => Date.now() - x[0] < 10 * MIN).slice(-40) };
  }
  const cache = new Map();
  return {
    start() { try { fs.mkdirSync(dir, { recursive: true }); restore(); } catch (e) { log('Hyperliquid accounts:', e.message); } market(); setInterval(market, 5 * MIN); setTimeout(daily, accounts.size > 5000 ? 30 * MIN : 5000); setInterval(work, 250); setInterval(reached, 2000); setInterval(flush, 5000); setInterval(save, 5 * MIN); pack(); setInterval(pack, 60 * MIN); },
    stop() { try { if (lines.length) fs.appendFileSync(dayFile(), lines.join('\n') + '\n'); const h = fs.openSync(file + '.new', 'w'); for (const s of text()) fs.writeSync(h, s); fs.closeSync(h); fs.renameSync(file + '.new', file); } catch { /* the last regular save stays */ } },
    message(ws, q) { if (q.op !== 'whales') return false; const c = String(q.s || '').slice(0, 20); let r = cache.get(c); if (!r || Date.now() - r.t > 3000) { r = { t: Date.now(), text: J({ k: 'whales', s: c, ...(levels(c) || { none: true }) }) }; if (cache.size > 60) cache.clear(); cache.set(c, r); } if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(r.text); return true; },
    status() { let held = 0, big = 0, stops = 0, never = 0; for (const [, a] of accounts) { if (!a.at) never++; const s = a.p ? size(a) : 0; if (s >= 1000) held++; if (s >= BIG) big++; if (a.o) stops++; } return { accounts: accounts.size, never, holding: held, over100K: big, withStops: stops, cover: Object.fromEntries(['BTC', 'ETH', 'SOL', 'HYPE'].map(c => [c, cover(c)])), ...stat }; },
  };
};
