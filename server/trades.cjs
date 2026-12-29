'use strict';
// Trades of nine more venues for the tape (the order book stays with the four in flow.cjs).
// Gate, HTX, Aster and Bitfinex get a connection per chart; Kraken, Deribit, dYdX and Lighter are already read in full for their
// liquidations (liq.cjs), and only passed on. Hyperliquid too while its accounts are watched (whales.cjs, hyper.cjs), else it has a connection per chart. Paradex pushes in a binary format only and is left out.
const { LIVE } = require('./hyper.cjs'), J = JSON.stringify, KEEP = 30000;
const VENUES = ['Gate', 'HTX', 'Aster', 'Hyperliquid', 'Bitfinex', 'Kraken', 'Deribit', 'dYdX', 'Lighter'];
// Some venues trade a thousand of a cheap coin as one: 1000PEPE, kPEPE. Returns the coin and how many of it.
function unit(name) { let m = /^(10{3,6})(?=[A-Z])(.+)$/.exec(name); if (m) return [m[2], +m[1]]; m = /^k([A-Z]{3,})$/.exec(name); return m ? [m[1], 1000] : [name, 1]; }

// api: { connect, getJSON, log, gate: Map(contract -> coins per contract) }
module.exports = function createTrades(api) {
  const { connect, getJSON, log, gate } = api, lists = {}; // venue -> Map(coin -> [name there, how many coins])
  const put = (v, l) => { const m = new Map(); for (const [base, name] of l) { const [c, k] = unit(base); if (!m.has(c)) m.set(c, [name, k]); } if (!m.size) throw Error('empty list'); lists[v] = m; };
  const load = {
    async HTX() { put('HTX', ((await getJSON('https://api.hbdm.com/linear-swap-api/v1/swap_contract_info')).data || []).filter(a => a.contract_status === 1 && /^[A-Z0-9]+-USDT$/.test(a.contract_code)).map(a => [a.symbol, a.contract_code])); },
    async Aster() { put('Aster', (await getJSON('https://fapi.asterdex.com/fapi/v1/exchangeInfo')).symbols.filter(a => a.status === 'TRADING' && a.symbol.endsWith('USDT')).map(a => [a.symbol.slice(0, -4), a.symbol])); },
    async Bitfinex() { put('Bitfinex', (await getJSON('https://api-pub.bitfinex.com/v2/conf/pub:list:pair:futures'))[0].filter(s => s.endsWith('F0:USTF0')).map(s => [s.slice(0, -8), 't' + s])); },
  };
  if (!LIVE) load.Hyperliquid = async () => { const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ type: 'meta' }), signal: AbortSignal.timeout(10000) }); if (!r.ok) throw Error('HTTP ' + r.status); put('Hyperliquid', (await r.json()).universe.filter(a => !a.isDelisted).map(a => [a.name, a.name])); };
  async function keep(v) { for (; ;) { let wait = 3600000; try { await load[v](); } catch (e) { log(v, 'trade list:', e.message); wait = lists[v] ? 600000 : 30000; } await new Promise(r => setTimeout(r, wait)); } }
  const find = (v, coin) => {
    if (v !== 'Gate') return lists[v] ? lists[v].get(coin) || null : undefined; // undefined: not known yet
    if (!gate.size) return undefined; for (const k of [1, 1000, 10000, 1000000]) { const n = (k > 1 ? k : '') + coin + '_USDT'; if (gate.has(n)) return [n, k]; } return null;
  };
  // add(id, price, quantity, time, buy) in the venue's own units
  const feeds = {
    Gate: (s, add) => ({ url: 'wss://fx-ws.gateio.ws/v4/ws/usdt', subs: () => [J({ time: Math.floor(Date.now() / 1000), channel: 'futures.trades', event: 'subscribe', payload: [s] })], ping: () => J({ time: Math.floor(Date.now() / 1000), channel: 'futures.ping' }),
      handle(q) { if (q.channel === 'futures.trades' && q.event === 'update') for (const a of q.result || []) if (a.contract === s) add(a.id, a.price, Math.abs(a.size) * gate.get(s), a.create_time_ms, +a.size > 0); } }),
    // HTX counts both sides of a trade, so its quantity is twice what changed hands.
    HTX: (s, add) => ({ url: 'wss://api.hbdm.com/linear-swap-ws', subs: () => [J({ sub: `market.${s}.trade.detail`, id: '1' })], handle(q, ws) { if (q.ping) ws.send(J({ pong: q.ping })); else for (const a of q.tick?.data || []) add(a.id, a.price, a.quantity / 2, a.ts, a.direction === 'buy'); } }),
    Aster: (s, add) => ({ url: `wss://fstream.asterdex.com/ws/${s.toLowerCase()}@aggTrade`, handle(d) { if (d.e === 'aggTrade' && d.s === s) add(d.a, d.p, d.q, d.T, !d.m); } }),
    Bitfinex: (s, add) => ({ url: 'wss://api-pub.bitfinex.com/ws/2', subs: () => [J({ event: 'subscribe', channel: 'trades', symbol: s })], handle(q) { if (Array.isArray(q) && q[1] === 'te') { const [id, t, n, p] = q[2]; add(id, p, Math.abs(n), t, n > 0); } } }),
  };
  if (!LIVE) feeds.Hyperliquid = (s, add) => ({ url: 'wss://api.hyperliquid.xyz/ws', subs: () => [J({ method: 'subscribe', subscription: { type: 'trades', coin: s } })], ping: () => J({ method: 'ping' }), handle(q) { if (q.channel === 'trades') for (const t of q.data || []) if (t.coin === s) add(t.tid, t.px, t.sz, t.time, t.side === 'B'); } });
  return {
    VENUES, unit,
    start() { for (const v of Object.keys(load)) keep(v); },
    // Opens what this coin has; called again until every list is known. have: venues already open. take(v, units, id, p, q, t, buy)
    open(id, coin, have, take) {
      let open = 0; for (const v of Object.keys(feeds)) {
        if (have.has(v)) continue; const x = find(v, coin); if (x === undefined) { open++; continue; } if (!x) { have.set(v, null); continue; }
        const key = id + v + '-more'; have.set(v, key); connect(key, key, feeds[v](x[0], (...a) => take(v, x[1], ...a)));
      }
      return open === 0;
    },
    KEEP,
  };
};
