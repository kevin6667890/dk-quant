'use strict';
// The five exchanges as the arbitrage simulation (arb-run.cjs) needs them: all quotes at once, funding, contract rules, candles, settled
// funding, deposits and withdrawals, and full order books of a few coins. Public data only: no keys, no orders.
// Everything leaves here in real coins: 1000PEPE at 0.01 is PEPE at 0.00001, a contract of 100 coins is 100 coins.
const J = JSON.stringify, HOUR = 3600000;
const NAMES = ['Binance', 'OKX', 'Bybit', 'Gate', 'Bitget'];
// Spot markets are exchanges of their own here: what the engine calls funding is, for a coin that is borrowed and sold there, the interest by the hour.
const SPOT = { 'OKX现货': 'OKX', 'Gate现货': 'Gate', 'Bitget现货': 'Bitget' }, ALL = [...NAMES, ...Object.keys(SPOT)];
const FEE = { Binance: .0005, OKX: .0005, Bybit: .00055, Gate: .0005, Bitget: .0006, 'OKX现货': .001, 'Gate现货': .001, 'Bitget现货': .001 }; // taker, ordinary account; no discount for programs

// 1000PEPE, 1000000MOG, 1MBABYDOGE, SHIB1000 -> [name, how many real coins one of it is]
function split(base) {
  let m = /^(10{3,6})([A-Z][A-Z0-9]*)$/.exec(base); if (m) return [m[2], +m[1]];
  m = /^1M([A-Z][A-Z0-9]{2,})$/.exec(base); if (m) return [m[1], 1e6];
  m = /^([A-Z]{3,})(10{3})$/.exec(base); if (m && base !== 'US1000') return [m[1], 1000];
  return [base, 1];
}
const DECIMAL = { 'X-Gate-Size-Decimal': '1' }; // without it Gate leaves out what is less than a whole contract, in the rules and in the books
const rows = (l, f, z) => (l || []).map(x => [+x[0] / f, +x[1] * z]).filter(x => x[0] > 0 && x[1] > 0);

// One side of a book, always in order, the best first (way 1: lowest first, -1: highest first), so that a change does not sort hundreds of levels again.
function ladder(way) {
  const at = [], l = []; // price * way, [price, size] as they came
  return { put(rows) { for (const x of rows) { const p = x[0] * way; let i = 0, j = at.length; while (i < j) { const m = (i + j) >> 1; if (at[m] < p) i = m + 1; else j = m; } const same = at[i] === p; if (+x[1]) { if (same) l[i] = [x[0], x[1]]; else { at.splice(i, 0, p); l.splice(i, 0, [x[0], x[1]]); } } else if (same) { at.splice(i, 1); l.splice(i, 1); } } }, top: n => l.slice(0, n) };
}

