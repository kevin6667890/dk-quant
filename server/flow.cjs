'use strict';
// Order book and trade tape for the charts being watched. The book merges four venues (the tape adds nine, see trades.cjs) with the
// same rules the page uses on its own (mergedVenueBook / groupBook in index.html), and only the visible rows are sent.
const REST = process.env.BINANCE_REST || 'https://fapi.binance.com', BWS = process.env.BINANCE_WS || 'wss://fstream.binance.com';
const ALWAYS = (process.env.FLOW_ALWAYS ?? 'BTCUSDT,ETHUSDT').split(',').filter(Boolean);
const ROWS = 5, MAX_ROWS = 10, OFFS = [-2, 0, 1, 3], TICK = 100, WARM_MS = 10 * 60000, MAX_SYMBOLS = 12, STALE_BOOK = 6000, MIN = 60000;
const VENUES = ['Binance', 'OKX', 'Bybit', 'Bitget'];
const J = JSON.stringify;

// About 0.1% of the price on a 1-2-5 ladder, kept until the price is well past the switching point (bookBase in index.html).
const LADDER = []; for (let e = -9; e < 6; e++) for (const m of [1, 2, 5]) LADDER.push(+(m + 'e' + e));
function stepBase(ref, old) { const x = Math.log(ref * .001), d = v => Math.abs(Math.log(v) - x); return old && d(old) < .65 ? old : LADDER.reduce((a, b) => d(b) < d(a) ? b : a); }
const bookStep = p => // pages before V56
   p >= 10000 ? 50 : p >= 500 ? 5 : p >= 20 ? 0.5 : p >= 2 ? 0.05 : p >= 0.2 ? 0.005 : 0.0005;
function best(map, bid) { let b = bid ? -Infinity : Infinity; for (const p of map.keys()) if (bid ? p > b : p < b) b = p; return b; }
// maps: [levels, limit]; with a limit only the levels beyond it count (a venue's slow deep book behind its fast one).
function group(maps, step, bid, top, rows) {
  const bucket = p => bid ? Math.floor(p / step + 1e-9) : Math.ceil(p / step - 1e-9), first = bucket(top);
  const out = Array.from({ length: rows }, (_, i) => [(first + (bid ? -i : i)) * step, 0, 0]);
  for (const [m, lim] of maps) for (const [p, q] of m) { if (lim != null && (bid ? p >= lim : p <= lim)) continue; const k = bucket(p), i = bid ? first - k : k - first; if (i >= 0 && i < rows) { out[i][1] += q; out[i][2] += q * p; } }
  return out.map(([p, q, n]) => [+p.toPrecision(12), +q.toPrecision(8), Math.round(n)]);
}

