'use strict';
// Listens to announcements and records the market after a delisting; a program of its own, started by event.cjs. If it ends, nothing else
// does. Public data only: no keys, no orders. What a recording would have earned is worked out afterwards by event-book.cjs.
// Files in DK_EVENT: news-<day>.jsonl (all that was heard, with the time it got here), lag.jsonl (how late every announcement of Binance came),
// results.jsonl (one line per delisting), tape/<event>/ (recordings), state.json. To the parent: { status }, { log }.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { spawn } = require('child_process'), B = require('./event-book.cjs');
const DIR = process.env.DK_EVENT, F = n => path.join(DIR, n), J = JSON.stringify, MIN = 60000, HOUR = 60 * MIN, born = Date.now(), TAPE = F('tape'), MAX = 200e6, HEAP = 8e6;
fs.mkdirSync(TAPE, { recursive: true }); const say = q => { if (process.connected) process.send(q, () => { }); }, log = (...a) => say({ log: ['event:', ...a].map(x => x?.message || String(x)).join(' ') }), sleep = ms => new Promise(ok => setTimeout(ok, ms));
const SWAP = Object.entries(JSON.parse(process.env.DK_EVENT_HOSTS || '{}')), at = u => { for (const [a, b] of SWAP) if (u.startsWith(a)) return b + u.slice(a.length); return u; }; // tests: invented exchanges
const TUNE = { every: 5000, specs: HOUR, test: 90000, tail: 15 * MIN, settle: 10 * MIN, catch: 1000, ...JSON.parse(process.env.DK_EVENT_TUNE || '{}') };
const faults = {}, fault = (k, e) => { faults[k] = { t: Date.now(), n: (faults[k]?.n || 0) + 1, s: String(e?.message || e).slice(0, 120) }; }, tried = async (k, f) => { try { const r = await f(); if (faults[k]) faults[k].ok = Date.now(); return r; } catch (e) { fault(k, e); } };
const append = (f, x) => { try { fs.appendFileSync(F(f), J(x) + '\n'); } catch (e) { fault('文件', e); } }, lines = f => { try { return fs.readFileSync(F(f), 'utf8').split('\n').flatMap(l => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }); } catch { return []; } };

