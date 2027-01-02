'use strict';
if (!process.env.DK_BACK) { require('./front.cjs'); return; } // two processes: see front.cjs
// DK Quant liquidation collector. Listens to every venue's public feed around the clock, keeps the last 4 h by minute,
// today's hourly totals (Toronto day) and the last 30 min of events, and streams them to the page over one WebSocket.
// The order book and trade tape for open charts are in flow.cjs (in the process that talks to the pages, front.cjs), home quotes and candles beside them in quotes.cjs; all use the same connection to the page.
// Read-only: public market data only, no keys, no orders. Needs Node 18+ and the "ws" package (Ubuntu: nodejs, node-ws).
let stalled = []; const stall = require('./stall.cjs')('后台', x => stalled ? stalled.push(x) : journal.add('stall', x), { top: true }); // first: it looks at how long everything below takes
const fs = require('fs'), http = require('http'), path = require('path'), zlib = require('zlib');
const WebSocket = require('ws');

const VERSION = 93;
const PORT = +process.env.PORT || 8787;
const FILE = path.join(process.env.STATE_DIRECTORY || __dirname, 'liq-state.json');
const ORIGINS = (process.env.ORIGINS || 'https://kevin6667890.github.io').split(',');
const WINDOW_MIN = 240, KEEP_MS = 30 * 60000, MAX_ROWS = 1000, BIG = 1e5, BIG_MS = 10 * 60000, MAX_CLIENTS = 50;
const BASICS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'HYPE'];
const started = Date.now();
const journal = require('./journal.cjs')({ version: VERSION, dir: path.join(path.dirname(FILE), 'log'), state: () => journalState() });
const log = (...a) => { console.log(...a); journal.log(a.map(x => x instanceof Error ? x.stack || x.message : typeof x === 'string' ? x : JSON.stringify(x)).join(' ')); };

// ---- Toronto calendar day (same rule as marketDay() in index.html) ----
const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const parts = t => { const o = {}; for (const x of clock.formatToParts(t)) if (x.type !== 'literal') o[x.type] = +x.value; return o; };
function midnight(y, m, d) {
  const target = Date.UTC(y, m - 1, d); let guess = target;
  for (let i = 0; i < 4; i++) { const q = parts(guess), delta = target - Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second); if (!delta) break; guess += delta; }
  return guess;
}
let bounds = null;
function dayBounds(now) {
  if (bounds && now >= bounds.start && now < bounds.end) return bounds;
  const q = parts(now); return bounds = { start: midnight(q.year, q.month, q.day), end: midnight(q.year, q.month, q.day + 1) };
}

// ---- State ----
const S = { rows: [], big: [], buckets: new Map(), seen: new Map(), since: started, day: null, version: 0, count: {} };
function day(now = Date.now()) {
  const { start, end } = dayBounds(now);
  if (S.day?.start !== start) S.day = { start, h: Array.from({ length: Math.round((end - start) / 3600000) }, () => [0, 0]) };
  return S.day;
}
const cents = v => Math.round(v * 100) / 100;
const flags = x => (x.orderOnly ? 1 : 0) | (x.delayed ? 2 : 0) | (x.estimated ? 4 : 0);
// The same layout the page already uses for its own saved copy (mlSave / mlRestore).
const isBig = x => !x.orderOnly && !x.part && x.venue !== 'Hyperliquid' && x.amount >= BIG;
function snapshot(now, seenToo) {
  const first = Math.floor(now / 60000) - WINDOW_MIN + 1, cut = now - KEEP_MS, d = day(now);
  const b = []; for (const v of S.buckets.values()) if (v.minute >= first) b.push([v.minute, 'all', v.venue, v.side, v.n, cents(v.amount), v.unknown]);
  const r = []; for (const x of S.rows) { if (x.t > cut) r.push([x.venue, x.symbol, x.base, x.side, x.t, x.price, x.amount, flags(x)]); if (r.length >= 500) break; }
  // g, since program 74: every large one of the last ten minutes, for the lines on the chart; in a rush r is full of small ones after a minute or two.
  const g = S.big.filter(x => x.t > now - BIG_MS).slice(-800).map(x => [x.venue, x.symbol, x.base, x.side, x.t, x.price, x.amount, flags(x)]);
  const s = []; for (const [k, t] of S.seen) if (t > now - 300000) s.push([k, t]);
  return { noBfx: true, t: now, since: S.since, b, r, g, s: s.slice(seenToo ? -40000 : -1000), day: { start: d.start, h: d.h.map(x => x.map(cents)) } };
}
function save() {
  try { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(snapshot(Date.now(), true))); fs.renameSync(tmp, FILE); }
  catch (e) { log('save failed', e.message); }
}
// v77: Bitfinex position updates were counted repeatedly. Keep the raw audit trail.
// Recent minutes come from the snapshot itself, including any unflushed events.
function cleanLegacy(d, start) {
  if (d.noBfx) return;
  const first = Math.floor(d.t / 60000) - WINDOW_MIN + 1;
  function deduct(t, side, amount) {
    const h = d.day.h[Math.floor((t - start) / 3600000)], k = side === 'SELL' ? 0 : 1;
    if (h && amount > 0) h[k] = Math.max(0, cents(h[k] - amount));
  }
  if (d.day?.start === start) {
    for (const [minute, , venue, side, , amount] of d.b || [])
      if (venue === 'Bitfinex') deduct(minute * 60000, side, amount);
    for (let t = Math.floor(start / 86400000) * 86400000; t < first * 60000; t += 86400000) {
      const f = path.join(path.dirname(FILE), 'liq', new Date(t).toISOString().slice(0, 10) + '.jsonl');
      try {
        const data = fs.existsSync(f) ? fs.readFileSync(f) : zlib.gunzipSync(fs.readFileSync(f + '.gz'));
        for (const line of data.toString().split('\n')) {
          if (!line.includes('"Bitfinex"')) continue;
          let x; try { x = JSON.parse(line); } catch { continue; }
          if (x[1] === 'Bitfinex' && x[0] >= start && x[0] < first * 60000 && !(x[8] & 1)) deduct(x[0], x[4], x[7]);
        }
      } catch (e) { log('legacy liquidation archive unavailable', e.message); }
    }
  }
  d.b = (d.b || []).filter(x => x[2] !== 'Bitfinex');
  d.r = (d.r || []).filter(x => x[0] !== 'Bitfinex');
  if (d.g) d.g = d.g.filter(x => x[0] !== 'Bitfinex');
  d.s = (d.s || []).filter(x => !String(x[0]).startsWith('Bitfinex|'));
  d.noBfx = true;
}
function restore() {
  let d; try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return; }
  const now = Date.now(), first = Math.floor(now / 60000) - WINDOW_MIN + 1, today = day(now);
  cleanLegacy(d, today.start);
  if (d.day?.start === today.start) today.h.forEach((h, i) => { for (const k of [0, 1]) if (d.day.h[i]?.[k] > 0) h[k] = d.day.h[i][k]; });
  for (const [minute, , venue, side, n, amount, unknown] of d.b || []) if (minute >= first) S.buckets.set([minute, venue, side].join('|'), { minute, venue, side, n, amount, unknown });
  for (const [venue, symbol, base, side, t, price, amount, f] of d.r || []) if (t > now - KEEP_MS) S.rows.push({ venue, symbol, base, side, t, price, amount, orderOnly: !!(f & 1), delayed: !!(f & 2), estimated: !!(f & 4) });
  S.big = d.g ? d.g.filter(x => x[4] > now - BIG_MS).map(([venue, symbol, base, side, t, price, amount, f]) => ({ venue, symbol, base, side, t, price, amount, estimated: !!(f & 4) })) : S.rows.filter(x => isBig(x) && x.t > now - BIG_MS).reverse();
  for (const [k, t] of d.s || []) S.seen.set(k, t);
  if (d.since > 0) S.since = Math.min(now, Math.max(now - WINDOW_MIN * 60000, d.since));
  log(`restored ${S.rows.length} rows, ${S.buckets.size} minute totals`);
}