// api: { connect, drop, links, okx, getJSON, log }
module.exports = function createFlow(api) {
  const { connect, drop, links, okx, getJSON, log } = api, syms = new Map(), more = require('./trades.cjs')(api), ALL = [...VENUES, ...more.VENUES];

  class Sym {
    constructor(sym) {
      this.sym = sym; this.base = sym.replace(/USDT$/, ''); this.id = 'f:' + sym + ':'; this.clients = new Set(); this.usedAt = this.born = Date.now(); this.dead = false; this.late = {};
      this.books = new Map(); this.tape = []; this.out = []; this.lastTrade = {};
      this.n = 0; this.nAt = Date.now(); this.tps = 0; this.lags = []; this.views = new Map(); this.deep = null; this.deepAt = 0; this.timers = [];
      [this.coin, this.units] = more.unit(this.base); this.moreOpen = new Map(); this.dec = 0;
      this.start(); this.timer = setInterval(() => { try { this.tick(); } catch (e) { log('tick', sym, e.message); } }, TICK);
    }
    link(name, o) { connect(this.id + name, this.id + name, { stale: 45000, ...o }); }
    start() {
      const s = this.sym, l = s.toLowerCase(), ok = this.base + '-USDT-SWAP', by = 'wss://stream.bybit.com/v5/public/linear', bg = 'wss://ws.bitget.com/v3/ws/public', ping = () => J({ op: 'ping' });
      this.binanceBook(l);
      // A coin opened for the first time starts with Binance's latest fills instead of an empty list.
      getJSON(`${REST}/fapi/v1/trades?symbol=${s}&limit=60`).then(r => { const seen = this.seenBinance || new Set(); this.tape = [...r.filter(x => +x.price > 0 && +x.qty > 0 && !seen.has(String(x.id))).map(x => [0, +x.price, +x.qty, x.time, x.isBuyerMaker ? 0 : 1]), ...this.tape].sort((x, y) => x[3] - y[3]); }).catch(() => { });
      this.link('Binance-trade', { url: `${BWS}/public/ws/${l}@trade`, stale: 180000, handle: d => { if (d.e === 'trade' && d.s === s) this.trade('Binance', d.t, d.p, d.q, d.T, !d.m); } });
      this.link('Bybit-trade', { url: by, ping, stale: 180000, subs: () => [J({ op: 'subscribe', args: ['publicTrade.' + s] })], handle: q => { if (q.topic === 'publicTrade.' + s) for (const a of q.data || []) this.trade('Bybit', a.i, a.p, a.v, a.T, a.S === 'Buy'); } });
      this.link('Bybit', { url: by, ping, open: () => this.lost('Bybit'), subs: () => [J({ op: 'subscribe', args: ['orderbook.1000.' + s] })], handle: (q, ws) => { if (q.topic === 'orderbook.1000.' + s) this.book('Bybit', ws, q.type === 'snapshot' || q.data.u === 1, q.data.b, q.data.a, q.data.u, null, 1); } });
      this.link('Bitget-trade', { url: bg, ping: () => 'ping', stale: 180000, subs: () => [J({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'publicTrade', symbol: s }] })], handle: q => { if (q.arg?.topic === 'publicTrade' && q.arg.symbol === s && q.action !== 'snapshot') for (const a of q.data || []) this.trade('Bitget', a.i, a.p, a.v, a.T, String(a.S).toLowerCase() === 'buy'); } });
      this.link('Bitget', { url: bg, ping: () => 'ping', open: () => this.lost('Bitget'), text: t => t.replace(/("(?:seq|pseq)"\s*:\s*)(\d+)/g, '$1"$2"'), subs: () => [J({ op: 'subscribe', args: [{ instType: 'usdt-futures', topic: 'books', symbol: s }] })], handle: (q, ws) => { if (q.arg?.topic === 'books' && q.arg.symbol === s) for (const d of q.data || []) this.book('Bitget', ws, q.action === 'snapshot', d.b, d.a, d.seq, d.pseq, 1); } });
      const startOKX = () => {
        if (this.dead) return; if (!okx.size) { this.timers.push(setTimeout(startOKX, 2000)); return; }
        const d = okx.get(ok), f = +d?.ctVal * (+d?.ctMult || 1);
        if (!d || d.state !== 'live' || d.ctType !== 'linear' || d.settleCcy !== 'USDT' || d.ctValCcy !== this.base || !(f > 0)) return; // OKX sizes are contracts
        this.okxInst = ok; this.okxFactor = f;
        this.link('OKX', { url: 'wss://ws.okx.com:8443/ws/v5/public', ping: () => 'ping', open: () => this.lost('OKX'), subs: () => [J({ op: 'subscribe', args: [{ channel: 'books', instId: ok }] })], handle: (q, ws) => { if (q.arg?.channel === 'books' && q.arg.instId === ok) for (const a of q.data || []) this.book('OKX', ws, q.action === 'snapshot', a.bids, a.asks, a.seqId, a.prevSeqId, f); } });
        this.link('OKX-trade', { url: 'wss://ws.okx.com:8443/ws/v5/business', ping: () => 'ping', stale: 180000, subs: () => [J({ op: 'subscribe', args: [{ channel: 'trades-all', instId: ok }] })], handle: q => { if (q.arg?.channel === 'trades-all' && q.arg.instId === ok) for (const a of q.data || []) this.trade('OKX', a.tradeId, a.px, a.sz * f, a.ts, a.side === 'buy'); } });
      };
      const extra = () => { if (!this.dead && !more.open(this.id, this.coin, this.moreOpen, (...a) => this.extra(...a))) this.timers.push(setTimeout(extra, 3000)); }; extra();
      startOKX(); this.timers.push(setInterval(() => this.widen?.(), MIN));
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
      // Binance's snapshot covers only the nearest 1000 levels. Beyond it, levels are known once they change, and as the
      // price wanders each new snapshot fills in more. farKnown: how much of the newly covered part was already right.
      this.widen = async () => {
        const mine = st; if (!mine?.ready || mine.touched) return; const touched = mine.touched = new Set();
        try {
          const r = await getJSON(`${REST}/fapi/v1/depth?symbol=${this.sym}&limit=1000`); if (mine !== st || this.dead) return; let all = 0, known = 0;
          for (const [m, rows, side] of [[mine.b, r.bids, 0], [mine.a, r.asks, 1]]) {
            for (const [ps, qs] of rows) { const p = +ps, q = +qs; if (side ? p <= mine.reach[1] : p >= mine.reach[0]) continue; all += q; known += Math.min(q, m.get(p) || 0); if (!touched.has(p)) m.set(p, q); }
            const edge = +rows.at(-1)[0]; mine.reach[side] = side ? Math.max(mine.reach[1], edge) : Math.min(mine.reach[0], edge);
          }
          if (all) this.farKnown = Math.round(100 * known / all); this.reach = mine.reach;
        } catch { } finally { mine.touched = null; }
      };
      this.link('Binance', {
        url: `${BWS}/public/ws/${l}@depth@100ms`,
        open: ws => {
          const g = ++gen; this.lost('Binance'); const mine = st = { queue: [], ready: false, first: true, last: 0, b: null, a: null };
          getJSON(`${REST}/fapi/v1/depth?symbol=${this.sym}&limit=1000`).then(r => {
            if (g !== gen || this.dead) return; const m = rows => new Map(rows.map(([p, q]) => [+p, +q])); mine.b = m(r.bids); mine.a = m(r.asks); mine.last = r.lastUpdateId; mine.reach = this.reach = [+r.bids.at(-1)?.[0], +r.asks.at(-1)?.[0]];
            if (!mine.b.size || !mine.a.size) throw Error('empty book'); mine.ready = true; for (const d of mine.queue) this.apply(mine, d, ws); mine.queue = [];
          }).catch(e => { if (g === gen) { const r = links.get(this.id + 'Binance'); if (r) r.issue = 'snapshot ' + e.message; ws.terminate(); } });
        },
        handle: (d, ws) => { if (d.e !== 'depthUpdate' || d.s !== this.sym || !st) return; if (st.ready) this.apply(st, d, ws); else if (st.queue.push(d) > 600) ws.terminate(); },
      });
    }
    apply(st, d, ws) {
      if (d.u < st.last || (!st.first && d.u === st.last)) return;
      if (st.first ? d.U > st.last + 1 : d.pu !== st.last) { this.lost('Binance'); ws.terminate(); return; }
      st.first = false; st.last = d.u; if (st.touched) for (const rows of [d.b, d.a]) for (const x of rows) st.touched.add(+x[0]); this.put(st, d.b, d.a, 1); this.set('Binance', st, ws);
    }
    book(v, ws, snapshot, b, a, seq, prev, factor) {
      if (snapshot) ws.st = { b: new Map(), a: new Map(), seq: null }; const st = ws.st; if (!st) return;
      if (!snapshot && prev != null && st.seq != null && String(prev) !== String(st.seq)) { this.lost(v); ws.terminate(); return; }
      if (!snapshot && prev == null && seq != null && st.seq != null && +seq < +st.seq) return;
      if (seq != null) st.seq = seq; this.put(st, b, a, factor); this.set(v, st, ws);
    }
    // bb, ba: the best prices, followed change by change; undefined (greater and less than nothing): that level went, all are looked through once (set).
    put(st, b, a, f) { for (const [m, rows] of [[st.b, b], [st.a, a]]) for (const [ps, qs] of rows || []) { const p = +ps, q = qs * f; if (!(p > 0) || !(q >= 0)) continue; if (q) { m.set(p, q); if (m === st.b ? p > st.bb : p < st.ba) { if (m === st.b) st.bb = p; else st.ba = p; } } else { m.delete(p); if (p === st.bb && m === st.b) st.bb = undefined; else if (p === st.ba && m === st.a) st.ba = undefined; } } }
    set(v, st, ws) {
      const bb = st.bb ??= best(st.b, true), ba = st.ba ??= best(st.a, false);
      if (!(ba > bb)) { this.lost(v); if (st.b.size && st.a.size) ws.terminate(); return; }
      // Far levels pile up over days; keep 3% around the price (many times what is shown).
      // What was thrown away is not known any more: the book reaches only that far (st.reach, Binance) until widen() has read it again.
      const now = Date.now(); if ((st.b.size > 5000 || st.a.size > 5000) && !(now - st.cutAt < 2000)) { st.cutAt = now; // looking through all of them ten times a second cost more than the book itself
      if (st.b.size > 5000) { for (const p of st.b.keys()) if (p < bb * .97) st.b.delete(p); if (st.reach) st.reach[0] = Math.max(st.reach[0], bb * .97); }
      if (st.a.size > 5000) { for (const p of st.a.keys()) if (p > ba * 1.03) st.a.delete(p); if (st.reach) st.reach[1] = Math.min(st.reach[1], ba * 1.03); } }
      this.books.set(v, { b: st.b, a: st.a, bb, ba, at: now });
    }

    // The venue's own time against ours, before anything is done to it: for lag.cjs. At most 1,000 a minute are kept, evenly among all. What is over a minute old
    // comes with a new connection and is history, not a late trade.
    note(v, ms, shown) { const r = this.late[v] ||= { n: 0, off: 0, l: [], max: -Infinity }; if (!shown) { if (Math.abs(ms) < MIN) r.off++; return; } r.n++; if (ms > r.max) r.max = ms; if (r.l.length < 1000) r.l.push(ms); else { const k = Math.floor(Math.random() * r.n); if (k < 1000) r.l[k] = ms; } }
    trade(v, id, p, q, t, buy) {
      if (v === 'Binance') { const dec = String(p).replace(/0+$/, '').split('.')[1]?.length || 0; if (dec > this.dec) this.dec = Math.min(12, dec); }
      p = +p; q = +q; t = +t; const now = Date.now(); if (!(p > 0 && q > 0)) return; if (!(t > now - 30000 && t < now + 10000)) { this.note(v, now - t, false); return; }
      const seen = this['seen' + v] || (this['seen' + v] = new Set()); id = String(id); if (seen.has(id)) return; seen.add(id); if (seen.size > 8192) seen.delete(seen.values().next().value);
      this.note(v, now - t, true); this.lastTrade[v] = now; this.ref = p; this.refAt = now; this.n++; if (this.lags.push(now - t) > 200) this.lags.shift();
      const x = [VENUES.indexOf(v), p, +q.toPrecision(8), t, buy ? 1 : 0]; this.tape.push(x); if (this.tape.length > 400) this.tape.splice(0, 200); if (this.clients.size) this.out.push(x);
    }
    // A trade from one of the other nine, in that venue's units. The same letters can mean another coin elsewhere, so the price
    // must be within 3% of the main four; it is shown with Binance's decimals. Some of these feeds run late: a fill is shown when it arrives instead of holding up the rest.
    extra(v, units, id, p, q, t, buy) {
      const now = Date.now(), k = this.units / units; p *= k; q /= k; t = +t; if (!(p > 0 && q > 0)) return; if (!(t > now - 5000 && t < now + 5000)) { this.note(v, now - t, false); return; }
      if (!(now - this.refAt < 60000) || Math.abs(p / this.ref - 1) > .03) return;
      const seen = this['seen' + v] || (this['seen' + v] = new Set()); id = String(id); if (seen.has(id)) return; seen.add(id); if (seen.size > 4096) seen.delete(seen.values().next().value);
      this.note(v, now - t, true); this.lastTrade[v] = now; this.n++; const x = [ALL.indexOf(v), +p.toFixed(this.dec), +q.toPrecision(8), Math.min(now, Math.max(t, now - 200)), buy ? 1 : 0];
      this.tape.push(x); if (this.tape.length > 400) this.tape.splice(0, 200); if (this.clients.size) this.out.push(x);
    }
    // [venues with a working connection, venues that have this coin]
    sources(now) {
      const on = k => links.get(k)?.state === '已连接'; let up = 0, all = 0;
      for (const v of VENUES) if (v !== 'OKX' || this.okxInst) { all++; if (on(this.id + v + '-trade')) up++; }
      for (const v of more.VENUES) if (this.moreOpen.get(v)) { all++; if (on(this.moreOpen.get(v))) up++; } else if (!this.moreOpen.has(v) && this.lastTrade[v]) { all++; if ([...links.values()].some(r => r.venue === v && r.state === '已连接')) up++; }
      return [up, all];
    }
    async pullDeep(now) { // OKX streams only 400 levels a side (about 50 USDT of BTC); its full book is read every 4 s
      this.deepAt = now;
      try { const d = (await getJSON('https://www.okx.com/api/v5/market/books-full?sz=5000&instId=' + this.okxInst)).data[0], m = rows => new Map(rows.map(([p, q]) => [+p, q * this.okxFactor])); this.deep = { b: m(d.bids), a: m(d.asks), at: Date.now() }; }
      catch (e) { this.issue = 'okx depth ' + e.message; }
    }
    frame(now, rows = ROWS, off = null) {
      const v = []; let bb = -Infinity, ba = Infinity;
      for (const n of VENUES) { const x = this.books.get(n); if (x && now - x.at <= STALE_BOOK) { v.push([n, x]); bb = Math.max(bb, x.bb); ba = Math.min(ba, x.ba); } }
      if (!v.length) return null; const base = this.base2 = stepBase(bb, this.base2), step = off == null ? bookStep(bb) : LADDER[Math.max(0, Math.min(LADDER.length - 1, LADDER.indexOf(base) + off))];
      const deep = this.deep && now - this.deep.at < 20000 ? this.deep : null, sets = [[], []]; let lo = -Infinity, hi = Infinity;
      for (const [n, x] of v) {
        let l = Infinity, h = -Infinity; for (const p of x.b.keys()) if (p < l) l = p; for (const p of x.a.keys()) if (p > h) h = p;
        sets[0].push([x.b]); sets[1].push([x.a]);
        if (n === 'OKX' && deep) { sets[0].push([deep.b, l]); sets[1].push([deep.a, h]); for (const p of deep.b.keys()) if (p < l) l = p; for (const p of deep.a.keys()) if (p > h) h = p; }
        lo = Math.max(lo, l); hi = Math.min(hi, h);
      }
      const b = group(sets[0], step, true, bb, rows), a = group(sets[1], step, false, ba, rows);
      return { k: 'b', s: this.sym, bb, ba, b, a, st: step, sb: base, fb: b.filter(r => r[0] >= lo).length, fa: a.filter(r => r[0] <= hi).length, v: v.map(x => x[0]).join('|'), l: VENUES.filter(n => now - (this.lastTrade[n] || 0) <= 30000), w: this.sources(now) };
    }
    // Hold the first frame until Binance's book is in (at most 3 s), so a chart doesn't open on a partial book.
    ready(now) { return this.books.has('Binance') || now - this.born > 3000; }
    tick() {
      const now = Date.now();
      if (now - this.nAt >= 5000) { this.tps = Math.round(this.n / (now - this.nAt) * 1000); this.n = 0; this.nAt = now; }
      if (!this.clients.size) { this.out = []; if (!ALWAYS.includes(this.sym) && now - this.usedAt > WARM_MS) this.stop(); return; }
      this.usedAt = now;
      if (this.out.length) { const text = J({ k: 't', s: this.sym, x: this.out }); this.out = []; for (const c of this.clients) if (c.flowOn) api.sendTo(c, text); }
      if (this.okxInst && now - this.deepAt > 4000) this.pullDeep(now);
      if (!this.ready(now)) return; const used = new Map();
      for (const c of this.clients) { const k = J(c.view); if (!used.has(k)) used.set(k, []); used.get(k).push(c); }
      for (const k of this.views.keys()) if (!used.has(k)) this.views.delete(k);
      for (const [k, clients] of used) this.show(k, clients, now);
    }
    show(key, clients, now) {
      const f = this.frame(now, ...clients[0].view); if (!f) return; const text = J(f), old = this.views.get(key);
      if (old && text === old.text && now - old.at < 1000 && !clients.some(c => !c.flowOn || c.viewNew)) return; this.views.set(key, { text, at: now });
      for (const c of clients) { c.viewNew = false;
        if (!c.flowOn) { c.flowOn = true; api.sendTo(c, J({ k: 'f', s: this.sym, x: this.tape.slice(-60) })); }
        if (c.bufferedAmount < 65536) api.sendTo(c, text, 1); // a slow connection skips book frames instead of queueing them
      }
    }
  }

  return {
    start() { more.start(); for (const s of ALWAYS) open(s); },
    // Trades liq.cjs reads anyway; base as baseOf() gives it.
    tap(v, base, id, p, q, t, buy) { if (!syms.size) return; const [c, k] = more.unit(base); for (const s of syms.values()) if (s.coin === c) s.extra(v, k, id, +p, +q, t, buy); },
    watch(client, sym, rows, off) {
      client.view = [Number.isInteger(rows) && rows >= 1 && rows <= MAX_ROWS ? rows : ROWS, OFFS.includes(off) ? off : null];
      if (sym && client.flowSym === sym && syms.get(sym)?.clients.has(client)) { client.viewNew = true; return; }
      if (client.flowSym) { syms.get(client.flowSym)?.clients.delete(client); client.flowSym = null; client.flowOn = false; }
      if (typeof sym !== 'string' || !/^[A-Z0-9]{1,20}USDT$/.test(sym)) return;
      const s = open(sym); if (s) { s.clients.add(client); s.usedAt = Date.now(); client.flowSym = sym; }
    },
    // The four exchanges' books of the coins that are always kept, for depth.cjs; reach: how far Binance's is complete.
    books() { const o = []; for (const s of ALWAYS) { const y = syms.get(s); if (y) for (const [v, x] of y.books) o.push([y.base, v, x, v === 'Binance' ? y.reach : null]); } return o; },
    lags() {
      const o = {}; for (const s of ALWAYS) { const x = syms.get(s); if (!x) continue; o[s] = {}; for (const v in x.late) { const r = x.late[v], l = r.l.sort((a, b) => a - b); o[s][v] = r.n ? [r.n, l[l.length >> 1], l[Math.floor(l.length * .95)], r.max, r.off] : [0, null, null, null, r.off]; } x.late = {}; } return o;
    },
    status() {
      const o = {}, now = Date.now();
      for (const x of syms.values()) { const l = [...links.values()].filter(r => r.key.startsWith(x.id)), g = [...x.lags].sort((a, b) => a - b); o[x.sym] = { viewers: x.clients.size, up: l.filter(r => r.state === '已连接').length + '/' + l.length, books: [...x.books].filter(([, b]) => now - b.at <= STALE_BOOK).map(([n, b]) => n + ' ' + b.b.size + '/' + b.a.size), binanceReach: x.reach, binanceFarKnown: x.farKnown, tradesPerSec: x.tps, sources: x.sources(now).join('/'), more: more.VENUES.filter(n => now - (x.lastTrade[n] || 0) <= 60000).join(' '), lagMs: g[g.length >> 1] ?? null, lagP95: g[Math.floor(g.length * .95)] ?? null, drops: l.reduce((n, r) => n + (r.drops || 0), 0), issues: [...l.filter(r => r.issue).map(r => r.key.slice(x.id.length) + ': ' + r.issue), ...(x.issue ? [x.issue] : [])] }; }
      return o;
    },
  };
  function open(sym) {
    let s = syms.get(sym); if (s) return s;
    if (syms.size >= MAX_SYMBOLS) { const idle = [...syms.values()].filter(x => !x.clients.size && !ALWAYS.includes(x.sym)).sort((a, b) => a.usedAt - b.usedAt)[0]; if (!idle) return null; idle.stop(); }
    s = new Sym(sym); syms.set(sym, s); return s;
  }
};
