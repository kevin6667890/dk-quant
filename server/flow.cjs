'use strict';
// Order book, trade tape and one-hour taker ratio for the charts being watched. Four venues are merged here with the
// same rules the page uses on its own (mergedVenueBook / groupBook in index.html), and only the visible rows are sent.
const REST = process.env.BINANCE_REST || 'https://fapi.binance.com', BWS = process.env.BINANCE_WS || 'wss://fstream.binance.com';
const ALWAYS = (process.env.FLOW_ALWAYS ?? 'BTCUSDT,ETHUSDT').split(',').filter(Boolean);
const ROWS = 5, TICK = 100, WARM_MS = 10 * 60000, MAX_SYMBOLS = 12, STALE_BOOK = 6000, MIN = 60000;
const VENUES = ['Binance', 'OKX', 'Bybit', 'Bitget'];
const J = JSON.stringify;

const bookStep = p => p >= 10000 ? 50 : p >= 500 ? 5 : p >= 20 ? 0.5 : p >= 2 ? 0.05 : p >= 0.2 ? 0.005 : 0.0005;
function best(map, bid) { let b = bid ? -Infinity : Infinity; for (const p of map.keys()) if (bid ? p > b : p < b) b = p; return b; }
function group(maps, step, bid, top) {
  const bucket = p => bid ? Math.floor(p / step + 1e-9) : Math.ceil(p / step - 1e-9), first = bucket(top);
  const out = Array.from({ length: ROWS }, (_, i) => [(first + (bid ? -i : i)) * step, 0, 0]);
  for (const m of maps) for (const [p, q] of m) { const k = bucket(p), i = bid ? first - k : k - first; if (i >= 0 && i < ROWS) { out[i][1] += q; out[i][2] += q * p; } }
  return out.map(([p, q, n]) => [+p.toPrecision(12), +q.toPrecision(8), Math.round(n)]);
}