// ---- Events ----
const baseOf = s => String(s || '').toUpperCase().replace(/^(PF|PI)_/, '').replace(/F0:(UST|USD|USDT|USDC)F0$/, '').replace(/[-_]?PERP(?:ETUAL)?$/, '').replace(/[-_]?(USDT|USDC|USD|UST)([-_]?SWAP)?$/, '').replace(/^XBT$/, 'BTC');
const stable = s => /(USDT|USDC)(-SWAP)?$/.test(String(s));
const sideOf = v => ['BUY', 'SELL'].includes(String(v).toUpperCase()) ? String(v).toUpperCase() : null;
const timeOf = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? (n < 1e11 ? n * 1000 : n) : Date.parse(v); };
let queue = [], flushTimer = 0; const live = [], LIVE = path.join(path.dirname(FILE), 'hl-live.jsonl'); // kept for the time until the hour's file is there
function event(x) {
  if (x.venue === 'Bitfinex') return;
  const now = Date.now();
  if (!x.symbol || !sideOf(x.side) || !Number.isFinite(x.t) || x.t < started - 120000 || x.t < now - 600000 || x.t > now + 120000 || !(x.price > 0)) return;
  x.base = baseOf(x.base || x.symbol); if (!x.base) return;
  x.amount = Number.isFinite(x.amount) && x.amount > 0 ? x.amount : null;
  const { u, fills, ...rest } = x; x = rest; // the account and its fills stay on this server
  const key = x.id ? [x.venue, x.symbol, x.side, x.id].join('|') : [x.venue, x.symbol, x.side, x.t, x.price, x.amount, x.qty].join('|');
  if (S.seen.has(key)) return;
  S.seen.set(key, x.t);
  // Venues are re-read up to ten minutes back, so a key is forgotten by age; the count only guards the memory.
  if (S.seen.size > 20000) for (const [k, t] of S.seen) { if (t > now - 900000 && S.seen.size < 300000) break; S.seen.delete(k); }
  S.rows.unshift(x); if (S.rows.length > MAX_ROWS) S.rows.length = MAX_ROWS;
  if (isBig(x)) { S.big.push(x); if (S.big[0].t < now - BIG_MS || S.big.length > 2000) S.big = S.big.filter(y => y.t > now - BIG_MS).slice(-2000); }
  S.version++; const c = S.count[x.venue] || (S.count[x.venue] = { n: 0, last: 0 }); c.n++; c.last = now;
  if (!x.orderOnly) {
    const minute = Math.floor(x.t / 60000), k = [minute, x.venue, x.side].join('|');
    let v = S.buckets.get(k); if (!v) S.buckets.set(k, v = { minute, venue: x.venue, side: x.side, n: 0, amount: 0, unknown: 0 });
    v.n++; v.amount += x.amount || 0; v.unknown += x.amount === null ? 1 : 0;
    const d = day(now), h = d.h[Math.floor((x.t - d.start) / 3600000)]; if (h) h[x.side === 'SELL' ? 0 : 1] += x.amount || 0;
  }
  // part: Hyperliquid's accounts that are watched (whales.cjs). The files of hl.cjs have all of them, so only the live list and its
  // totals take these; the history, the leaderboard and the download do not, or they would be there twice.
  if (x.part) { const own = { ...x, u, fills, got: now, version: VERSION }; live.push(own); if (live.length > 5000) live.shift(); board.part(x); try { fs.appendFileSync(LIVE, J(own) + '\n'); } catch { } push.liq(x); } else { hist.add(x); board.add(x); push.liq(x); } queue.push(x); if (!flushTimer) flushTimer = setTimeout(flush, 40);
}
function flush() { flushTimer = 0; const e = queue; queue = []; send(JSON.stringify({ k: 'e', e })); }
const fill = (venue, symbol, side, t, price, qty, amount, id, extra = {}) => {
  if (sideOf(side)) event({ venue, symbol, side: sideOf(side), t: timeOf(t), price: +price, qty: +qty, amount: amount == null ? null : +amount, id: id == null ? '' : String(id), ...extra });
};

// ---- Venue connections ----
const J = JSON.stringify, { links, connect, drop, getJSON } = require('./link.cjs')({ dropped: (venue, issue) => journal.drop(venue, issue) });

const forceOrders = venue => q => {
  for (const d of Array.isArray(q) ? q : [q.data || q]) {
    const o = d.o; if (!o?.s) continue; const p = +o.ap, z = +o.z;
    if (p > 0 && z > 0) event({ venue, symbol: o.s, side: o.S, t: +o.T, price: p, qty: z, amount: stable(o.s) && d.st !== 2 ? z * p : null, estimated: false });
  }
};

