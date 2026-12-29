'use strict';
// Home-page quotes and live candles. Since program 67 in the process that talks to the pages (front.cjs): before, they came from the
// other one, and every pause of the liquidations, accounts and files stopped all prices at once.
const BWS = process.env.BINANCE_WS || 'wss://fstream.binance.com';
const TICK = 100, WARM_MS = 10 * 60000, MAX_COINS = 40, MAX_CANDLES = 24, J = JSON.stringify;
const INTERVALS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'];
const isSym = s => typeof s === 'string' && /^[A-Z0-9]{2,20}USDT$/.test(s);

// api: { connect, drop, links, sendTo, clients(), held() -> coins the phones wait for, onTrades([[coin, price]...]) their prices, every 100 ms }
module.exports = function createQuotes(api) {
  const { connect, drop, links, sendTo } = api, coins = new Map(), candles = new Map();

  // ---- Quotes: per 100 ms the fills that set the high, the low and the last price, so no spike is lost ----
  function coin(s) {
    let c = coins.get(s); if (c) return c; if (coins.size >= MAX_COINS) return null;
    c = { s, key: 'q:' + s, usedAt: Date.now(), hi: null, lo: null, last: null, tick: null, tickNew: false, lastAll: null }; coins.set(s, c); const l = s.toLowerCase();
    connect(c.key, c.key, {
      url: `${BWS}/market/stream?streams=${l}@aggTrade/${l}@ticker`, stale: 60000, calm: true,
      handle: x => {
        const q = x.data || x; if (q.s !== s) return;
        if (q.e === 'aggTrade') { const f = [+q.p, q.T, q.a, q.l]; if (!(f[0] > 0)) return; if (!c.hi || f[0] > c.hi[0]) c.hi = f; if (!c.lo || f[0] < c.lo[0]) c.lo = f; c.last = c.lastAll = f; }
        else if (q.e === '24hrTicker') { c.tick = [+q.c, q.E]; c.tickNew = true; }
      },
    });
    return c;
  }
  const lags = [];
  setInterval(() => {
    const now = Date.now(), rows = new Map(), held = api.held?.(), told = [];
    for (const c of coins.values()) {
      if (c.last || c.tickNew) {
        const f = c.last ? [...new Set([c.hi, c.lo, c.last])].sort((a, b) => a[2] - b[2]) : []; if (held?.has(c.s)) for (const x of f) told.push([c.s, x[0]]);
        if (c.last && lags.push(now - c.last[1]) > 300) lags.shift();
        rows.set(c.s, [c.s, f, c.tickNew ? c.tick : 0]); c.hi = c.lo = c.last = null; c.tickNew = false;
      }
    }
    if (told.length) api.onTrades(told); if (!rows.size) return; const texts = new Map();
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
  }, 5000);
  function watch(ws, syms, list) {
    ws.homeSyms = [...new Set((Array.isArray(syms) ? syms : []).filter(isSym))].slice(0, 30); ws.homeKey = J(ws.homeSyms);
    const old = ws.homeCandles || []; ws.homeCandles = [];
    for (const x of (Array.isArray(list) ? list : []).slice(0, 4)) if (Array.isArray(x) && isSym(x[0]) && INTERVALS.includes(x[1])) { const c = candle(x[0], x[1]); if (!c) continue; ws.homeCandles.push(c.name); if (c.last && !old.includes(c.name) && links.get(c.key)?.state === '已连接') sendTo(ws, c.last); }
    const x = []; for (const s of ws.homeSyms) { const c = coin(s); if (c && (c.lastAll || c.tick)) x.push([s, c.lastAll ? [c.lastAll] : [], c.tick || 0]); }
    if (x.length) sendTo(ws, J({ k: 'q', n: Date.now(), x }));
  }

  return {
    watch, coins: () => [...coins.keys()],
    status() {
      const g = [...lags].sort((a, b) => a - b), l = [...links.values()].filter(r => /^[qk]:/.test(r.key));
      return { coins: coins.size, candles: [...candles.keys()], up: l.filter(r => r.state === '已连接').length + '/' + l.length, drops: l.reduce((n, r) => n + (r.drops || 0), 0), lagP50: g[g.length >> 1] ?? null, lagP95: g[Math.floor(g.length * .95)] ?? null };
    },
  };
};