// A host that says "too much" is left alone for a while; Binance counts for the whole address, and the board needs it more.
const hosts = new Map();
async function get(url, headers, text) {
  const h = new URL(url).host, o = hosts.get(h) || { until: 0 }; hosts.set(h, o); if (Date.now() < o.until) throw Error(h + ' is left alone');
  const r = await fetch(at(url), { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Mozilla/5.0 (dk-quant)', ...headers } }), w = +r.headers.get('x-mbx-used-weight-1m'); if (w) o.weight = w;
  if (r.status === 429 || r.status === 418 || r.status === 403) { o.until = Date.now() + Math.max(+r.headers.get('retry-after') * 1000 || 0, r.status === 429 ? MIN : 10 * MIN); throw Error(h + ' HTTP ' + r.status); } if (!r.ok) throw Error(h + ' HTTP ' + r.status);
  const t = await r.text(); if (text) return t; const q = JSON.parse(t), code = q?.retCode ?? q?.code; if (code != null && +code !== 0) throw Error(h + ' ' + String(q.retMsg || q.msg || q.message || code).slice(0, 80)); return q;
}

// ---- State: what has been recorded already, what is being recorded, what is waited for ----
let state = { v: 1, since: born, alive: born, done: [], active: [], arts: [], got: {} }; try { const s = JSON.parse(fs.readFileSync(F('state.json'), 'utf8')); if (s.v === 1) state = { ...state, ...s }; } catch { /* the first time */ }
const wasAlive = state.alive; function save() { state.alive = Date.now(); try { fs.writeFileSync(F('state.new'), J(state)); fs.renameSync(F('state.new'), F('state.json')); } catch (e) { fault('文件', e); } }
const clocks = {}; let results = lines('results.jsonl'), lags = lines('lag.jsonl').slice(-3000), offset = null, test = null, dropped = 0;

// ---- Connections ----
const { links, connect, drop } = require('./link.cjs')({ dropped: (v, why) => { if (v === 'Tree News') feedLost(why); else lost(v); } });
const V = require('./arb-venues.cjs')({ get, log, connect, drop: k => { const r = links.get(k); if (r) drop(r); }, cut() { }, ws: Object.fromEntries([['Binance', 'wss://fstream.binance.com/public/ws'], ['Bybit', 'wss://stream.bybit.com/v5/public/linear'], ['OKX', 'wss://ws.okx.com:8443/ws/v5/public']].map(([v, u]) => [v, at(u)])), book: (v, c, b, a, t) => onBook(v, c, b, a, t),
  keep: v => [...tapes.values()].flatMap(t => t.ev.venues?.[v] || []) }); // the contract as it was when the news came, until the sums are done
const VENUES = ['Binance', 'Bybit', 'OKX'];

// ---- Recording: one packed file per coin and exchange, a new one after every start ----
const tapes = new Map(); // event id -> { ev, dir, series: Map('Binance|ABC' -> series), full }
let waiting = 0;
function series(t, v, c) {
  const key = v + '|' + c; let s = t.series.get(key); if (s) return s; let n = 1; while (fs.existsSync(path.join(t.dir, `${v}-${c}.${n}.gz`))) n++;
  const file = fs.createWriteStream(path.join(t.dir, `${v}-${c}.${n}.gz`)), z = zlib.createGzip({ level: 5, memLevel: 7 }); z.pipe(file); for (const x of [z, file]) x.on('error', e => fault('录音', e)); s = { v, c, z, file, book: 0, bid: 0, missing: 0 }; t.series.set(key, s); return s;
}
function write(t, s, x, must) { // never piles up in memory: what does not fit is left out and noted as a gap
  if (!must && (waiting > HEAP || s.missing)) { if (waiting > HEAP / 2) { s.missing ||= Date.now(); dropped++; return; } const g = ['g', s.missing - 1000, Date.now()]; s.missing = 0; write(t, s, g, true); }
  s.z.write(J(x) + '\n');
}
setInterval(() => { waiting = 0; for (const t of tapes.values()) { let size = 0; for (const s of t.series.values()) { waiting += s.z.writableLength + s.z.readableLength + s.file.writableLength; size += s.file.bytesWritten; } t.size = size; if (size > MAX && !t.full) { t.full = true; fault('录音', '超过 200 MB，只录成交'); } } }, 500).unref();
setInterval(() => { for (const t of tapes.values()) for (const s of t.series.values()) s.z.flush(zlib.constants.Z_SYNC_FLUSH); if (state.active.length) save(); }, 5000).unref();
const holding = (v, c) => [...tapes.values()].filter(t => !t.closed && t.ev.venues[v]?.some(x => x.coin === c));
function onBook(v, c, b, a, t) { // everything in the first three minutes; then once a second, and at once when the price has moved
  const now = Date.now(); for (const p of holding(v, c)) { const s = series(p, v, c), bid = b[0]?.[0] || 0, early = now - p.ev.seen < 3 * MIN; if (p.full || !early && now - s.book < 1000 && !(now - s.book >= 200 && Math.abs(bid / (s.bid || bid) - 1) > .005)) continue; s.book = now; s.bid = bid; const n = early ? 40 : 20; write(p, s, ['b', now, t, b.slice(0, n), a.slice(0, n)]); }
}
const onTrade = (v, id, p, t, sold, n) => { const x = V.spec[v].get(id), now = Date.now(); if (!x) return; for (const q of holding(v, x.coin)) write(q, series(q, v, x.coin), ['t', +t, +p / x.f, sold ? 1 : 0, now, n]); };

// Trades by their own line, with one coin beside them that always trades, so a dead line is noticed.
const byId = v => { const m = new Map(); for (const x of V.spec[v].values()) m.set(x.id, x.coin); return m; }, ids = {}, lineAt = {}, broken = {};
const LINES = {
  Binance: { url: 'wss://fstream.binance.com/market/ws', pulse: 'LTCUSDT', subs: l => [J({ method: 'SUBSCRIBE', params: l.map(x => x.toLowerCase() + '@aggTrade'), id: 1 })], handle(q) { if (q.e === 'aggTrade') hear('Binance', q.s, q.p, q.T, q.m, q.a); } },
  Bybit: { url: 'wss://stream.bybit.com/v5/public/linear', pulse: 'LTCUSDT', ping: () => J({ op: 'ping' }), subs: l => l.map(x => J({ op: 'subscribe', args: ['publicTrade.' + x] })), handle(q) { if (q.topic?.startsWith('publicTrade.')) for (const a of q.data || []) hear('Bybit', a.s, a.p, a.T, a.S === 'Sell', a.i); } },
  OKX: { url: 'wss://ws.okx.com:8443/ws/v5/business', pulse: 'LTC-USDT-SWAP', ping: () => 'ping', subs: l => [J({ op: 'subscribe', args: l.map(x => ({ channel: 'trades-all', instId: x })) })], handle(q) { if (q.arg?.channel === 'trades-all' || q.arg?.channel === 'trades') for (const a of q.data || []) hear('OKX', a.instId, a.px, a.ts, a.side === 'sell', +a.tradeId); } },
};
function hear(v, id, p, t, sold, n) { lineAt[v] = Date.now(); const c = ids[v]?.get(id); if (c) onTrade(v, c, p, t, sold, n); }
function lost(k) { if (!k.startsWith('成交|')) return; const v = k.slice(3); broken[v] ||= Math.min(lineAt[v] || Date.now(), Date.now()) - 1000; }
function wants(v) { return [...new Set([...tapes.values()].filter(t => !t.closed).flatMap(t => (t.ev.venues[v] || []).map(x => x.coin)))]; }
const asked = {}; function lines_() { // brings the lines in step with what is being recorded
  for (const v of VENUES) {
    const l = wants(v), key = 'tr:' + v, same = l.slice().sort().join(); V.books(v, new Set(l)); if (asked[v] === same) continue; asked[v] = same; const o = links.get(key); if (!l.length) { if (o) drop(o); delete broken[v]; continue; }
    ids[v] = byId(v); broken[v] ||= Date.now() - 1000; const L = LINES[v]; lineAt[v] = Date.now();
    connect(key, '成交|' + v, { url: at(L.url), ping: L.ping, stale: 45000, pace: 60, subs: () => L.subs([...new Set([L.pulse, ...wants(v).map(c => V.spec[v].get(c)?.id).filter(Boolean)])]), handle: L.handle, open: () => { const since = broken[v]; delete broken[v]; if (since) setTimeout(() => { for (const c of wants(v)) for (const t of holding(v, c)) fill(t, v, c, since, Date.now()); }, 1500); } });
  }
}
// Trades of a stretch in which the line was down, asked from the exchange; what cannot be had is noted as a gap.
const PAST = {
  async Binance(x, a, b, put) { let l = await get(`https://fapi.binance.com/fapi/v1/aggTrades?symbol=${encodeURIComponent(x.id)}&startTime=${a}&endTime=${b}&limit=1000`); for (let n = 0; n < 40; n++) { for (const q of l) if (q.T <= b) put(q.p, q.T, q.m, q.a); if (l.length < 1000 || l.at(-1).T > b) return a; l = await get(`https://fapi.binance.com/fapi/v1/aggTrades?symbol=${encodeURIComponent(x.id)}&fromId=${l.at(-1).a + 1}&limit=1000`); if (!l.length) return a; } throw Error('too many trades'); },
  async Bybit(x, a, b, put) { const l = (await get(`https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=${encodeURIComponent(x.id)}&limit=1000`)).result.list; for (const q of l) if (+q.time >= a && +q.time <= b) put(q.price, q.time, q.side === 'Sell', q.execId); return l.length < 1000 ? a : Math.max(a, Math.min(...l.map(q => +q.time))); },
  async OKX(x, a, b, put) { let c = '', from = b; for (let n = 0; n < 30; n++) { const l = (await get(`https://www.okx.com/api/v5/market/history-trades?instId=${encodeURIComponent(x.id)}&limit=100${c ? '&after=' + c : ''}`)).data; for (const q of l) if (+q.ts >= a && +q.ts <= b) put(q.px, q.ts, q.side === 'sell', +q.tradeId); if (!l.length) return a; from = +l.at(-1).ts; c = l.at(-1).tradeId; if (from <= a) return a; await sleep(110); } return Math.min(b, from); },
};
async function fill(t, v, c, a, b) {
  const s = series(t, v, c), x = V.spec[v].get(c); let from = b, put = (p, T, sold, n) => { if (!t.closed) s.z.write(J(['t', +T, +p / x.f, sold ? 1 : 0, 0, n]) + '\n'); };
  for (let n = 0; n < 4 && from > a; n++) { try { from = await PAST[v](x, a, b, put); break; } catch (e) { fault(v + ' 补成交', e); await sleep(3000 * (n + 1)); } }
  if (from > a && !t.closed) write(t, s, ['g', a, from], true); else if (from <= a) t.filled = (t.filled || 0) + 1;
}
const SNAP = {
  Binance: async x => { const q = await get(`https://fapi.binance.com/fapi/v1/depth?symbol=${encodeURIComponent(x.id)}&limit=50`); return [q.T, q.bids, q.asks]; },
  Bybit: async x => { const q = (await get(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${encodeURIComponent(x.id)}&limit=50`)).result; return [q.cts || q.ts, q.b, q.a]; },
  OKX: async x => { const q = (await get(`https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(x.id)}&sz=50`)).data[0]; return [q.ts, q.bids, q.asks]; },
};
async function snap(t, v, c) { const x = V.spec[v].get(c), sent = Date.now(), [T, b, a] = await SNAP[v](x), f = l => l.map(r => [+r[0] / x.f, +r[1] * x.unit]); if (!t.closed) write(t, series(t, v, c), ['b', Date.now(), +T, f(b), f(a), sent], true); }
const HIGHS = {
  Binance: (x, a, b) => get(`https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(x.id)}&interval=1m&startTime=${a}&endTime=${b}&limit=500`).then(l => l.map(k => [+k[0], +k[2]])),
  Bybit: (x, a, b) => get(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(x.id)}&interval=1&start=${a}&end=${b}&limit=1000`).then(q => q.result.list.map(k => [+k[0], +k[2]])),
  async OKX(x, a, b) { const o = []; for (let c = b; c > a && o.length < 600;) { const l = (await get(`https://www.okx.com/api/v5/market/history-candles?instId=${encodeURIComponent(x.id)}&bar=1m&limit=100&after=${c}`)).data; if (!l.length) break; o.push(...l.map(k => [+k[0], +k[2]])); c = +l.at(-1)[0]; } return o; },
};

// ---- A delisting: from here on everything is written down ----
const isTest = ev => !!ev.test;
async function begin(ev) {
  const t = { ev, dir: path.join(TAPE, ev.id), series: new Map(), size: 0 }; tapes.set(ev.id, t); fs.mkdirSync(t.dir, { recursive: true });
  if (!ev.venues) {
    ev.venues = {}; await Promise.all(VENUES.map(async v => { if (!V.spec[v].size) await tried(v + ' 合约', () => V.specs(v)); const l = ev.coins.map(c => V.spec[v].get(B.split(c)[0])).filter(x => x && !x.rwa); if (l.length) { ev.venues[v] = l.map(x => ({ coin: x.coin, id: x.id, step: x.step, min: x.min, usd: x.usd, f: x.f, unit: x.unit, rwa: false, ends: x.ends > 1 ? x.ends : 0 })); lines_(); const from = Math.min(ev.release, ev.seen) - 15000; for (const x of l) { tried(v + ' 盘口', () => snap(t, v, x.coin)); setTimeout(() => fill(t, v, x.coin, from, Date.now()), 2500); } } }));
    fs.writeFileSync(path.join(t.dir, 'event.json'), J(ev)); log(isTest(ev) ? 'self-test' : 'DELISTING ' + ev.title, 'from', ev.src, 'after', ev.seen - ev.release, 'ms', VENUES.map(v => v + ' ' + (ev.venues[v]?.length || 0)).join(', '));
  } else { for (const v of VENUES) V.hold(v); lines_(); for (const v of VENUES) for (const x of ev.venues[v] || []) setTimeout(() => fill(t, v, x.coin, wasAlive - 10000, Date.now()), 2500); } // after a restart: what was missed
}
function delisting(title, src, seen, release, verified) {
  const coins = B.delist(title); if (!coins) return; const key = B.norm(title), old = state.active.find(e => e.key === key); if (old) { if (verified && !old.verified) { old.verified = true; old.release = release; old.until = release + B.HOLD + TUNE.tail; save(); } return; }
  if (state.done.includes(key)) { const r = verified && results.find(r => B.norm(r.title) === key && !r.verified); if (r) { r.verified = true; again(r, release).catch(e => fault('算账', e)); } return; }
  if (seen - release > 30 * MIN) return; const ev = { id: new Date(seen).toISOString().slice(0, 19).replace(/\D/g, '') + '-' + coins.slice(0, 3).join('-'), key, title, coins, src, seen, release, verified, until: release + B.HOLD + TUNE.tail };
  state.done = [...state.done, key].slice(-300); state.active.push(ev); save(); begin(ev).then(save).catch(e => fault('录音', e));
}
// The exchange's own time came only after the sums were done: B's minute, what counts as late and the delays hang on it, so all is worked out again.
async function again(old, release) { const dir = path.join(TAPE, old.id), f = path.join(dir, 'event.json'); let r = null; if (fs.existsSync(f)) { fs.writeFileSync(f, J({ ...JSON.parse(fs.readFileSync(f, 'utf8')), release, verified: true })); r = await count(dir); } r ||= { ...old, verified: true }; results = [...results.filter(x => x.id !== old.id), r]; append('results.jsonl', r); log('counted again', old.id); }
async function finish(t) {
  const ev = t.ev; t.closed = true; tapes.set(ev.id, t); for (const v of VENUES) V.hold(v); lines_();
  for (const v of VENUES) for (const c of ev.venues?.[v] || []) { const x = V.spec[v].get(c.coin), s = series(t, v, c.coin), a = Math.floor((ev.release - MIN) / MIN) * MIN; for (let n = 0; n < 3; n++) if (await tried(v + ' 分钟线', async () => { s.z.write(J(['k', (await HIGHS[v](x, a, ev.until)).map(k => [k[0], k[1] / x.f])]) + '\n'); return true; })) break; let paid = false; for (let n = 0; n < 3 && !paid; n++) paid = await tried(v + ' 资金费', async () => { s.z.write(J(['f', await V.settled(v, c.coin, a)]) + '\n'); return true; }); if (!paid) s.z.write(J(['x']) + '\n'); for (const o of clocks[v] || []) s.z.write(J(['o', ...o]) + '\n'); }
  await Promise.all([...t.series.values()].map(s => new Promise(ok => { s.file.on('close', ok); s.z.end(); setTimeout(ok, 20000).unref(); }))); fs.writeFileSync(path.join(t.dir, 'event.json'), J({ ...ev, dropped, filled: t.filled || 0 }));
  const r = await count(t.dir); tapes.delete(ev.id); if (isTest(ev)) { test = r ? { t: ev.seen, ok: VENUES.filter(v => ev.venues[v]).map(v => { const c = r.coins.find(c => c.venue === v), a = c.A || c.C; return [v, c.trades, c.books, c.gaps, a ? (a.usd ? `${a.why} ${a.usd.toFixed(0)}` : a.why) : '']; }), wait: ['A', 'B', 'C'].map(k => r.coins.find(c => c[k])?.[k].waited ?? null) } : { t: ev.seen, ok: [], issue: '没算出来' }; return; }
  if (r) { r.verified = ev.verified; results.push(r); append('results.jsonl', r); log('counted', ev.id, J(r.accounts)); state.active = state.active.filter(e => e.id !== ev.id); save(); } else { ev.failed = (ev.failed || 0) + 1; ev.counted = Date.now(); if (ev.failed > 5) { state.active = state.active.filter(e => e.id !== ev.id); fault('算账', ev.id + ' 算不出来，录音还在'); } save(); }
}
// The sums need the whole recording in memory for a moment, so they are done by a program of their own, at the lowest priority.
function count(dir) {
  return new Promise(ok => { let out = '', err = ''; const c = spawn('nice', ['-n', '19', process.execPath, '--max-old-space-size=300', path.join(__dirname, 'event-book.cjs'), dir], { stdio: ['ignore', 'pipe', 'pipe'] }), stop = setTimeout(() => c.kill('SIGKILL'), 5 * MIN); c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { err = (err + d).slice(-300); }); c.on('error', e => { clearTimeout(stop); fault('算账', e); ok(null); }); c.on('close', n => { clearTimeout(stop); try { if (n) throw Error(err || 'end ' + n); ok(JSON.parse(out)); } catch (e) { fault('算账', e); ok(null); } }); });
}
setInterval(() => { for (const t of tapes.values()) if (!t.closed && Date.now() > t.ev.until && t.ev.venues) finish(t).catch(e => fault('算账', e)); for (const e of state.active) if (e.failed && !tapes.has(e.id) && Date.now() - e.counted > 5 * MIN) { e.counted = Date.now(); finish({ ev: e, dir: path.join(TAPE, e.id), series: new Map() }).catch(x => fault('算账', x)); } V.silent(); }, 1000).unref();

// ---- What is heard ----
const day = t => new Date(t).toISOString().slice(0, 10), clip = (s, n) => String(s ?? '').slice(0, n), news = x => append('news-' + day(x.got) + '.jsonl', x);
const art = title => { const k = B.norm(title); let a = state.arts.find(x => x.k === k); if (!a) { state.arts.push(a = { k, title: clip(title, 300), at: Date.now() }); if (state.arts.length > 600) state.arts.shift(); } return a; };
function tree(q, from = 'tree') { // { title, source, url, time, ... }; Binance's own announcements carry the source 'Binance EN' and a link to the feed's own page
  const got = Date.now(), title = q.title || q.en; if (!title) return; heard.set(B.norm(title), got); if (heard.size > 500) heard.delete(heard.keys().next().value); news({ got, from, source: clip(q.source, 40), name: clip(q.sourceName, 40) || undefined, title: clip(title, 600), url: clip(q.url || q.link, 300), t: +q.time || null, coins: (q.symbols || []).slice?.(0, 12) }); if (from === 'tree') treeAt = got;
  if (q.source !== 'Binance EN') return; const a = art(q.en || title), t = +q.time || got; if (a.tree == null) { a.tree = got; a.stamp = t; } delisting(q.en || title, from, got, a.release || t, !!a.release);
}
// A pause of the feed counts once, however many tries it takes to get back in. While it lasts, and three times after, its list is read instead;
// what comes that way got here late and is noted with the time it really got here.
let pause = 0, pauses = 0, pausedMs = 0; const heard = new Map(), catching = () => tried('Tree 补漏', async () => { const l = await get('https://news.treeofalpha.com/api/news?limit=60'); for (const x of l.reverse()) if (+x.time > Math.max(born, (pause || lastPause) - MIN) && !heard.has(B.norm(x.title || x.en))) { caughtUp++; tree(x, 'tree-list'); } });
let lastPause = 0, caughtUp = 0; function feedLost(why) { if (pause) return; pause = lastPause = Date.now(); pauses++; log('the feed is down:', why || 'closed'); }
function feedBack() { if (!pause) return; const ms = Date.now() - pause; pausedMs += ms; pause = 0; log('the feed is back after', Math.round(ms / 1000), 's'); for (const s of [2, 60, 400]) setTimeout(catching, s * TUNE.catch).unref(); }
setInterval(() => { if (pause && Date.now() - pause > 4 * TUNE.catch) catching(); }, 6 * TUNE.catch).unref();
let treeAt = 0; connect('tree', 'Tree News', { url: at('wss://news.treeofalpha.com/ws'), most: 3000, open: ws => { setTimeout(() => { if (ws.readyState === 1) feedBack(); }, 2500); }, // in again and thrown out at once is still the same pause
  headers: { 'User-Agent': 'Mozilla/5.0' }, handle: q => { for (const x of Array.isArray(q) ? q : [q]) tree(x); } });
const CATS = [161, 48, 49]; let turn = 0;
async function page() { // the exchange's own list: kept for up to two minutes on the way, but complete
  const cat = CATS[turn++ % CATS.length], q = await get(`https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&catalogId=${cat}&pageNo=1&pageSize=20`), got = Date.now(); pageAt = got;
  for (const c of q.data?.catalogs || []) for (const x of c.articles || []) { const t = +x.releaseDate; if (!(t > Math.max(born - B.LATE, got - 2 * 24 * HOUR)) && !state.arts.some(a => a.k === B.norm(x.title) && !a.release)) continue; const a = art(x.title); if (a.release) continue; a.release = t; a.cat = cat; a.page = got; news({ got, from: 'binance', cat, title: clip(x.title, 600), t }); delisting(x.title, 'page', got, t, true); }
}
let pageAt = 0; setInterval(() => { tried('币安公告', page); }, TUNE.every);
// Ten minutes after an announcement it is settled how late it came, or that it never did. Only those that came out while this program was listening.
function settle() { const now = Date.now(); for (const a of state.arts) if (a.release && !a.told && now - a.release > TUNE.settle) { a.told = true; if (a.release < born) continue; const x = { t: a.release, cat: a.cat, title: a.title, tree: a.tree ? a.tree - a.release : null, stamp: a.stamp ? a.stamp - a.release : null, page: a.page - a.release }; lags.push(x); append('lag.jsonl', x); } state.arts = state.arts.filter(a => now - (a.release || a.at) < 3 * 24 * HOUR); }
setInterval(settle, 5000).unref();
// The others are only written down. f() -> [[title, link, time]]
const rss = s => [...s.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(m => { const g = k => (new RegExp('<' + k + '[^>]*>([\\s\\S]*?)</' + k + '>').exec(m[0])?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim(); return [g('title'), g('link'), Date.parse(g('pubDate')) || null]; });
const OTHERS = {
  okx: [10000, async () => (await get('https://www.okx.com/api/v5/support/announcements?page=1')).data.flatMap(p => p.details).map(a => [a.title, a.url, +a.pTime])],
  bitget: [10000, async () => (await get('https://api.bitget.com/api/v2/public/annoucements?language=en_US')).data.list.map(a => [a.annTitle, a.annUrl, +a.cTime])],
  fed: [30000, async () => rss(await get('https://www.federalreserve.gov/feeds/press_all.xml', {}, true))],
  nvidia: [30000, async () => rss(await get('https://nvidianews.nvidia.com/releases.xml', {}, true))],
};
for (const [k, [ms, f]] of Object.entries(OTHERS)) { const look = async () => { await tried(k + ' 公告', async () => { const l = await f(), got = Date.now(), old = state.got[k]; const names = l.map(x => B.norm(x[0]) + '|' + (x[2] || '')); if (old) l.forEach((x, i) => { if (!old.includes(names[i])) news({ got, from: k, title: clip(x[0], 600), url: clip(x[1], 300), t: x[2] || null }); }); state.got[k] = [...new Set([...names, ...old || []])].slice(0, 150); }); setTimeout(look, ms).unref(); }; setTimeout(look, 3000).unref(); }
// Every exchange's clock against ours, [ahead by ms, way there and back]: the last six of each go into every recording.
const TIME = { Binance: ['https://fapi.binance.com/fapi/v1/time', q => q.serverTime], Bybit: ['https://api.bybit.com/v5/market/time', q => q.result.timeNano / 1e6], OKX: ['https://www.okx.com/api/v5/public/time', q => +q.data[0].ts] };
async function clock() { for (const v of VENUES) await tried(v + ' 时钟', async () => { for (let i = 0; i < 2; i++) { const a = Date.now(), t = TIME[v][1](await get(TIME[v][0])), b = Date.now(); if (!(t > 1e12)) throw Error('no time'); if (i) clocks[v] = [...clocks[v] || [], [Math.round(t - (a + b) / 2), b - a]].slice(-6); } }); offset = Object.fromEntries(VENUES.map(v => [v, clocks[v]?.at(-1)?.[0] ?? null])); }

// ---- Running ----
(async () => { for (;;) { for (const v of VENUES) await tried(v + ' 合约', () => V.specs(v)); await sleep(TUNE.specs); } })();
clock(); setInterval(clock, 10 * MIN).unref(); setInterval(save, 10000).unref();
for (const ev of state.active) if (Date.now() < ev.until + MIN) begin(ev).catch(e => fault('录音', e)); else if (ev.venues) { ev.failed ||= 1; ev.counted = 0; } else state.active = state.active.filter(e => e !== ev);
// The whole way once with a coin on which nothing happens: at the start and once a day. It is never part of the results.
let tested = 0; function selfTest() { if (!TUNE.test || state.active.length || tapes.has('test') || Date.now() - tested < 24 * HOUR) return; tested = Date.now(); fs.rmSync(path.join(TAPE, 'test'), { recursive: true, force: true }); const now = Date.now(); begin({ id: 'test', test: true, title: 'test', coins: ['LTC'], src: 'test', seen: now, release: now - 2000, verified: false, hold: 30000, wait: 10000, until: now + 60000 }).catch(e => fault('自检', e)); }
setTimeout(() => { selfTest(); setInterval(selfTest, Math.min(10 * MIN, (TUNE.test || MIN) * 5)).unref(); }, TUNE.test || 1).unref();
let tapeMB = 0; function weigh() { let n = 0; try { for (const d of fs.readdirSync(TAPE)) for (const f of fs.readdirSync(path.join(TAPE, d))) n += fs.statSync(path.join(TAPE, d, f)).size; } catch { } tapeMB = Math.round(n / 1e6); } weigh(); setInterval(weigh, 10 * MIN).unref();
let cpu = process.cpuUsage(), cpuAt = Date.now(), high = 0; setInterval(() => {
  const m = process.memoryUsage(), mb = Math.round(m.rss / 1048576), c = process.cpuUsage(cpu), pct = Math.round((c.user + c.system) / 10 / (Date.now() - cpuAt) * 10) / 10; cpu = process.cpuUsage(); cpuAt = Date.now(); const now = Date.now(), T = links.get('tree'), late = B.lateness(lags.filter(x => now - x.t < 45 * 24 * HOUR));
  say({ status: { mb, heap: Math.round(m.heapUsed / 1048576), cpu: pct, rv: B.RV, since: state.since, tree: { up: T?.state === '已连接', pauses, pausedSec: Math.round((pausedMs + (pause ? now - pause : 0)) / 1000), caughtUp, lastSec: treeAt ? Math.round((now - treeAt) / 1000) : null, issue: T?.issue || '' }, pageSec: pageAt ? Math.round((now - pageAt) / 1000) : null, clock: offset, lag: late, last: lags.slice(-5).map(x => [x.title.slice(0, 60), x.tree, x.page]), specs: VENUES.map(v => V.spec[v].size), now: [...tapes.values()].filter(t => !isTest(t.ev)).map(t => [t.ev.id, t.ev.seen - t.ev.release, Math.round(t.size / 1e6)]), accounts: B.totals(results), results: results.slice(-4).map(r => [r.id, r.seen - r.release, r.accounts]), test, dropped, tapeMB, issue: tapeMB > 5000 ? '录音超过 5 GB' : '', faults: Object.fromEntries(Object.entries(faults).slice(-10)) } });
  high = mb > 200 ? high + 1 : 0; if (high > 3) { log('stops: memory', mb); end(); }
}, 10000);
let ending = false; function end() { if (ending) return; ending = true; save(); const l = [...tapes.values()].flatMap(t => [...t.series.values()]); Promise.all(l.map(s => new Promise(ok => { s.file.on('close', ok); s.z.end(); }))).then(() => process.exit(0)); setTimeout(() => process.exit(0), 1500); }
process.on('disconnect', end); for (const s of ['SIGTERM', 'SIGINT']) process.on(s, end); process.on('unhandledRejection', e => fault('程序', e));