const okx = new Map();
async function okxSpecs() { for (const a of (await getJSON('https://www.okx.com/api/v5/public/instruments?instType=SWAP')).data || []) if (+a.ctVal > 0) okx.set(a.instId, a); if (!okx.size) throw Error('empty list'); }
function okxOrder(instId, d) {
  const spec = okx.get(instId), base = baseOf(instId);
  const side = d.posSide === 'long' ? 'SELL' : d.posSide === 'short' ? 'BUY' : String(d.side).toUpperCase(), p = +d.bkPx, qty = +d.sz; let amount = null;
  if (spec && qty > 0) { const m = +spec.ctVal * (+spec.ctMult || 1); if (spec.ctValCcy === base && stable(instId)) amount = qty * m * p; else if (['USD', 'USDT', 'USDC'].includes(spec.ctValCcy)) amount = qty * m; }
  event({ venue: 'OKX', symbol: instId, side, t: +d.ts, price: p, qty, amount, estimated: true });
}
// OKX pushes only about a third of its liquidations; its history has all of them, but answers for one contract family at
// a time. A push means more happened in that family, so it is read 1.5 s and 6 s later; the main coins every 15 s, and
// the rest one after another, about every three minutes. event() drops what has already been counted.
const okxFill = { due: new Map(), top: new Map(), asked: 0, failed: 0, issue: '' };
const familyOf = id => okx.get(id)?.instFamily || String(id).replace(/-SWAP$/, '');
function okxSoon(family, ms) { const at = Date.now() + ms, l = okxFill.due.get(family) || []; if (l.length < 2 && !l.some(t => Math.abs(t - at) < 1000)) l.push(at); okxFill.due.set(family, l); }
async function okxRead(family) {
  const top = okxFill.top.get(family) || 0; let after = '', high = top;
  for (let i = 0; i < 5; i++) { // 100 a page; more pages only while everything on this one is new
    okxFill.asked++; const q = await getJSON('https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&state=filled&instFamily=' + encodeURIComponent(family) + after);
    if (q.code !== '0') throw Error('code ' + q.code);
    const rows = q.data.flatMap(a => a.details.map(d => [a.instId, d])); if (!rows.length) break;
    for (const [id, d] of [...rows].reverse()) okxOrder(id, d);
    const times = rows.map(r => +r[1].ts), low = Math.min(...times); high = Math.max(high, ...times);
    if (rows.length < 100 || low <= Math.max(top, started - 120000, Date.now() - 600000)) break; after = '&after=' + low;
  }
  okxFill.top.set(family, high);
}
async function startOkxFill() {
  let sweep = [], mainAt = 0, sweepAt = 0;
  for (; ;) {
    const now = Date.now(); let family = null, wait = 125; // at most 8 a second; OKX allows 20
    if (now - mainAt >= 15000) { mainAt = now; for (const b of BASICS) okxSoon(b + '-USDT', 0); }
    for (const [f, l] of okxFill.due) { const i = l.findIndex(t => t <= now); if (i < 0) continue; l.splice(i, 1); okxFill.due.delete(f); if (l.length) okxFill.due.set(f, l); family = f; break; }
    if (!family && now - sweepAt >= 300 && okx.size) { sweepAt = now; if (!sweep.length) sweep = [...new Set([...okx.values()].map(a => a.instFamily).filter(Boolean))]; family = sweep.shift(); }
    if (family && okx.size) try { await okxRead(family); } catch (e) { okxFill.failed++; okxFill.issue = String(e.message).slice(0, 80); if (/429/.test(e.message)) wait = 10000; }
    await new Promise(r => setTimeout(r, wait));
  }
}
function startOKX() {
  connect('OKX', 'OKX', {
    url: 'wss://ws.okx.com:8443/ws/v5/public', ping: () => 'ping',
    subs: () => [J({ op: 'subscribe', args: [{ channel: 'liquidation-orders', instType: 'SWAP' }] })],
    handle(q) {
      if (q.arg?.channel !== 'liquidation-orders') return;
      for (const a of q.data || []) { for (const d of a.details || []) okxOrder(a.instId, d); const f = familyOf(a.instId); okxSoon(f, 1500); okxSoon(f, 6000); }
    },
  });
}