// api: { get(url, headers) -> JSON, now, cut(venue, coin or none): books from before are worth nothing, connect(key, name, options), drop(key), book(venue, coin, bids, asks, time), log, fast: Binance's books ten times a second instead of four (only the arbitrage simulation; event-run.cjs records as before), ws: { venue: url } }
module.exports = function createVenues(api) {
  const spec = Object.fromEntries(ALL.map(v => [v, new Map()])), byId = Object.fromEntries(ALL.map(v => [v, new Map()])), now = api.now || Date.now, get = api.get;
  const put = (v, l) => { if (l.length < 20) throw Error(v + ': only ' + l.length + ' contracts'); spec[v].clear(); byId[v].clear(); for (const x of l) if (!spec[v].has(x.coin)) { spec[v].set(x.coin, x); byId[v].set(x.id, x); } hold(v); return l.length; };
  // api.keep(v): contracts of a recording under way; the exchange may drop them from its list meanwhile, and after a restart the list is not there yet.
  function hold(v) { for (const x of api.keep?.(v) || []) if (!spec[v].has(x.coin)) { spec[v].set(x.coin, x); byId[v].set(x.id, x); } }
  const one = (id, base, x) => { const [coin, f] = split(base); return { id, coin, f, ...x }; };
  // unit: real coins in one unit of size at the exchange; step, min in real coins; rwa: a share, metal or index, not a coin.
  const SPECS = {
    async Binance() {
      const l = []; for (const a of (await get('https://fapi.binance.com/fapi/v1/exchangeInfo')).symbols) {
        if (a.quoteAsset !== 'USDT' || a.status !== 'TRADING' || !/PERPETUAL$/.test(a.contractType)) continue; const F = k => a.filters.find(x => x.filterType === k) || {}, x = one(a.symbol, a.baseAsset, { rwa: a.underlyingType !== 'COIN', ends: +a.deliveryDate || 0 }); // the year 2100 until a day is set on which it is taken off
        x.unit = x.f; x.step = Math.max(+F('LOT_SIZE').stepSize || 0, +F('MARKET_LOT_SIZE').stepSize || 0) * x.f; x.min = +F('LOT_SIZE').minQty * x.f; x.usd = +F('MIN_NOTIONAL').notional || 5; l.push(x);
      } return l;
    },
    async OKX() {
      const l = []; for (const a of (await get('https://www.okx.com/api/v5/public/instruments?instType=SWAP')).data) {
        if (!/^[A-Z0-9]+-USDT-SWAP$/.test(a.instId) || a.state !== 'live' || a.ctType !== 'linear') continue; const x = one(a.instId, a.instId.slice(0, -10), { rwa: !!a.instCategory && a.instCategory !== '1', ends: +a.expTime || 0 });
        x.unit = +a.ctVal * (+a.ctMult || 1) * x.f; x.step = +a.lotSz * x.unit; x.min = +a.minSz * x.unit; x.usd = 0; l.push(x);
      } return l;
    },
    async Bybit() {
      const l = []; for (let c = '', n = 0; n < 5; n++) {
        const q = (await get('https://api.bybit.com/v5/market/instruments-info?category=linear&status=Trading&limit=1000' + (c ? '&cursor=' + encodeURIComponent(c) : ''))).result;
        for (const a of q.list) { if (a.quoteCoin !== 'USDT' || a.contractType !== 'LinearPerpetual') continue; const x = one(a.symbol, a.baseCoin, { rwa: /stock|xstock|commodity|index|tradfi/i.test(a.symbolType || ''), ends: +a.deliveryTime || 0, h: +a.fundingInterval / 60 }), z = a.lotSizeFilter; x.unit = x.f; x.step = +z.qtyStep * x.f; x.min = +z.minOrderQty * x.f; x.usd = +z.minNotionalValue || 5; l.push(x); }
        c = q.nextPageCursor; if (!c) break;
      } return l;
    },
    async Gate() { // some contracts are traded in tenths (enable_decimal)
      const l = []; for (const a of await get('https://api.gateio.ws/api/v4/futures/usdt/contracts', DECIMAL)) {
        if (!a.name.endsWith('_USDT') || a.status && a.status !== 'trading' || !(+a.quanto_multiplier > 0)) continue; const x = one(a.name, a.name.slice(0, -5), { rwa: !!a.contract_type, ends: a.in_delisting ? 1 : 0, h: a.funding_interval / 3600, next: a.funding_next_apply * 1000 });
        x.unit = +a.quanto_multiplier * x.f; x.step = x.min = (a.enable_decimal && +a.order_size_min > 0 ? +a.order_size_min : Math.max(1, +a.order_size_min)) * x.unit; x.usd = 0; l.push(x);
      } return l;
    },
    async Bitget() {
      const l = []; for (const a of (await get('https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES')).data) {
        if (a.quoteCoin !== 'USDT' || a.symbolStatus !== 'normal' || a.symbolType !== 'perpetual') continue; const x = one(a.symbol, a.baseCoin, { rwa: a.isRwa === 'YES', ends: +a.offTime > 0 ? +a.offTime : 0, shutAt: +a.limitOpenTime > 0 ? +a.limitOpenTime : 0 });
        x.unit = x.f; x.step = +a.sizeMultiplier * x.f; x.min = +a.minTradeNum * x.f; x.usd = +a.minTradeUSDT || 5; l.push(x);
      } return l;
    },
  };
  // Spot: only coins that also have a contract on the same exchange.
  const cash = (v, id, base, x) => { const o = one(id, base, { rwa: false, cash: true, ...x }); return /^[A-Z0-9]+$/.test(base) && spec[SPOT[v]].has(o.coin) ? [{ ...o, unit: o.f, step: x.step * o.f, min: x.min * o.f }] : []; };
  Object.assign(SPECS, {
    async 'OKX现货'() { return (await get('https://www.okx.com/api/v5/public/instruments?instType=SPOT')).data.flatMap(a => a.quoteCcy === 'USDT' && a.state === 'live' ? cash('OKX现货', a.instId, a.baseCcy, { step: +a.lotSz, min: +a.minSz, usd: 0, margin: +a.lever > 1, ends: +a.expTime || 0 }) : []); },
    async 'Gate现货'() { return (await get('https://api.gateio.ws/api/v4/spot/currency_pairs')).flatMap(a => a.quote === 'USDT' && a.trade_status === 'tradable' ? cash('Gate现货', a.id, a.base, { step: 10 ** -a.amount_precision, min: +a.min_base_amount || 0, usd: +a.min_quote_amount || 3 }) : []); },
    async 'Bitget现货'() { return (await get('https://api.bitget.com/api/v2/spot/public/symbols')).data.flatMap(a => a.quoteCoin === 'USDT' && a.status === 'online' ? cash('Bitget现货', a.symbol, a.baseCoin, { step: 10 ** -a.quantityPrecision, min: +a.minTradeAmount || 0, usd: +a.minTradeUSDT || 1, ends: +a.offTime || 0 }) : []); },
  });
  async function specs(v) { const n = put(v, await SPECS[v]()); if (v === 'OKX现货') await loans(); return n; }
  // What OKX lends: interest a day, and the most one ordinary account may borrow. That there is any left to borrow is told only to an account.
  let lent = new Map(), lentAt = 0; async function loans() { lent = new Map((await get('https://www.okx.com/api/v5/public/interest-rate-loan-quota')).data[0].basic.map(a => [a.ccy, { day: +a.rate, quota: +a.quota }])); lentAt = now(); for (const x of spec['OKX现货'].values()) { const l = lent.get(x.id.slice(0, -5)); x.loan = x.margin && l && l.day > 0 && l.quota > 0 ? { day: l.day * 100, quota: l.quota * x.f } : null; } }

  // -> [[coin, bid, ask, 24 h volume in USD or null, funding per interval or null, next settlement or null, hours between or null]]
  const QUOTES = {
    async Binance() { return (await get('https://fapi.binance.com/fapi/v1/ticker/bookTicker')).map(a => [a.symbol, a.bidPrice, a.askPrice, null, null, null, null]); },
    async OKX() { return (await get('https://www.okx.com/api/v5/market/tickers?instType=SWAP')).data.map(a => [a.instId, a.bidPx, a.askPx, null, null, null, null, +a.volCcy24h * +a.last]); },
    async Bybit() { return (await get('https://api.bybit.com/v5/market/tickers?category=linear')).result.list.map(a => [a.symbol, a.bid1Price, a.ask1Price, +a.turnover24h, a.fundingRate, a.nextFundingTime, +a.fundingIntervalHour || null]); },
    async Gate() { return (await get('https://api.gateio.ws/api/v4/futures/usdt/tickers')).map(a => [a.contract, a.highest_bid, a.lowest_ask, +a.volume_24h_quote, a.funding_rate, null, null]); },
    async Bitget() { return (await get('https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES')).data.map(a => [a.symbol, a.bidPr, a.askPr, +a.usdtVolume, a.fundingRate, null, null]); },
  };
  Object.assign(QUOTES, {
    async 'OKX现货'() { return (await get('https://www.okx.com/api/v5/market/tickers?instType=SPOT')).data.map(a => [a.instId, a.bidPx, a.askPx, +a.volCcy24h]); },
    async 'Gate现货'() { return (await get('https://api.gateio.ws/api/v4/spot/tickers')).map(a => [a.currency_pair, a.highest_bid, a.lowest_ask, +a.quote_volume]); },
    async 'Bitget现货'() { return (await get('https://api.bitget.com/api/v2/spot/market/tickers')).data.map(a => [a.symbol, a.bidPr, a.askPr, +a.usdtVolume]); },
  });
  async function quotes(v) {
    if (SPOT[v]) { const next = (Math.floor(now() / HOUR) + 1) * HOUR; return (await QUOTES[v]()).flatMap(a => { const x = byId[v].get(a[0]), b = x && +a[1] / x.f, s = x && +a[2] / x.f; return x && b > 0 && s >= b ? [[x.coin, b, s, a[3], v !== 'OKX现货' ? 0 : x.loan && now() - lentAt < 20 * 60000 ? -x.loan.day / 2400 : null, next, 1]] : []; }); }
    const out = []; for (const a of await QUOTES[v]()) { const x = byId[v].get(a[0]); if (!x) continue; const b = +a[1] / x.f, s = +a[2] / x.f; if (!(b > 0) || !(s > 0) || s < b) continue; out.push([x.coin, b, s, a[7] != null ? a[7] : a[3], a[4] == null || a[4] === '' ? null : +a[4], +a[5] || null, a[6]]); }
    return out;
  }
  // What the quotes do not carry. -> [[coin, rate or null, next settlement, hours between]]
  let special = new Map(), specialAt = 0;
  const FUNDING = {
    async Binance() {
      if (now() - specialAt > 10 * 60000) { special = new Map((await get('https://fapi.binance.com/fapi/v1/fundingInfo')).map(a => [a.symbol, +a.fundingIntervalHours])); specialAt = now(); }
      return (await get('https://fapi.binance.com/fapi/v1/premiumIndex')).map(a => [a.symbol, +a.lastFundingRate, +a.nextFundingTime, special.get(a.symbol) || 8]);
    },
    async OKX() { return (await get('https://www.okx.com/api/v5/public/funding-rate?instId=ANY')).data.map(a => [a.instId, +a.fundingRate, +a.fundingTime, (a.nextFundingTime - a.fundingTime) / HOUR]); },
    async Bybit() { return []; },
    async Gate() { return (await get('https://api.gateio.ws/api/v4/futures/usdt/contracts')).map(a => [a.name, null, a.funding_next_apply * 1000, a.funding_interval / 3600]); },
    async Bitget() { return (await get('https://api.bitget.com/api/v2/mix/market/current-fund-rate?productType=USDT-FUTURES')).data.map(a => [a.symbol, +a.fundingRate, +a.nextUpdate, +a.fundingRateInterval]); },
  };
  async function funding(v) { const out = []; for (const [id, r, t, h] of await FUNDING[v]()) { const x = byId[v].get(id); if (x && t > 0 && (r == null || Number.isFinite(r))) out.push([x.coin, r, t, h > 0 && h <= 24 ? h : 8]); } return out; }
  // 24 hours' turnover where the quotes have none.
  async function volumes(v) { if (v !== 'Binance') return []; return (await get('https://fapi.binance.com/fapi/v1/ticker/24hr')).map(a => [byId.Binance.get(a.symbol)?.coin, +a.quoteVolume]).filter(a => a[0]); }

  // Closing prices, oldest first: [[start of the hour (or four), price]]. step 1 or 4 hours
  async function candles(v, coin, step, n) {
    const x = spec[v].get(coin); if (!x) return []; const id = encodeURIComponent(x.id), u = {
      Binance: () => get(`https://fapi.binance.com/fapi/v1/klines?symbol=${id}&interval=${step}h&limit=${n}`).then(l => l.map(a => [a[0], a[4]])),
      OKX: () => get(`https://www.okx.com/api/v5/market/candles?instId=${id}&bar=${step}H&limit=${n}`).then(q => q.data.map(a => [a[0], a[4]])),
      Bybit: () => get(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${id}&interval=${step * 60}&limit=${n}`).then(q => q.result.list.map(a => [a[0], a[4]])),
      Gate: () => get(`https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=${id}&interval=${step}h&limit=${n}`).then(l => l.map(a => [a.t * 1000, a.c])),
      Bitget: () => get(`https://api.bitget.com/api/v2/mix/market/candles?symbol=${id}&productType=USDT-FUTURES&granularity=${step}H&limit=${n}`).then(q => q.data.map(a => [a[0], a[4]])),
      'OKX现货': () => get(`https://www.okx.com/api/v5/market/candles?instId=${id}&bar=${step}H&limit=${n}`).then(q => q.data.map(a => [a[0], a[4]])),
      'Gate现货': () => get(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${id}&interval=${step}h&limit=${n}`).then(l => l.map(a => [a[0] * 1000, a[2]])),
      'Bitget现货': () => get(`https://api.bitget.com/api/v2/spot/market/candles?symbol=${id}&granularity=${step}h&limit=${n}`).then(q => q.data.map(a => [a[0], a[4]])),
    }[v]; return (await u()).map(a => [+a[0], +a[1] / x.f]).filter(a => a[1] > 0).sort((a, b) => a[0] - b[0]);
  }
  // What was really settled since a time: [[time, rate]]
  async function settled(v, coin, from) {
    const x = spec[v].get(coin); if (!x) return []; const id = encodeURIComponent(x.id), t = now(), l = await {
      Binance: () => get(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${id}&startTime=${from}&limit=1000`).then(l => l.map(a => [a.fundingTime, a.fundingRate])),
      OKX: () => get(`https://www.okx.com/api/v5/public/funding-rate-history?instId=${id}&limit=100`).then(q => q.data.map(a => [a.fundingTime, a.realizedRate || a.fundingRate])),
      Bybit: () => get(`https://api.bybit.com/v5/market/funding/history?category=linear&symbol=${id}&startTime=${from}&endTime=${t}&limit=200`).then(q => q.result.list.map(a => [a.fundingRateTimestamp, a.fundingRate])),
      Gate: () => get(`https://api.gateio.ws/api/v4/futures/usdt/funding_rate?contract=${id}&limit=200`).then(l => l.map(a => [a.t * 1000, a.r])),
      Bitget: () => get(`https://api.bitget.com/api/v2/mix/market/history-fund-rate?symbol=${id}&productType=USDT-FUTURES&pageSize=100`).then(q => q.data.map(a => [a.fundingTime, a.fundingRate])),
      'OKX现货': () => get(`https://www.okx.com/api/v5/finance/savings/lending-rate-history?ccy=${encodeURIComponent(x.id.slice(0, -5))}&limit=100`).then(q => q.data.map(a => [a.ts, -a.rate / 365 / 24])), // the interest of every hour, given by the year
    }[v](); return l.map(a => [+a[0], +a[1]]).filter(a => a[0] >= from && a[0] <= t && Number.isFinite(a[1])).sort((a, b) => a[0] - b[0]);
  }

  // Deposits and withdrawals: open is one network on which both work. Three exchanges tell it without a key. -> [[coin, open]]
  const both = l => l.length ? l.some(Boolean) : null;
  const CHAINS = {
    async Gate(c) { const f = x => [x.currency, x.delisted ? null : both((x.chains || []).map(y => !y.withdraw_disabled && !y.deposit_disabled))]; return c ? [f(await get('https://api.gateio.ws/api/v4/spot/currencies/' + encodeURIComponent(c)))] : (await get('https://api.gateio.ws/api/v4/spot/currencies')).filter(x => !x.currency.includes('_')).map(f); },
    async Bitget(c) { return (await get('https://api.bitget.com/api/v2/spot/public/coins' + (c ? '?coin=' + encodeURIComponent(c) : ''))).data.map(x => [x.coin.toUpperCase(), both((x.chains || []).map(y => y.withdrawable === 'true' && y.rechargeable === 'true'))]); },
    async Binance(c) { if (c) return []; return (await get('https://www.binance.com/bapi/capital/v1/public/capital/getNetworkCoinAll')).data.map(x => [x.coin, both((x.networkList || []).map(y => y.depositEnable && y.withdrawEnable))]); },
  };
  async function chains(v, coin) { return (await CHAINS[v](coin)).filter(a => a[1] !== null).map(a => [split(String(a[0]).toUpperCase())[0], a[1]]); }

  // ---- Order books of the coins that are looked at closely: complete pictures of the first levels, so nothing has to be pieced together
  // (OKX and Bybit send changes). One connection per exchange; coins come and go on it.
  const want = Object.fromEntries(ALL.map(v => [v, new Set()])), on = {}, parts = new Map(), last = Object.fromEntries(ALL.map(v => [v, 0])), had = new Map();
  // Books that come as one picture and then changes: kept complete, the nearest 40 levels are handed on.
  function changes(v, x, whole, b, a, t) { const k = v + '|' + x.id; let d = parts.get(k); if (whole) parts.set(k, d = { b: ladder(-1), a: ladder(1) }); if (!d) return; d.b.put(b); d.a.put(a); seen(v, x, d.b.top(40), d.a.top(40), t); }
  const clear = v => { for (const m of [parts, had]) for (const k of m.keys()) if (k.startsWith(v + '|')) m.delete(k); api.cut?.(v); }, id = (v, c) => spec[v].get(c)?.id, seen = (v, x, b, a, t) => { last[v] = now(); if (api.book(v, x.coin, rows(b, x.f, x.unit), rows(a, x.f, x.unit), +t || now()) !== false) had.set(v + '|' + x.id, now()); };
  // One coin again from the start: a change was missed, or nothing usable has come of it for a minute although the line is alive.
  function again(v, x) { const k = v + '|' + x.id, ws = on[v]?.ws; parts.delete(k); api.cut?.(v, x.coin); if (!want[v].has(x.coin) || now() - (redo.get(k) || 0) < 60000) return; redo.set(k, now()); if (ws?.readyState === 1) for (const o of [false, true]) for (const m of WS[v].sub([x.id], o)) ws.send(m); }
  const redo = new Map(); function silent() { for (const v of ALL) if (on[v]?.ws?.readyState === 1 && now() - last[v] < 5000) for (const c of want[v]) { const x = spec[v].get(c), k = v + '|' + x?.id; if (!x) continue; if (!had.has(k)) had.set(k, now()); else if (now() - had.get(k) > 60000) again(v, x); } }
  function okx(v, x, whole, a) { const k = v + '|' + x.id, d = parts.get(k); if (!whole && d && a.prevSeqId != null && d.seq != null && +a.prevSeqId !== d.seq) { parts.delete(k); again(v, x); return; } changes(v, x, whole, a.bids, a.asks, a.ts); const n = parts.get(k); if (n && a.seqId != null) n.seq = +a.seqId; }
  const WS = {
    Binance: { url: 'wss://fstream.binance.com/public/ws', sub: (l, o) => [J({ method: o ? 'SUBSCRIBE' : 'UNSUBSCRIBE', params: l.map(x => x.toLowerCase() + '@depth20' + (api.fast ? '@100ms' : '')), id: 1 })], handle(q) { const x = q.e === 'depthUpdate' && byId.Binance.get(q.s); if (x) seen('Binance', x, q.b, q.a, q.T); } },
    // OKX: every change names the one before it (prevSeqId); if that is not the one we have, something was missed.
    OKX: { url: 'wss://ws.okx.com:8443/ws/v5/public', ping: () => 'ping', sub: (l, o) => [J({ op: o ? 'subscribe' : 'unsubscribe', args: l.map(x => ({ channel: 'books', instId: x })) })], handle(q) { const x = q.arg?.channel === 'books' && byId.OKX.get(q.arg.instId); if (x) for (const a of q.data || []) okx('OKX', x, q.action === 'snapshot', a); } },
    Bybit: {
      url: 'wss://stream.bybit.com/v5/public/linear', ping: () => J({ op: 'ping' }), sub: (l, o) => l.map(x => J({ op: o ? 'subscribe' : 'unsubscribe', args: ['orderbook.200.' + x] })), // ten times a second (50 levels would come fifty times); one each: a name it does not know makes it refuse all of a message
      handle(q) {
        const x = q.topic?.startsWith('orderbook.200.') && byId.Bybit.get(q.data?.s); if (x) changes('Bybit', x, q.type === 'snapshot' || q.data.u === 1, q.data.b, q.data.a, q.cts || q.ts);
      },
    },
    Gate: { url: 'wss://fx-ws.gateio.ws/v4/ws/usdt', headers: DECIMAL, ping: () => J({ time: Math.floor(now() / 1000), channel: 'futures.ping' }), sub: (l, o) => l.map(x => J({ time: Math.floor(now() / 1000), channel: 'futures.order_book', event: o ? 'subscribe' : 'unsubscribe', payload: [x, '20', '0'] })), handle(q) { const r = q.channel === 'futures.order_book' && q.event === 'all' && q.result, x = r && byId.Gate.get(r.contract); if (x) seen('Gate', x, r.bids.map(a => [a.p, Math.abs(a.s)]), r.asks.map(a => [a.p, Math.abs(a.s)]), r.t); } },
    Bitget: { url: 'wss://ws.bitget.com/v2/ws/public', ping: () => 'ping', sub: (l, o) => [J({ op: o ? 'subscribe' : 'unsubscribe', args: l.map(x => ({ instType: 'USDT-FUTURES', channel: 'books15', instId: x })) })], handle(q) { const x = q.arg?.channel === 'books15' && byId.Bitget.get(q.arg.instId); if (x) for (const a of q.data || []) seen('Bitget', x, a.bids, a.asks, a.ts); } },
  };
  WS['OKX现货'] = { ...WS.OKX, handle(q) { const x = q.arg?.channel === 'books' && byId['OKX现货'].get(q.arg.instId); if (x) for (const a of q.data || []) okx('OKX现货', x, q.action === 'snapshot', a); } };
  WS['Bitget现货'] = { ...WS.Bitget, sub: (l, o) => [J({ op: o ? 'subscribe' : 'unsubscribe', args: l.map(x => ({ instType: 'SPOT', channel: 'books15', instId: x })) })], handle(q) { const x = q.arg?.channel === 'books15' && byId['Bitget现货'].get(q.arg.instId); if (x) for (const a of q.data || []) seen('Bitget现货', x, a.bids, a.asks, a.ts); } };
  WS['Gate现货'] = { url: 'wss://api.gateio.ws/ws/v4/', ping: () => J({ time: Math.floor(now() / 1000), channel: 'spot.ping' }), sub: (l, o) => l.map(x => J({ time: Math.floor(now() / 1000), channel: 'spot.order_book', event: o ? 'subscribe' : 'unsubscribe', payload: [x, '20', '100ms'] })), handle(q) { const r = q.channel === 'spot.order_book' && q.event === 'update' && q.result, x = r && byId['Gate现货'].get(r.s); if (x) seen('Gate现货', x, r.bids, r.asks, r.t); } };
  // coins: the set for one exchange. Those that went are left, new ones are added; without any the line is closed.
  function books(v, coins) {
    const w = WS[v], next = new Set([...coins].filter(c => id(v, c))), old = want[v]; want[v] = next;
    if (!next.size) { if (on[v]) { api.drop('arb:' + v); on[v] = null; clear(v); } return; }
    if (!on[v]) { on[v] = { ws: null }; api.connect('arb:' + v, v, { url: api.ws?.[v] || w.url, ping: w.ping, headers: w.headers, stale: 60000, subs: () => w.sub([...want[v]].map(c => id(v, c)), true), open: ws => { on[v].ws = ws; clear(v); }, handle: w.handle, alive: q => !(q.event && q.event !== 'all' && q.event !== 'update') && !q.op && !('result' in q && q.id === 1) && q.channel !== 'futures.pong' && q.channel !== 'spot.pong' }); return; }
    const ws = on[v].ws; if (ws?.readyState !== 1) return; // on opening it asks for all that is wanted then
    const gone = [...old].filter(c => !next.has(c)), more = [...next].filter(c => !old.has(c));
    for (const [l, o] of [[gone, false], [more, true]]) if (l.length) for (const m of w.sub(l.map(c => id(v, c)).filter(Boolean), o)) ws.send(m); for (const c of gone) { parts.delete(v + '|' + id(v, c)); had.delete(v + '|' + id(v, c)); api.cut?.(v, c); }
  }
  return { NAMES, SPOT, ALL, FEE, spec, specs, hold, loans, clear, quotes, funding, volumes, candles, settled, chains, CHAINS: Object.keys(CHAINS), books, silent, lastBook: v => last[v], want: v => want[v] };
};
Object.assign(module.exports, { NAMES, SPOT, ALL, FEE, split });
