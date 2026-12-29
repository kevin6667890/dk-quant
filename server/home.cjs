'use strict';
// Home-page quotes, live candles and Binance's REST data for the page, over the same connection as liq.cjs, plus the
// page's own health reports (which view, how long, how much it holds), kept to find out why iPadOS ends the page.
const fs = require('fs'), crypto = require('crypto');
const REST = process.env.BINANCE_REST || 'https://fapi.binance.com', BWS = process.env.BINANCE_WS || 'wss://fstream.binance.com';
const TICK = 100, WARM_MS = 10 * 60000, MAX_COINS = 40, MAX_CANDLES = 24, J = JSON.stringify;
const INTERVALS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];
const isSym = s => typeof s === 'string' && /^[A-Z0-9]{2,20}USDT$/.test(s);
// Health reports are read with a key; only its SHA-256 is stored here.
const KEY_HASH = 'b4c406eb01195cc79997468dbaf915985908069def0a51dafd54f5bf93a29804';

// api: { connect, drop, links, log, sendTo, clients(), file }
module.exports = function createHome(api) {
  const { connect, drop, links, log, sendTo } = api, coins = new Map(), candles = new Map();

  // ---- Quotes: per 100 ms the fills that set the high, the low and the last price, so no spike is lost ----
  function coin(s) {
    let c = coins.get(s); if (c) return c; if (coins.size >= MAX_COINS) return null;
    c = { s, key: 'q:' + s, usedAt: Date.now(), hi: null, lo: null, last: null, tick: null, tickNew: false, lastAll: null }; coins.set(s, c); const l = s.toLowerCase();
    connect(c.key, c.key, {
      url: `${BWS}/market/stream?streams=${l}@aggTrade/${l}@ticker`, stale: 60000, calm: true,
      handle: x => {
        const q = x.data || x; if (q.s !== s) return;
        if (q.e === 'aggTrade') { const f = [+q.p, q.T, q.a, q.l]; if (!(f[0] > 0)) return; api.onTrade?.(s, f[0]); if (!c.hi || f[0] > c.hi[0]) c.hi = f; if (!c.lo || f[0] < c.lo[0]) c.lo = f; c.last = c.lastAll = f; }
        else if (q.e === '24hrTicker') { c.tick = [+q.c, q.E]; c.tickNew = true; }
      },
    });
    return c;
  }
  const lags = [];
  setInterval(() => {
    const now = Date.now(), rows = new Map();
    for (const c of coins.values()) {
      if (c.last || c.tickNew) {
        const f = c.last ? [...new Set([c.hi, c.lo, c.last])].sort((a, b) => a[2] - b[2]) : [];
        if (c.last && lags.push(now - c.last[1]) > 300) lags.shift();
        rows.set(c.s, [c.s, f, c.tickNew ? c.tick : 0]); c.hi = c.lo = c.last = null; c.tickNew = false;
      }
    }
    if (!rows.size) return; const texts = new Map();
    for (const ws of api.clients()) {
      if (!ws.homeSyms?.length || ws.bufferedAmount > 262144) continue; const k = ws.homeKey; let t = texts.get(k);
      if (t === undefined) { const x = ws.homeSyms.filter(s => rows.has(s)).map(s => rows.get(s)); texts.set(k, t = x.length ? J({ k: 'q', n: now, x }) : ''); }
      if (t) sendTo(ws, t);
    }
  }, TICK);

  // ---- Live candles ----
  function candle(s, i) {
    const key = s + '|' + i; let c = candles.get(key); if (c) return c; if (candles.size >= MAX_CANDLES) { // the one that nobody has watched for longest goes
      const all = [...api.clients()], idle = [...candles].filter(([k]) => !all.some(w => w.homeCandles?.includes(k))).sort((a, b) => a[1].usedAt - b[1].usedAt)[0]; if (!idle) return null; const r = links.get(idle[1].key); if (r) drop(r); candles.delete(idle[0]);
    }
    c = { key: 'k:' + key, name: key, usedAt: Date.now(), last: null, opened: false }; candles.set(key, c);
    const to = (t, last) => { for (const ws of api.clients()) if (ws.homeCandles?.includes(key) && (last || ws.bufferedAmount < 262144)) sendTo(ws, t); }; // last: a finished candle comes only once
    connect(c.key, c.key, {
      url: `${BWS}/market/ws/${s.toLowerCase()}@kline_${i}`, stale: 300000,
      open: () => { if (c.opened) to(J({ k: 'g', s, i })); c.opened = true; }, // after a gap the page re-reads the last candles
      handle: q => { const k = q.k; if (!k || q.s !== s) return; c.last = J({ k: 'k', s, i, e: q.E, x: [k.t, k.o, k.h, k.l, k.c, k.v, k.q, k.Q, k.x ? 1 : 0, k.L] }); to(c.last, k.x); },
    });
    return c;
  }
  setInterval(() => {
    const now = Date.now(), all = [...api.clients()], held = api.held?.() || new Set(); for (const s of held) coin(s); // coins the phones are waiting for
    for (const [s, c] of coins) if (held.has(s) || all.some(w => w.homeSyms?.includes(s))) c.usedAt = now; else if (now - c.usedAt > WARM_MS) { const r = links.get(c.key); if (r) drop(r); coins.delete(s); }
    for (const [k, c] of candles) if (all.some(w => w.homeCandles?.includes(k))) c.usedAt = now; else if (now - c.usedAt > WARM_MS) { const r = links.get(c.key); if (r) drop(r); candles.delete(k); }
    for (const [k, e] of cache) if (e.at && now - e.at > 600000) cache.delete(k);
  }, 5000);
  function watch(ws, syms, list) {
    ws.homeSyms = [...new Set((Array.isArray(syms) ? syms : []).filter(isSym))].slice(0, 30); ws.homeKey = J(ws.homeSyms);
    const old = ws.homeCandles || []; ws.homeCandles = [];
    for (const x of (Array.isArray(list) ? list : []).slice(0, 4)) if (Array.isArray(x) && isSym(x[0]) && INTERVALS.includes(x[1])) { const c = candle(x[0], x[1]); if (!c) continue; ws.homeCandles.push(c.name); if (c.last && !old.includes(c.name) && links.get(c.key)?.state === '已连接') sendTo(ws, c.last); }
    const x = []; for (const s of ws.homeSyms) { const c = coin(s); if (c && (c.lastAll || c.tick)) x.push([s, c.lastAll ? [c.lastAll] : [], c.tick || 0]); }
    if (x.length) sendTo(ws, J({ k: 'q', n: Date.now(), x }));
  }

  // ---- Binance REST for the page: only the listed public reads; the same question asked at once is fetched once ----
  const ALLOW = { '/fapi/v1/klines': ['symbol', 'interval', 'limit', 'startTime', 'endTime'], '/fapi/v1/ticker/24hr': ['symbol', 'symbols'], '/fapi/v1/exchangeInfo': [], '/futures/data/openInterestHist': ['symbol', 'period', 'limit'] };
  const KEEP = { '/fapi/v1/ticker/24hr': 1500, '/fapi/v1/exchangeInfo': 240000, '/futures/data/openInterestHist': 5000 };
  const cache = new Map(), rest = { n: 0, failed: 0, issue: '', until: 0 }, unlisted = new Map(); // contracts Binance says it doesn't have: asked again after six hours
  function load(url, keep, shape) {
    const old = cache.get(url); if (old && (!old.at || Date.now() - old.at < keep)) return old.p;
    const sym = new URL(url, 'http://x').searchParams.get('symbol'); if (sym && Date.now() - (unlisted.get(sym) || 0) < 21600000) return Promise.reject(Error('HTTP 400'));
    if (Date.now() < rest.until) return Promise.reject(Error('waiting for Binance rate limit'));
    rest.n++; const e = { at: 0 }; cache.set(url, e);
    e.p = fetch(REST + url, { signal: AbortSignal.timeout(8000) }).then(async r => {
      if (r.status === 429 || r.status === 418) rest.until = Date.now() + 1000 * Math.min(600, Math.max(30, +r.headers.get('retry-after') || 60));
      if (r.status === 400 && sym && (await r.json().catch(() => null))?.code === -1121) { if (unlisted.size > 500) unlisted.clear(); unlisted.set(sym, Date.now()); throw Error('HTTP 400'); }
      if (!r.ok) throw Error('HTTP ' + r.status); const d = await r.json(); return shape ? shape(d) : d;
    });
    e.p.then(() => { e.at = Date.now(); if (!keep) cache.delete(url); }, x => { if (!unlisted.has(sym)) { rest.failed++; rest.issue = x.message; } if (cache.get(url) === e) cache.delete(url); });
    return e.p;
  }
  // The contract list is several MB; the page uses five fields of it.
  const thin = d => ({ symbols: d.symbols.filter(q => q.quoteAsset === 'USDT').map(q => ({ symbol: q.symbol, contractType: q.contractType, quoteAsset: q.quoteAsset, status: q.status, filters: (q.filters || []).filter(f => f.filterType === 'PRICE_FILTER').map(f => ({ filterType: f.filterType, tickSize: f.tickSize })) })) });
  async function answer(path) {
    const u = new URL(String(path), 'http://x'), names = ALLOW[u.pathname]; if (!names) throw Error('not served');
    for (const [k, v] of u.searchParams) if (!names.includes(k) || !(k === 'symbols' ? /^[A-Z0-9,]{1,600}$/ : /^[A-Za-z0-9]{1,24}$/).test(v)) throw Error('not served');
    const keep = KEEP[u.pathname] || 0;
    if (u.pathname.endsWith('exchangeInfo')) return load(u.pathname, keep, thin);
    if (u.searchParams.has('symbols')) { const want = new Set(u.searchParams.get('symbols').split(',')); return (await load(u.pathname, keep)).filter(q => want.has(q.symbol)); }
    return load(u.pathname + '?' + u.searchParams, keep);
  }
  async function ask(ws, q) {
    const id = q.i; if (!Number.isInteger(id)) return; const now = Date.now();
    if (now - (ws.restAt || 0) > 60000) { ws.restAt = now; ws.restN = 0; }
    try { if (++ws.restN > 240) throw Error('too many requests'); const d = await answer(q.p); sendTo(ws, J({ k: 'r', i: id, d })); }
    catch (e) { sendTo(ws, J({ k: 'r', i: id, err: e.message })); }
  }

  // ---- Page health reports ----
  let pages = []; try { pages = JSON.parse(fs.readFileSync(api.file, 'utf8')); if (!Array.isArray(pages)) pages = []; } catch { }
  let dirty = false; const text = (v, n) => String(v ?? '').replace(/[^\p{L}\p{N} .|:_/-]/gu, '').slice(0, n);
  function report(ws, q) {
    const now = Date.now(), id = text(q.id, 24); if (!id) return; let p = pages.find(x => x.id === id);
    if (!p) { p = { id, dev: text(q.dev, 12), ver: text(q.ver, 8), first: now, up0: +q.up || 0, trend: [], recent: [] }; pages.push(p); while (pages.length > 60) api.gone?.(pages.shift()); }
    const c = {}; for (const [k, v] of Object.entries(q.c || {}).slice(0, 24)) if (/^\w{1,12}$/.test(k)) c[k] = typeof v === 'number' && Number.isFinite(v) ? v : text(v, 80);
    const s = { t: now, up: Math.round(+q.up || 0), view: text(q.view, 60), ...(q.hid ? { hid: 1 } : {}), ...c };
    // Errors of the page's own code: [time, message, place, how often]; w: of the run before, sent late.
    if (Array.isArray(q.e)) for (const x of q.e.slice(0, 5)) { if (!Array.isArray(x)) continue; const m = text(x[1], 200), at = text(x[2], 80), l = p.errs ||= [], old = l.find(y => y[1] === m && y[2] === at); if (old) { old[0] = +x[0] || now; old[3] = +x[3] || 1; } else if (l.length < 30) l.push([+x[0] || now, m, at, +x[3] || 1, ...(x[4] ? ['before'] : [])]); }
    p.last = now; p.end = q.bye ? 'clean' : ''; delete p.closedAt; ws.page = p; p.recent.push(s); if (p.recent.length > 18) p.recent.shift();
    if (!p.trend.length || now - p.trend.at(-1).t >= 300000) { p.trend.push(s); if (p.trend.length > 150) p.trend.shift(); } dirty = true;
  }
  function closed(ws) { const p = ws.page; if (p && p.end !== 'clean') { p.end = 'cut'; p.closedAt = Date.now(); dirty = true; } }
  function save() { if (!dirty) return; dirty = false; try { fs.writeFileSync(api.file + '.tmp', J(pages)); fs.renameSync(api.file + '.tmp', api.file); } catch (e) { log('pages not saved', e.message); } }
  setInterval(save, 20000);

  return {
    message(ws, q) {
      if (q.op === 'rest') { ask(ws, q); return true; }
      if (q.op === 'me') { report(ws, q); return true; }
      if (q.op === 'home') { watch(ws, q.s, q.c); return true; }
      return false;
    },
    closed, save,
    read: url => load(url, 0), coins: () => [...coins.keys()],
    pages: key => crypto.createHash('sha256').update(String(key)).digest('hex') === KEY_HASH ? pages : null,
    status() {
      const g = [...lags].sort((a, b) => a - b), l = [...links.values()].filter(r => /^[qk]:/.test(r.key));
      return { coins: coins.size, candles: [...candles.keys()], up: l.filter(r => r.state === '已连接').length + '/' + l.length, drops: l.reduce((n, r) => n + (r.drops || 0), 0), lagP50: g[g.length >> 1] ?? null, lagP95: g[Math.floor(g.length * .95)] ?? null, rest: { asked: rest.n, failed: rest.failed, issue: rest.issue, unlisted: unlisted.size }, pages: pages.length };
    },
  };
};