// Venues without an all-market channel: subscribe to every contract, and again when the hourly list changes.
const listed = {};
function resubscribe(venue, names, size, make) {
  const id = [...names].sort().join(); if (!names.length || listed[venue] === id) return; listed[venue] = id;
  for (const r of [...links.values()]) if (r.venue === venue) drop(r);
  for (let i = 0; i < names.length; i += size) { const part = names.slice(i, i + size); setTimeout(() => { if (listed[venue] === id) connect(venue + '-' + i, venue, make(part)); }, (i / size) * 700); }
}
const bybitFeed = part => ({
  url: 'wss://stream.bybit.com/v5/public/linear', ping: () => J({ op: 'ping' }),
  subs: () => { const m = []; for (let j = 0; j < part.length; j += 50) m.push(J({ op: 'subscribe', args: part.slice(j, j + 50).map(s => 'allLiquidation.' + s) })); return m; },
  handle(q) { if (q.topic?.startsWith('allLiquidation.')) for (const a of q.data || []) if (['Buy', 'Sell'].includes(a.S)) event({ venue: 'Bybit', symbol: a.s, side: a.S === 'Buy' ? 'SELL' : 'BUY', t: +a.T, price: +a.p, qty: +a.v, amount: stable(a.s) ? +a.v * +a.p : null, estimated: true }); },
});
async function bybitList() {
  const names = []; let cursor = '';
  for (let i = 0; i < 20; i++) {
    const q = await getJSON('https://api.bybit.com/v5/market/instruments-info?category=linear&status=Trading&limit=1000' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    if (q.retCode !== 0) throw Error('retCode ' + q.retCode);
    for (const a of q.result.list) if (a.contractType === 'LinearPerpetual' && ['USDT', 'USDC'].includes(a.quoteCoin)) names.push(a.symbol);
    cursor = q.result.nextPageCursor; if (!cursor) break;
  }
  resubscribe('Bybit', names, 250, bybitFeed);
}
// Gate's liquidation channel accepts subscriptions but sends nothing, so its all-market history is read every 3 s.
const gate = new Map();
async function gateSpecs() { for (const a of await getJSON('https://api.gateio.ws/api/v4/futures/usdt/contracts')) if (+a.quanto_multiplier > 0) gate.set(a.name, +a.quanto_multiplier); if (!gate.size) throw Error('empty list'); }
async function startGate() {
  const rec = { key: 'Gate', venue: 'Gate', state: '连接中', last: Date.now(), drops: 0 }; links.set('Gate', rec);
  for (; ;) {
    let wait = 3000;
    if (gate.size) try {
      const to = Math.floor(Date.now() / 1000);
      for (const a of (await getJSON(`https://api.gateio.ws/api/v4/futures/usdt/liq_orders?limit=1000&from=${to - 90}&to=${to + 1}`)).reverse()) {
        const n = +a.order_size, qty = Math.abs(n) - Math.abs(+a.left || 0), m = gate.get(a.contract), price = +a.fill_price || +a.order_price;
        if (n && qty > 0) event({ venue: 'Gate', symbol: a.contract, side: n < 0 ? 'SELL' : 'BUY', t: +a.time * 1000, price, qty, amount: m ? qty * m * price : null, id: [a.time, a.order_size, a.order_price, a.fill_price].join('_'), estimated: false });
      }
      rec.state = '已连接'; rec.last = Date.now();
    } catch (e) { if (rec.state === '已连接') rec.drops++; rec.state = '重连中'; rec.issue = String(e.message).slice(0, 160); wait = 15000; }
    await new Promise(r => setTimeout(r, wait));
  }
}

// HTX sends every liquidation twice, a few ms apart: once per direction with the same price and size. Its own history
// lists only the one with the later time, so each is held for 0.4 s and the earlier twin is dropped.
const htxHeld = new Map();
function htx(a) {
  const key = [a.contract_code, a.price, a.volume].join('|'), h = htxHeld.get(key);
  if (h && !h.paired && h.a.direction !== a.direction && Math.abs(h.a.created_at - a.created_at) < 1000) { h.paired = true; if (!h.sent && a.created_at > h.a.created_at) h.a = a; return; }
  const n = { a, paired: false, sent: false }; htxHeld.set(key, n);
  setTimeout(() => { n.sent = true; const x = n.a; fill('HTX', x.contract_code, x.direction, x.created_at, x.price, x.amount, x.trade_turnover, null, { estimated: true }); }, 400);
  setTimeout(() => { if (htxHeld.get(key) === n) htxHeld.delete(key); }, 3000);
}

const flow = require('./flow-back.cjs')({ links, log, dropped: (v, issue) => journal.drop(v, issue), stop, held: () => push.watched(), trade: (s, p) => push.trade(s, p), stall: x => journal.add('stall', { ...x, programs: stall.look() }) });

const hist = require('./hist.cjs')({
  log, version: VERSION, dir: path.join(path.dirname(FILE), 'liq'),
  down: () => { const up = {}; for (const r of links.values()) if (!/^([fqk]|big):/.test(r.key)) up[r.venue] = up[r.venue] || r.state === '已连接'; return Object.keys(up).filter(v => !up[v]); },
});
const push = require('./push.cjs')({ log, file: path.join(path.dirname(FILE), 'push.json'), sendTo: (c, text) => { if (c.readyState === 1) c.send(text); } });
const okxAccount = require('./okx.cjs')({ sendTo: (c, text) => { if (c.readyState === 1) c.send(text); } });
const home = require('./home.cjs')({ gone: p => journal.run(p), log, file: path.join(path.dirname(FILE), 'pages.json'), sendTo: (c, text) => { if (c.readyState === 1) { if (c.bufferedAmount > 2e6) c.terminate(); else c.send(text); } } });
// Large positions on Hyperliquid, while they are opened (big.cjs). Written down only, for now.
const big = require('./big.cjs')({ log, connect, dir: path.join(path.dirname(FILE), 'big'), info: async q => { const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q), signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); } });
// Headlines in Chinese with stars (news.cjs); English without a key.
const news = require('./news.cjs')({ log, dir: path.join(path.dirname(FILE), 'news'), read: home.read, wire: require('./wire.cjs')({ want: () => { try { return sync.coins(); } catch { return []; } } }) });
// The last day told in words (story.cjs), when somebody has the brief open.
const story = require('./story.cjs')({ log, read: home.read, news: news.list, spell: (...a) => board.spell(...a) });
const oi = require('./oi.cjs')({ log, dir: path.join(path.dirname(FILE), 'oi'), read: home.read, coins: () => ['BTCUSDT', 'ETHUSDT', ...flow.coins()] });
const dayOf = t => { const q = parts(t); return { start: midnight(q.year, q.month, q.day), end: midnight(q.year, q.month, q.day + 1) }; };
const hl = require('./hl.cjs')({ log, dir: path.join(path.dirname(FILE), 'hl'), hour: async (t, f, big) => { await board.hour(t, f); caught(t, big || []); traders.hour(t, (big || []).filter(x => x[4] >= 2.5e4)); }, want: t => traders.want(t), seen: (l, t) => whales.seen(l, t) });
// What was recognised at once against the file of that hour: fill by fill, by the exchange's own numbers (match in hl.cjs).
let liveRate = null, liveSince = 0; // since when the live list has the fill numbers
function caught(t, big) {
  if (whales.off || t < liveSince || t < Date.now() - 6 * 3600000 || !big.length) return; const r = require('./hl.cjs').match(big, live.filter(x => x.fills && x.t >= t - 60000 && x.t < t + 3660000), t, whales.knows, whales.why); liveRate = { hour: new Date(t).toISOString().slice(0, 13), ...r };
  log('Hyperliquid live list against the file:', J(liveRate)); whales.note({ t: Date.now(), check: liveRate });
}
// The arbitrage simulation is a program of its own; here is only the line to it (arb.cjs).
const arb = require('./arb.cjs')({ log, dir: path.join(path.dirname(FILE), 'arb'), others: () => Math.round(process.memoryUsage().rss / 1048576) + flow.late().mb + heard.mb() + kept.mb() + ends.mb() + snap.mb(), sendTo: (ws, t) => { if (ws.readyState === 1 && ws.bufferedAmount < 262144) ws.send(t); }, off: !!process.env.DK_NO_ARB });
// Listening to announcements and recording what follows a delisting: a program of its own as well (event.cjs).
const side = require('./event.cjs'), heard = side({ log, name: 'event', files: ['event-run.cjs', 'event-book.cjs', 'arb-venues.cjs', 'link.cjs'], env: 'DK_EVENT', dir: path.join(path.dirname(FILE), 'event'), off: !!process.env.DK_NO_EVENT });
// How contracts end that are being delisted, and what one paper trade would have made (twap-run.cjs, twap-book.cjs).
const ends = side({ log, name: 'twap', files: ['twap-run.cjs', 'twap-book.cjs', 'twap-events.json', 'link.cjs'], env: 'DK_TWAP', dir: path.join(path.dirname(FILE), 'twap'), first: 60000, off: !!process.env.DK_NO_TWAP });
// Funding rates to come and deposits that are shut: kept, because nobody can fetch them later (keep-run.cjs).
const kept = side({ log, name: 'keep', files: ['keep-run.cjs', 'arb-venues.cjs'], env: 'DK_KEEP', dir: path.join(path.dirname(FILE), 'keep'), first: 45000, off: !!process.env.DK_NO_KEEP });
const board = require('./board.cjs')({ log, dir: path.join(path.dirname(FILE), 'liq'), dayOf, late: hl.files });
const download = require('./download.cjs')({ log, late: d => hl.files().filter(([t]) => t >= d.start && t < d.end && t >= (board.first() ?? Infinity)).map(q => q[1]), dir: path.join(path.dirname(FILE), 'liq'), days(kind) { // oldest first
  const now = Date.now(), name = t => { const q = parts(t); return [q.year, q.month, q.day].map(v => String(v).padStart(2, '0')).join('-'); }, l = [dayOf(now)], back = () => l.unshift(dayOf(l[0].start - 3600000));
  if (kind === '1') { back(); l.pop(); } else if (kind === '7') while (l.length < 7) back(); else if (kind !== '0') { const m = name(l[0].start + 3600000).slice(0, 7); while (l.length < 32) { back(); if (name(l[0].start + 3600000).slice(0, 7) !== m) { l.shift(); break; } } if (kind === 'l') { l.length = 1; back(); l.pop(); const p = name(l[0].start + 3600000).slice(0, 7); while (l.length < 32) { back(); if (name(l[0].start + 3600000).slice(0, 7) !== p) { l.shift(); break; } } } }
  return l.map(d => ({ ...d, day: name(d.start + 3600000) })); } });