// api: { connect, drop, links, okx, getJSON, log }
module.exports = function createFlow(api) {
  const { connect, drop, links, okx, getJSON, log } = api, syms = new Map();

  class Sym {
    constructor(sym, kept) {
      this.sym = sym; this.base = sym.replace(/USDT$/, ''); this.id = 'f:' + sym + ':'; this.clients = new Set(); this.usedAt = this.born = Date.now(); this.dead = false;
      this.books = new Map(); this.tape = []; this.out = []; this.lastTrade = {}; this.kline = new Map(); this.extra = new Map(kept?.b || []); this.extraSince = kept ? kept.since : null;
      this.n = 0; this.nAt = Date.now(); this.tps = 0; this.lags = []; this.sent = ''; this.sentAt = 0; this.timers = [];
      this.start(); this.timer = setInterval(() => { try { this.tick(); } catch (e) { log('tick', sym, e.message); } }, TICK);
    }
    link(name, o) { connect(this.id + name, this.id + name, { stale: 45000, ...o }); }
    start() {
      const s = this.sym, l = s.toLowerCase(), ok = this.base + '-USDT-SWAP', by = 'wss://stream.bybit.com/v5/public/linear', bg = 'wss://ws.bitget.com/v3/ws/public', ping = () => J({ op: 'ping' });
      this.binanceBook(l);
      this.link('Binance-trade', { url: `${BWS}/public/ws/${l}@trade`, stale: 180000, handle: d => { if (d.e === 'trade' && d.s === s) this.trade('Binance', d.t, d.p, d.q, d.T, !d.m); } });
      this.link('Binance-kline', { url: `${BWS}/market/ws/${l}@kline_1m`, stale: 180000, open: () => this.backfill(), handle: d => { const k = d.k; if (d.e === 'kline' && k && +k.q >= +k.Q) this.kline.set(Math.floor(k.t / MIN), [+k.Q, k.q - k.Q]); } });
      this.link('Bybit-trade', { url: by, ping, stale: 180000, subs: () => [J({ op: 'subscribe', args: ['publicTrade.' + s] })], handle: q => { if (q.topic === 'publicTrade.' + s) for (const a of q.data || []) this.trade('Bybit', a.i, a.p, a.v, a.T, a.S === 'Buy'); } });
      this.link('Bybit', { url: by, ping, open: () => this.lost('Bybit'), subs: () => [J({ op: 'subscribe', args: ['orderbook.1000.' + s] })], handle: (q, ws) => { if (q.topic === 'orderbook.1000.' + s) this.book('Bybit', ws, q.type === 'snapshot' || q.data.u === 1, q.data.b, q.data.a, q.data.u, null, 1); } });
      this.link('Bitget-trade', { url: bg, ping: () => 'ping', stale: 180000, subs: () => [J({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'publicTrade', symbol: s }] })], handle: q => { if (q.arg?.topic === 'publicTrade' && q.arg.symbol === s && q.action !== 'snapshot') for (const a of q.data || []) this.trade('Bitget', a.i, a.p, a.v, a.T, String(a.S).toLowerCase() === 'buy'); } });
      this.link('Bitget', { url: bg, ping: () => 'ping', open: () => this.lost('Bitget'), text: t => t.replace(/("(?:seq|pseq)"\s*:\s*)(\d+)/g, '$1"$2"'), subs: () => [J({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'books', symbol: s }] })], handle: (q, ws) => { if (q.arg?.topic === 'books' && q.arg.symbol === s) for (const d of q.data || []) this.book('Bitget', ws, q.action === 'snapshot', d.b, d.a, d.seq, d.pseq, 1); } });
      const startOKX = () => {
        if (this.dead) return; if (!okx.size) { this.timers.push(setTimeout(startOKX, 2000)); return; }
        const d = okx.get(ok), f = +d?.ctVal * (+d?.ctMult || 1);
        if (!d || d.state !== 'live' || d.ctType !== 'linear' || d.settleCcy !== 'USDT' || d.ctValCcy !== this.base || !(f > 0)) return; // OKX sizes are contracts
        this.link('OKX', { url: 'wss://ws.okx.com:8443/ws/v5/public', ping: () => 'ping', open: () => this.lost('OKX'), subs: () => [J({ op: 'subscribe', args: [{ channel: 'books', instId: ok }] })], handle: (q, ws) => { if (q.arg?.channel === 'books' && q.arg.instId === ok) for (const a of q.data || []) this.book('OKX', ws, q.action === 'snapshot', a.bids, a.asks, a.seqId, a.prevSeqId, f); } });
        this.link('OKX-trade', { url: 'wss://ws.okx.com:8443/ws/v5/business', ping: () => 'ping', stale: 180000, subs: () => [J({ op: 'subscribe', args: [{ channel: 'trades-all', instId: ok }] })], handle: q => { if (q.arg?.channel === 'trades-all' && q.arg.instId === ok) for (const a of q.data || []) this.trade('OKX', a.tradeId, a.px, a.sz * f, a.ts, a.side === 'buy'); } });
      };
      startOKX(); this.timers.push(setInterval(() => this.backfill(), 5 * MIN));
    }
    stop() {
      this.dead = true; clearInterval(this.timer); for (const t of this.timers) { clearTimeout(t); clearInterval(t); }
      for (const r of [...links.values()]) if (r.key.startsWith(this.id)) drop(r);
      this.books.clear(); syms.delete(this.sym);
    }
    lost(v) { this.books.delete(v); }

    // Binance sends changes only: take a REST snapshot after subscribing, then require an unbroken chain of updates.
    binanceBook(l) {
      let gen = 0, st;
      this.link('Binance', {
        url: `${BWS}/public/ws/${l}@depth@100ms`,
        open: ws => {
          const g = ++gen; this.lost('Binance'); const mine = st = { queue: [], ready: false, first: true, last: 0, b: null, a: null };
          getJSON(`${REST}/fapi/v1/depth?symbol=${this.sym}&limit=1000`).then(r => {
            if (g !== gen || this.dead) return; const m = rows => new Map(rows.map(([p, q]) => [+p, +q])); mine.b = m(r.bids); mine.a = m(r.asks); mine.last = r.lastUpdateId;
            if (!mine.b.size || !mine.a.size) throw Error('empty book'); mine.ready = true; for (const d of mine.queue) this.apply(mine, d, ws); mine.queue = [];
          }).catch(e => { if (g === gen) { const r = links.get(this.id + 'Binance'); if (r) r.issue = 'snapshot ' + e.message; ws.terminate(); } });
        },
        handle: (d, ws) => { if (d.e !== 'depthUpdate' || d.s !== this.sym || !st) return; if (st.ready) this.apply(st, d, ws); else if (st.queue.push(d) > 600) ws.terminate(); },
      });
    }
    apply(st, d, ws) {
      if (d.u < st.last || (!st.first && d.u === st.last)) return;
      if (st.first ? d.U > st.last + 1 : d.pu !== st.last) { this.lost('Binance'); ws.terminate(); return; }
      st.first = false; st.last = d.u; this.put(st, d.b, d.a, 1); this.set('Binance', st, ws);
    }
    book(v, ws, snapshot, b, a, seq, prev, factor) {
      if (snapshot) ws.st = { b: new Map(), a: new Map(), seq: null }; const st = ws.st; if (!st) return;
      if (!snapshot && prev != null && st.seq != null && String(prev) !== String(st.seq)) { this.lost(v); ws.terminate(); return; }
      if (!snapshot && prev == null && seq != null && st.seq != null && +seq < +st.seq) return;
      if (seq != null) st.seq = seq; this.put(st, b, a, factor); this.set(v, st, ws);
    }
    put(st, b, a, f) { for (const [m, rows] of [[st.b, b], [st.a, a]]) for (const [ps, qs] of rows || []) { const p = +ps, q = qs * f; if (!(p > 0) || !(q >= 0)) continue; if (q) m.set(p, q); else m.delete(p); } }
    set(v, st, ws) {
      const bb = best(st.b, true), ba = best(st.a, false);
      if (!(ba > bb)) { this.lost(v); if (st.b.size && st.a.size) ws.terminate(); return; }
      // Far levels pile up over days; keep 3% around the price (many times what is shown).
      if (st.b.size > 5000) for (const p of st.b.keys()) if (p < bb * .97) st.b.delete(p);
      if (st.a.size > 5000) for (const p of st.a.keys()) if (p > ba * 1.03) st.a.delete(p);
      this.books.set(v, { b: st.b, a: st.a, bb, ba, at: Date.now() });
    }

    trade(v, id, p, q, t, buy) {
      p = +p; q = +q; t = +t; const now = Date.now(); if (!(p > 0 && q > 0) || !(t > now - 30000 && t < now + 10000)) return;
      const seen = this['seen' + v] || (this['seen' + v] = new Set()); id = String(id); if (seen.has(id)) return; seen.add(id); if (seen.size > 8192) seen.delete(seen.values().next().value);
      this.lastTrade[v] = now; this.n++; if (this.lags.push(now - t) > 200) this.lags.shift();
      if (v !== 'Binance') { // Binance's share comes from its own minute candles
        if (this.extraSince == null) this.extraSince = now;
        const k = Math.floor(t / MIN); let b = this.extra.get(k); if (!b) this.extra.set(k, b = [0, 0]); b[buy ? 0 : 1] += p * q;
      }
      const x = [VENUES.indexOf(v), p, +q.toPrecision(8), t, buy ? 1 : 0]; this.tape.push(x); if (this.tape.length > 400) this.tape.splice(0, 200); if (this.clients.size) this.out.push(x);
    }
    async backfill() {
      try { const now = Date.now(); for (const k of await getJSON(`${REST}/fapi/v1/klines?symbol=${this.sym}&interval=1m&limit=62`)) { const m = Math.floor(k[0] / MIN), closed = +k[6] < now; if (closed || !this.kline.has(m)) this.kline.set(m, [+k[10], k[7] - k[10]]); } }
      catch (e) { this.issue = 'klines ' + e.message; if (!this.dead) this.timers.push(setTimeout(() => this.backfill(), 20000)); }
    }
    ratio(now) {
      const begin = now - 60 * MIN; let buy = 0, sell = 0, oldest = Infinity;
      for (const m of [this.kline, this.extra]) for (const [k, b] of m) { const t = k * MIN; if (t + MIN <= begin) { m.delete(k); continue; } if (m === this.kline) oldest = Math.min(oldest, t); const w = Math.min(1, (t + MIN - begin) / MIN); buy += b[0] * w; sell += b[1] * w; }
      return { r: this.kline.size && buy + sell > 0 ? Math.round(10000 * buy / (buy + sell)) : -1, h: oldest <= begin && this.extraSince != null && this.extraSince <= begin ? 0 : 1 };
    }
    frame(now) {
      const v = []; let bb = -Infinity, ba = Infinity;
      for (const n of VENUES) { const x = this.books.get(n); if (x && now - x.at <= STALE_BOOK) { v.push([n, x]); bb = Math.max(bb, x.bb); ba = Math.min(ba, x.ba); } }
      if (!v.length) return null; const step = bookStep(bb);
      return { k: 'b', s: this.sym, bb, ba, b: group(v.map(x => x[1].b), step, true, bb), a: group(v.map(x => x[1].a), step, false, ba), v: v.map(x => x[0]).join('|'), l: VENUES.filter(n => now - (this.lastTrade[n] || 0) <= 30000), ...this.ratio(now) };
    }
    // Hold the first frame until Binance's book is in (at most 3 s), so a chart doesn't open on a partial book.
    ready(now) { return this.books.has('Binance') || now - this.born > 3000; }
    tick() {
      const now = Date.now();
      if (now - this.nAt >= 5000) { this.tps = Math.round(this.n / (now - this.nAt) * 1000); this.n = 0; this.nAt = now; }
      if (!this.clients.size) { this.out = []; if (!ALWAYS.includes(this.sym) && now - this.usedAt > WARM_MS) this.stop(); return; }
      this.usedAt = now;
      if (this.out.length) { const text = J({ k: 't', s: this.sym, x: this.out }); this.out = []; for (const c of this.clients) if (c.flowOn) api.sendTo(c, text); }
      if (!this.ready(now)) return; const f = this.frame(now); if (!f) return; const text = J(f);
      if (text === this.sent && now - this.sentAt < 1000 && ![...this.clients].some(c => !c.flowOn)) return; this.sent = text; this.sentAt = now;
      for (const c of this.clients) {
        if (!c.flowOn) { c.flowOn = true; api.sendTo(c, J({ k: 'f', s: this.sym, x: this.tape.slice(-60) })); }
        if (c.bufferedAmount < 65536) api.sendTo(c, text); // a slow connection skips book frames instead of queueing them
      }
    }
  }

  let kept = {};
  return {
    start(saved) { kept = saved || {}; for (const s of ALWAYS) open(s); },
    watch(client, sym) {
      if (client.flowSym) { syms.get(client.flowSym)?.clients.delete(client); client.flowSym = null; client.flowOn = false; }
      if (typeof sym !== 'string' || !/^[A-Z0-9]{1,20}USDT$/.test(sym)) return;
      const s = open(sym); if (s) { s.clients.add(client); s.usedAt = Date.now(); client.flowSym = sym; }
    },
    // The other venues' minute totals for the always-on coins survive a restart (Binance's are read again).
    state() { const o = {}; for (const s of ALWAYS) { const x = syms.get(s); if (x?.extraSince != null) o[s] = { t: Date.now(), since: x.extraSince, b: [...x.extra].map(([k, v]) => [k, v.map(Math.round)]) }; } return o; },
    status() {
      const o = {}, now = Date.now();
      for (const x of syms.values()) { const l = [...links.values()].filter(r => r.key.startsWith(x.id)), g = [...x.lags].sort((a, b) => a - b); o[x.sym] = { viewers: x.clients.size, up: l.filter(r => r.state === '已连接').length + '/' + l.length, books: [...x.books].filter(([, b]) => now - b.at <= STALE_BOOK).map(([n, b]) => n + ' ' + b.b.size + '/' + b.a.size), tradesPerSec: x.tps, lagMs: g[g.length >> 1] ?? null, lagP95: g[Math.floor(g.length * .95)] ?? null, drops: l.reduce((n, r) => n + (r.drops || 0), 0), ...x.ratio(now), issues: [...l.filter(r => r.issue).map(r => r.key.slice(x.id.length) + ': ' + r.issue), ...(x.issue ? [x.issue] : [])] }; }
      return o;
    },
  };
  function open(sym) {
    let s = syms.get(sym); if (s) return s;
    if (syms.size >= MAX_SYMBOLS) { const idle = [...syms.values()].filter(x => !x.clients.size && !ALWAYS.includes(x.sym)).sort((a, b) => a.usedAt - b.usedAt)[0]; if (!idle) return null; idle.stop(); }
    const k = kept[sym]; delete kept[sym]; s = new Sym(sym, k && Date.now() - k.t < 5 * MIN ? k : null); syms.set(sym, s); return s;
  }
};