const sync = require('./sync.cjs')({ keep: ['0xf08193e61aedd3139bcb0c95c773e3c65de9e39e'], file: path.join(path.dirname(FILE), 'sync.json'), log, sendTo: (c, text) => { if (c.readyState === 1) c.send(text); } });
const hyper = require('./hyper.cjs'), snap = side({ log, name: 'snap', files: ['snap-run.cjs'], env: 'DK_SNAP', dir: path.dirname(FILE), first: 90000, off: hyper.LIVE || !!process.env.DK_NO_SNAP });
const whales = !hyper.LIVE ? hyper.quiet(snap) : require('./whales.cjs')({ connect, log, clients: () => wss.clients, dir: path.join(path.dirname(FILE), 'whales'), version: VERSION, liq: x => event(x), tap: t => flow.tap('Hyperliquid', t.coin, t.tid, t.px, t.sz, t.time, t.side === 'B') });
const traders = require('./traders.cjs')({ log, dir: path.join(path.dirname(FILE), 'traders'), ask: b => whales.low(b), holding: u => whales.holding(u), live: () => live });
const lag = require('./lag.cjs')({ log, dir: path.join(path.dirname(FILE), 'lag'), lags: () => flow.lags() });
const levels = require('./levels.cjs')({ log, dir: path.join(path.dirname(FILE), 'levels'), version: VERSION, ages: c => whales.ages(c), levels: c => whales.levels(c), mark: c => whales.mark(c) });

const mem = require('./mem.cjs'); let lastLive = null;
const follow = !hyper.LIVE ? hyper.unfollowed : require('./follow.cjs')({ connect, drop: k => { const r = links.get(k); if (r) drop(r); }, log, dir: path.join(path.dirname(FILE), 'follow'), tell: push.tell, clients: () => wss.clients, ask: b => whales.ask(b), sendTo: (c, text) => { if (c.readyState === 1) c.send(text); } });
const counts = () => ({ rows: S.rows.length, seen: S.seen.size, buckets: S.buckets.size, links: links.size, live: live.length, ...whales.parts() });
setInterval(() => { const up = (Date.now() - started) / 60000; if (up < 61 ? Math.round(up) % 5 === 0 : Math.round(up) % 60 === 0) { lastLive = { min: Math.round(up), ...mem.live(), pools: mem.pools(), parts: counts() }; journal.add('mem', lastLive); } }, 60000);
mem.guard(450, () => stop('memory'));

function startSimple() {
  connect('Binance', 'Binance', { url: 'wss://fstream.binance.com/market/ws/!forceOrder@arr', handle: forceOrders('Binance') });
  connect('Aster', 'Aster', { url: 'wss://fstream.asterdex.com/ws/!forceOrder@arr', handle: forceOrders('Aster') });
  connect('Bitget', 'Bitget', {
    url: 'wss://ws.bitget.com/v3/ws/public', ping: () => 'ping',
    subs: () => [J({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'liquidation' }, { instType: 'usdc-futures', topic: 'liquidation' }] })],
    handle(q) { if (q.arg?.topic === 'liquidation') for (const a of q.data || []) if (['buy', 'sell'].includes(a.side)) event({ venue: 'Bitget', symbol: a.symbol, side: a.side === 'buy' ? 'SELL' : 'BUY', t: +a.ts, price: +a.price, amount: +a.amount, estimated: false }); },
  });
  connect('HTX', 'HTX', {
    url: 'wss://api.hbdm.com/linear-swap-notification', subs: () => [J({ op: 'sub', topic: 'public.*.liquidation_orders', business_type: 'swap', cid: 'market-liq' })],
    handle(q, ws) {
      if (q.op === 'ping') { ws.send(J({ op: 'pong', ts: q.ts })); return; }
      if (q.op === 'sub' && q['err-code']) throw Error('HTX ' + q['err-code']);
      if (q.op === 'notify' && q.topic?.endsWith('.liquidation_orders')) for (const a of q.data || []) if (a.offset === 'close') htx(a);
    },
  });
}

// Hyperliquid's own API marks no liquidations. Ironflow's stream was used until V19; without paying it allows 300 minutes a month.

// Paradex has no liquidation channel: read recent trades of the main markets in turn.
async function startParadex() {
  const rec = { key: 'Paradex', venue: 'Paradex', state: '连接中', last: Date.now() }; links.set('Paradex', rec);
  let ids = []; const since = new Map();
  for (let i = 0; ; i++) {
    try {
      if (!ids.length) { for (const b of BASICS) ids.push(...((await getJSON(`https://api.prod.paradex.trade/v1/markets?market=${b}-USD-PERP`).catch(() => null))?.results || []).map(a => a.symbol)); // one by one: the whole list has all options, 29 MB, and reading it stopped everything for 0.35 s
      if (!ids.length) throw Error('no markets'); }
      const s = ids[i % ids.length], start = since.get(s) || Date.now() - 60000, end = Date.now(); let cursor = '';
      for (let j = 0; j < 3; j++) {
        const q = cursor ? { cursor } : { market: s, start_at: String(Math.max(start, end - 300000)), end_at: String(end), page_size: '1000' };
        const a = await getJSON('https://api.prod.paradex.trade/v1/trades?' + new URLSearchParams(q));
        for (const t of a.results || []) if (t.trade_type === 'LIQUIDATION') fill('Paradex', t.market, t.side, t.created_at, t.price, t.size, +t.price * +t.size, t.id, { delayed: true });
        cursor = a.next; if (!cursor) break;
      }
      since.set(s, end - 1000); rec.state = '已连接'; rec.last = Date.now();
    } catch (e) { rec.state = '重连中'; rec.issue = String(e.message).slice(0, 160); await new Promise(r => setTimeout(r, 15000)); }
    await new Promise(r => setTimeout(r, 3000));
  }
}

// Venues without a liquidation feed: read every public trade and keep those marked as liquidations. Their first message
// also holds old trades; event() drops anything from before this run or older than ten minutes.
const krakenFeed = part => ({
  url: 'wss://futures.kraken.com/ws/v1', subs: () => [J({ event: 'subscribe', feed: 'trade', product_ids: part }), J({ event: 'subscribe', feed: 'heartbeat' })],
  handle(q) { for (const t of q.trades || (q.feed === 'trade' ? [q] : [])) if (t.product_id?.startsWith('PF_')) flow.tap('Kraken', baseOf(t.product_id), t.uid, t.price, t.qty, t.time, t.side === 'buy');
    for (const t of q.trades || (q.feed === 'trade' ? [q] : [])) if (/liquidation/i.test(t.type)) { const inverse = t.product_id?.startsWith('PI_'); fill('Kraken', t.product_id, t.side, t.time, t.price, t.qty, inverse ? t.qty : t.qty * t.price, t.uid, { estimated: false }); } },
});
async function krakenList() { resubscribe('Kraken', ((await getJSON('https://futures.kraken.com/derivatives/api/v3/instruments')).instruments || []).filter(i => i.tradeable && /^P[FI]_/.test(i.symbol)).map(i => i.symbol), 400, krakenFeed); }
const dydxFeed = part => ({
  url: 'wss://indexer.dydx.trade/v4/ws', deflate: true, pace: 100, subs: () => part.map(id => J({ type: 'subscribe', channel: 'v4_trades', id, batched: true })),
  handle(q) { if (q.type === 'error') throw Error(q.message); for (const c of [q.contents].flat()) for (const t of c?.trades || []) { flow.tap('dYdX', baseOf(q.id), t.id, t.price, t.size, Date.parse(t.createdAt), t.side === 'BUY'); if (t.type === 'LIQUIDATED') fill('dYdX', q.id, t.side, t.createdAt, t.price, t.size, t.price * t.size, t.id, { estimated: false }); } },
});
async function dydxList() { resubscribe('dYdX', Object.values((await getJSON('https://indexer.dydx.trade/v4/perpetualMarkets')).markets || {}).filter(m => m.status === 'ACTIVE').sort((a, b) => b.volume24H - a.volume24H).slice(0, 60).map(m => m.ticker), 30, dydxFeed); }
// Lighter limits messages per minute, so its markets are added one per second and connection, busiest first.
// readonly: Lighter's documented public-data access. The taker is always the liquidated side.
const lighterFeed = part => ({
  url: 'wss://mainnet.zklighter.elliot.ai/stream?readonly=true', pace: 1000, ping: () => J({ type: 'ping' }), subs: () => part.map(id => J({ type: 'subscribe', channel: 'trade/' + id })),
  handle(q, ws) { if (q.type === 'ping') ws.send(J({ type: 'pong' })); for (const l of [q.trades, q.liquidation_trades]) for (const t of l || []) if (t.market_kind !== 'spot') flow.tap('Lighter', String(t.market_symbol), t.trade_id_str, t.price, t.size, t.timestamp, !!t.is_maker_ask); for (const t of q.liquidation_trades || []) if (t.type === 'liquidation' && t.market_kind !== 'spot') fill('Lighter', t.market_symbol, t.is_maker_ask ? 'BUY' : 'SELL', t.timestamp, t.price, t.size, t.usd_amount, t.trade_id_str, { estimated: false }); },
});
async function lighterList() { resubscribe('Lighter', ((await getJSON('https://mainnet.zklighter.elliot.ai/api/v1/orderBookDetails')).order_book_details || []).filter(m => m.status === 'active').sort((a, b) => b.daily_quote_token_volume - a.daily_quote_token_volume).map(m => String(m.market_id)), 80, lighterFeed); }
function startDeribit() {
  connect('Deribit', 'Deribit', {
    url: 'wss://www.deribit.com/ws/api/v2', subs: () => [J({ jsonrpc: '2.0', id: 1, method: 'public/subscribe', params: { channels: ['trades.future.any.100ms'] } }), J({ jsonrpc: '2.0', id: 2, method: 'public/set_heartbeat', params: { interval: 30 } })],
    handle(q, ws) {
      if (q.params?.type === 'test_request') ws.send(J({ jsonrpc: '2.0', id: 3, method: 'public/test' }));
      if (q.method !== 'subscription') return;
      for (const t of q.params.data || []) if (t.instrument_name.endsWith('-PERPETUAL')) flow.tap('Deribit', t.instrument_name.split(/[-_]/)[0], t.trade_id, t.price, /_USD[CTE]-/.test(t.instrument_name) ? t.amount : t.amount / t.price, t.timestamp, t.direction === 'buy');
      // liquidation: which side of the trade was liquidated, taker (T), maker (M) or both (MT).
      for (const t of q.params.data || []) for (const who of t.liquidation || '') {
        const side = who === 'T' ? t.direction : t.direction === 'buy' ? 'sell' : 'buy', linear = /_USD[CTE]-/.test(t.instrument_name);
        fill('Deribit', t.instrument_name, side, t.timestamp, t.price, t.amount, linear ? t.amount * t.price : t.amount, t.trade_id + who, { base: t.instrument_name.split(/[-_]/)[0], estimated: false });
      }
    },
  });
}

// Contract lists: hourly; retried every 30 s after a failure. Until a first list arrives, only the main coins.
async function keepList(venue, load, basics) {
  for (let fails = 0; ;) {
    let wait = 3600000;
    try { await load(); fails = 0; } catch (e) { wait = 30000; log(venue, 'list failed:', e.message); if (++fails === 2 && basics && !listed[venue]) basics(); }
    await new Promise(r => setTimeout(r, wait));
  }
}

// ---- Page side ----
function status() {
  const now = Date.now(), venues = {};
  for (const r of links.values()) {
    if (/^[fqk]:/.test(r.key)) continue;
    const v = venues[r.venue] || (venues[r.venue] = { up: 0, links: 0, events: S.count[r.venue]?.n || 0, lastEventSec: S.count[r.venue] ? Math.round((now - S.count[r.venue].last) / 1000) : null, drops: 0 });
    v.links++; if (r.state === '已连接') v.up++; v.drops += r.drops || 0; if (r.issue) v.issue = r.issue;
  }
  const m = process.memoryUsage(), d = day(now);
  return { ok: true, version: VERSION, follow: follow.status(), arb: arb.status(), event: heard.status(), keep: kept.status(), twap: ends.status(), snap: snap.status(), depth: flow.late().depth, upMinutes: Math.round((now - started) / 60000), memoryMB: Math.round(m.rss / 1048576) + flow.late().mb, clients: wss.clients.size, todayUSD: Math.round(d.h.flat().reduce((a, b) => a + b, 0)), dayStart: new Date(d.start).toISOString(), venues, flow: flow.status(), home: { ...flow.home(), ...home.status() }, push: push.status(), okx: okxAccount.status(), hist: hist.status(), oi: oi.status(), big: big.status(), news: news.status(), story: story.status(), board: board.status(), hl: { ...hl.status(), live: live.length, liveRate }, whales: whales.status(), levels: levels.status(), lag: lag.status(), traders: traders.status(), mem: { ...mem.now(), live: lastLive }, sync: sync.status(), download: download.status(), journal: journal.status(), okxFill: { asked: okxFill.asked, failed: okxFill.failed, issue: okxFill.issue } };
}
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && /^\/status\?d=/.test(req.url)) { // Caddy passes only /status and /liq
    download.send(req.url, res); return; }
  if (req.method !== 'GET' || req.url.split('?')[0] !== '/status') { res.writeHead(404); res.end(); return; }
  const key = new URL(req.url, 'http://x').searchParams.get('pages'), ask = new URL(req.url, 'http://x').searchParams, own = key == null ? null : home.pages(key), what = ['log', 'runs'].find(k => ask.has(k)), out = key == null ? status() : own && what ? journal.read(what, ask.get(what)) : own;
  if (own && ask.has('push')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J(push.lists())); return; }
  if (own && ask.has('profile')) { const w = ask.get('profile'), n = Math.max(1, Math.min(60, +ask.get('sec') || 20)), sec = ask.has('threads') ? 'threads' + n : w === 'programs' ? 'programs' + n : n; (w === 'front' ? flow.profile(sec) : w === 'arb' ? arb.profile(sec) : require('./profile.cjs')(sec)).catch(e => ({ error: e.message })).then(a => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J(a)); }); return; }
  if (own && ask.has('file')) { files(ask.get('file'), res); return; }
  if (out == null) { res.writeHead(403); res.end(); return; }
  if (typeof out === 'string') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(out); return; }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(out, null, 1));
});
// What was recorded, for the copy in the private data repository, only with the key: file=whales/ the names and sizes, file=whales/2026-12-28.jsonl.gz one of them.
// Only folders with market data; never the files beside them (phones, settings).
const KEPT = ['whales', 'levels', 'snap', 'lag', 'depth', 'keep', 'twap', 'event', 'oi', 'liq', 'hl', 'arb', 'log'];
async function files(name, res) {
  const m = /^(\w+)\/([\w-][\w.-]*)?$/.exec(name), dir = m && KEPT.includes(m[1]) && path.join(path.dirname(FILE), m[1]); if (!dir) { res.writeHead(400); res.end(); return; }
  try {
    if (!m[2]) { const l = []; for (const f of await fs.promises.readdir(dir)) { const s = await fs.promises.stat(path.join(dir, f)); if (s.isFile()) l.push([f, s.size]); } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(J(l)); return; }
    const f = path.join(dir, m[2]), s = await fs.promises.lstat(f); if (!s.isFile()) throw Error('no file'); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': s.size, 'Cache-Control': 'no-store' }); const r = fs.createReadStream(f, { end: Math.max(0, s.size - 1) }); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); r.pipe(res);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
}
const wss = new WebSocket.Server({
  server, path: '/liq', maxPayload: 4096, perMessageDeflate: { threshold: 4096 },
  // Caddy writes the visitor's address; without one it is this machine itself. One address gets 12 places, so nobody can take all 50.
  verifyClient: ({ origin, req }) => { const ip = String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim(); req.dkIp = ip; if (!ip) return (!origin || ORIGINS.includes(origin)) && wss.clients.size < MAX_CLIENTS; let n = 0; for (const c of wss.clients) if (c.dkIp === ip) n++; return ORIGINS.includes(origin) && n < 12 && wss.clients.size < MAX_CLIENTS; },
});
wss.on('connection', (ws, req) => { ws.dkIp = req.dkIp;
  ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => { });
  ws.on('message', m => { let q; try { q = JSON.parse(m); } catch { return; } if (!q) return; if (q.op === 'okx' || q.op === 'bybit') { okxAccount.message(ws, q); return; } if (q.op === 'push') { push.message(ws, q).catch(e => log('push', e.message)); return; } if (arb.message(ws, q) || follow.message(ws, q) || home.message(ws, q) || board.message(ws, q) || news.message(ws, q) || story.message(ws, q) || whales.message(ws, q) || oi.message(ws, q) || traders.message(ws, q) || sync.message(ws, q)) return; });
  ws.on('close', () => { arb.closed(ws); home.closed(ws); sync.closed(ws); });
  if (queue.length) { clearTimeout(flushTimer); flush(); } // else a queued event would be in the snapshot and be sent again
  ws.ready = true; ws.send(JSON.stringify({ k: 'snap', d: snapshot(Date.now()), ...(hyper.LIVE ? {} : { off: 1 }) }));
});
function send(text) { for (const c of wss.clients) if (c.ready && c.readyState === 1) { if (c.bufferedAmount > 2e6) c.terminate(); else c.send(text); } }
// bad: one of the three biggest venues has been down for 20 s, so pages should also listen by themselves.
const downSince = {};
setInterval(() => {
  const now = Date.now(); let bad = false;
  for (const v of ['Binance', 'Bybit', 'OKX']) { const l = [...links.values()].filter(r => r.venue === v); if (l.some(r => r.state === '已连接')) delete downSince[v]; else if (now - (downSince[v] ||= now) >= 20000) bad = true; }
  send(JSON.stringify({ k: 'h', t: now, ...(bad ? { bad } : {}) }));
}, 10000);
setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 30000);

setInterval(() => { const cut = Math.floor(Date.now() / 60000) - WINDOW_MIN; for (const [k, v] of S.buckets) if (v.minute < cut) S.buckets.delete(k); day(); }, 60000);
setInterval(save, 10000);
function stop(why) { big.stop(); news.stop(); arb.stop(); heard.stop(); kept.stop(); ends.stop(); snap.stop(); journal.stop(String(why || 'signal')); save(); hist.flush(); home.save(); sync.save(); hl.stop(); traders.stop(); follow.stop(); whales.stop(); process.exit(0); }
process.on('SIGTERM', stop); process.on('SIGINT', stop);
process.on('unhandledRejection', e => log('unhandled', e));
// update.sh replaces this file after a syntax check; systemd then starts the new version.
const stamp = () => [__filename, path.join(__dirname, 'flow.cjs'), path.join(__dirname, 'flow-back.cjs'), path.join(__dirname, 'front.cjs'), path.join(__dirname, 'link.cjs'), path.join(__dirname, 'home.cjs'), path.join(__dirname, 'quotes.cjs'), path.join(__dirname, 'stall.cjs'), path.join(__dirname, 'hyper.cjs'), path.join(__dirname, 'profile.cjs'), path.join(__dirname, 'push.cjs'), path.join(__dirname, 'okx.cjs'), path.join(__dirname, 'hist.cjs'), path.join(__dirname, 'oi.cjs'), path.join(__dirname, 'big.cjs'), path.join(__dirname, 'news.cjs'), path.join(__dirname, 'wire.cjs'), path.join(__dirname, 'story.cjs'), path.join(__dirname, 'tech.cjs'), path.join(__dirname, 'board.cjs'), path.join(__dirname, 'trades.cjs'), path.join(__dirname, 'whales.cjs'), path.join(__dirname, 'sync.cjs'), path.join(__dirname, 'download.cjs'), path.join(__dirname, 'journal.cjs'), path.join(__dirname, 'hl.cjs'), path.join(__dirname, 'hlread.cjs'), path.join(__dirname, 'levels.cjs'), path.join(__dirname, 'mem.cjs'), path.join(__dirname, 'lag.cjs'), path.join(__dirname, 'traders.cjs'), path.join(__dirname, 'follow.cjs'), path.join(__dirname, 'watch.cjs'), path.join(__dirname, 'live.cjs'), path.join(__dirname, 'engine.cjs'), path.join(__dirname, 'arb.cjs'), path.join(__dirname, 'event.cjs'), path.join(__dirname, 'depth.cjs')].map(f => fs.readFileSync(f, 'utf8')).join(), code = stamp();
setInterval(() => { try { if (stamp() !== code) { log('new version, restarting'); stop('new version'); } } catch { } }, 5000);

function journalState() {
  const m = process.memoryUsage(), l = [...links.values()], h = hist.status(), w = whales.status();
  return { memoryMB: Math.round(m.rss / 1048576) + flow.late().mb, heapMB: Math.round(m.heapUsed / 1048576), pages: wss.clients.size, links: l.filter(r => r.state === '已连接').length + flow.links()[0] + '/' + (l.length + flow.links()[1]), down: [...l.filter(r => r.state !== '已连接').map(r => r.venue), ...flow.links()[2]].slice(0, 12), book: flow.late(), freeGB: h.freeGB, lostRows: h.lost, asked: w.asked, waiting: w.waiting, limited: w.limited, failed: w.failed, gone: w.gone, confirmed: w.confirmed, triggered: w.triggered };
}
journal.start(); for (const x of stalled) journal.add('stall', x); stalled = null; restore(); day(); hl.prepare(); traders.prepare(); { let l = []; try { l = fs.readFileSync(LIVE, 'utf8').split('\n').filter(Boolean).map(s => JSON.parse(s)); } catch { } liveSince = l[0]?.since || Date.now(); l = l.filter(x => x.t > Date.now() - 6 * 3600000); for (const x of l) { live.push(x); board.part(x); } try { fs.writeFileSync(LIVE, [{ since: liveSince }, ...l].map(x => J(x) + '\n').join('')); } catch { } } board.load(); hist.start(); oi.start(); big.start(); news.start(); whales.start(); hl.start(); if (hyper.LIVE) { levels.start(); traders.start(); } lag.start();
server.listen(0, '127.0.0.1', () => { log('listening on', PORT); flow.port(server.address().port); });
startSimple(); startOKX(); startOkxFill(); startDeribit(); startParadex();
keepList('OKX', async () => { await okxSpecs(); flow.specs(okx, gate); }); flow.start();
keepList('Bybit', bybitList, () => resubscribe('Bybit', BASICS.map(b => b + 'USDT'), 250, bybitFeed));
keepList('Gate', async () => { await gateSpecs(); flow.specs(okx, gate); }); startGate();
keepList('Kraken', krakenList); keepList('dYdX', dydxList); keepList('Lighter', lighterList);
