// The arbitrage simulation with invented exchanges: every sum is worked out by hand here. node tools/arb-test.cjs
const E = require('../server/arb-engine.cjs'), V = require('../server/arb-venues.cjs'), fs = require('fs'), os = require('os'), path = require('path'); let ok = 0, wrong = 0;
const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); g ? ok++ : wrong++; console.log((g ? 'PASS ' : 'FAIL ') + n + (g ? '' : ' ' + JSON.stringify(a) + ' instead of ' + JSON.stringify(b))); }, near = (n, a, b, e = 1e-6) => is(n + (Math.abs(a - b) <= e ? '' : ` (${a} / ${b})`), Math.abs(a - b) <= e, true);
const HOUR = 3600000, MIN = 60000, T0 = Date.UTC(2027, 0, 4, 10, 20); // twenty past the hour
// A world of exchanges A, B, C. set(venue, bid, ask, size): price and depth; every tick quotes and books are sent again.
function world(o = {}) {
  const w = { t: o.t || T0, m: {}, trades: [], events: [], spec: {}, alive: {} }, names = ['A', 'B', 'C'], fee = { A: .0005, B: .0005, C: .001 };
  w.make = () => E({ names, fee, spec: (v, c) => w.spec[v + c] === undefined ? { step: 1, min: 1, usd: 5 } : w.spec[v + c], alive: v => w.alive[v] !== false, log() { }, trade: x => w.trades.push(x), event: x => w.events.push(x) }); w.e = w.make();
  w.set = (v, bid, ask, size = 1e6, r, next, h) => { const x = w.m[v] ||= { r: 0, next: T0 + 40 * MIN, h: 8, vol: 5e6 }; x.b = [[bid, size]]; x.a = [[ask, size]]; if (r != null) x.r = r; if (next) x.next = next; if (h) x.h = h; };
  w.send = (books = true) => { for (const v in w.m) { const x = w.m[v]; while (x.next <= w.t) x.next += x.h * HOUR; w.e.quote(v, [['X', x.b[0][0], x.a[0][0], x.vol, x.r, x.next, x.h]], w.t); if (books) { w.e.levels(v, 'X', x.b, x.a, w.t, w.t); w.e.touch('X', v); } } };
  w.past = (gaps, base = 1) => { for (const v in w.m) { const p = base * Math.exp((gaps[v] || 0) / 100), h0 = Math.floor(w.t / HOUR), l = n => Array.from({ length: n }, (_, i) => i); w.e.history(v, 'X', l(75).map(i => [(h0 - i) * HOUR, p]), l(180).map(i => [(Math.floor(h0 / 4) - i) * 4 * HOUR, p]), w.t); } };
  w.go = (ms, step = 1000) => { const end = w.t + ms; while (w.t < end) { w.t += Math.min(step, end - w.t); w.send(); if (w.t % 5000 < step) w.e.scan(w.t); w.e.step(w.t); } };
  w.pos = r => w.e.positions().filter(p => !r || p.rule === r); w.start = () => { w.send(); w.e.scan(w.t); }; return w;
}
// ---- Small parts ----
is('levels are eaten in order', E.take([[10, 1], [9, 2], [8, 5]], 4), { got: 4, usd: 36, last: 8 }); is('not beyond the limit', E.take([[10, 1], [9, 2], [8, 5]], 4, 9, true), { got: 3, usd: 28, last: 9 });
is('common step', [E.lot(1, 100), E.lot(.1, .01), E.lot(6, 4), E.lot(.001, 1000)], [100, .1, 12, 1000]); is('names', ['1000PEPE', '1000000MOG', '1MBABYDOGE', 'SHIB1000', '1INCH', '0G', 'US2000', 'BTC', '10000SATS'].map(V.split), [['PEPE', 1000], ['MOG', 1e6], ['BABYDOGE', 1e6], ['SHIB', 1000], ['1INCH', 1], ['0G', 1], ['US2000', 1], ['BTC', 1], ['SATS', 10000]]);

// ---- Gap and funding on our side: A 2% above B, funding paid by the longs at A ----
{
  const w = world(); w.set('A', 1.02, 1.0202, 1e6, .002, T0 + 40 * MIN, 8); w.set('B', .9998, 1, 1e6, -.001, T0 + 40 * MIN, 8); w.start(); w.go(3000); is('no history yet: nothing is done', w.pos().length, 0);
  w.past({}); w.go(6000); const p = w.pos('gap')[0]; is('in: short where it is dear, long where it is cheap', [p?.a, p?.b, p?.q], ['A', 'B', 2000]); near('sold and bought at the real prices', p.pa / p.pb, 1.02); near('fees going in', p.fee, 2040 * .0005 + 2000 * .0005);
  near('worth if closed now: spreads and all four fees are off', p.net, 2040 - 2000 - 2000 * 1.0202 + 2000 * .9998 - 2.02 - (2040.4 + 1999.6) * .0005, 1e-9);
  is('one position per coin and rule', (w.go(20000), w.pos('gap').length), 1); const at = T0 + 40 * MIN; w.go(at - w.t + 60000, 1000); w.e.settle('A', 'X', [[at, .002]], w.t); w.e.settle('B', 'X', [[at + 3, -.001]], w.t); near('funding: the short is paid .2%, the long is paid .1%', p.fund, 2000 * (1.02 + 1.0202) / 2 * .002 + 2000 * .9999 * .001, 1e-6);
  const f = p.fund; w.e.settle('A', 'X', [[at, .002]], w.t); near('told twice, counted once', p.fund, f); w.set('A', 1.0004, 1.0006); w.set('B', .9998, 1); w.go(3000); is('the gap is closed: out', [w.pos('gap').length, w.e.view(w.t).wait[0]?.why], [0, '价差合上了']);
  w.go(6 * MIN, 5000); const t = w.trades.find(x => x.rule === 'gap'); near('the finished trade', t.net, 2040 - 2000 - 2000 * 1.0006 + 2000 * .9998 - 2.02 - (2001.2 + 1999.6) * .0005 + f, 1e-3); near('its parts add up', t.price + t.fund - t.fee, t.net, 1e-3); const r = w.e.view(w.t).rules[0]; is('in the account', [r.n, r.win, Math.abs(r.net - t.net) < .01, r.rest], [1, 1, true, 0]);
}
// ---- What must not be done ----
{
  const good = o => { const w = world(o); w.set('A', 1.02, 1.0202, 1e6, .002); w.set('B', .9998, 1, 1e6, -.001); return w; }; let w = good(); w.start(); w.past({ A: 40 }); w.go(20000); is('two coins of one name: never', w.pos().length, 0);
  w = good(); w.start(); w.past({ A: 1.9 }); w.go(20000); is('the gap is always there: no', w.pos('gap').length, 0); w = good(); w.set('A', 1.02, 1.0202, 1e6, -.002); w.start(); w.past({}); w.go(20000); is('funding against us: no', w.pos('gap').length, 0);
  w = good(); w.alive.A = false; w.start(); w.past({}); w.go(20000); is('the line of one exchange is dead: no', w.pos().length, 0); w = good(); w.m.A.vol = 5e5; w.start(); w.past({}); w.go(20000); is('hardly traded: no', w.pos().length, 0);
  w = good(); w.start(); w.past({}); w.e.quote('A', [['X', 1.10, 1.1002, 5e6, .002, T0 + HOUR, 8]], w.t); { const s = w.send; w.send = () => { s(); w.e.quote('A', [['X', 1.10, 1.1002, 5e6, .002, T0 + HOUR, 8]], w.t); }; } w.go(20000); is('a book that disagrees with the quotes is stuck: no', w.pos().length, 0);
  w = good(); w.e.chain('A', [['X', false]], w.t); w.start(); w.past({}); w.go(20000); is('the coin cannot be moved: not for the gap rule', w.pos('gap').length, 0); w = good(); w.spec['AX'] = { step: 1, min: 1, usd: 5, ends: T0 + HOUR }; w.start(); w.past({}); w.go(20000); is('about to be taken off: no', w.pos().length, 0);
  w = good(); w.m.A.b = [[1.02, 300]]; w.m.B.a = [[1, 300]]; w.start(); w.past({}); w.go(9000); is('a thin book: only as much as there is', w.pos('gap')[0]?.q, 250);
}
// ---- One leg only: the other price is gone when the orders arrive ----
{
  const w = world(); w.set('A', 1.02, 1.0202, 1e6, .002); w.set('B', .9998, 1, 1e6, -.001); w.start(); w.past({}); w.e.scan(w.t); w.t += 5000; w.send(); w.e.step(w.t); w.set('B', 1.0098, 1.01, 1e6); w.t += 160; w.send(); w.e.step(w.t); const t = w.trades.find(x => x.rule === 'gap');
  is('one leg only: put back at once', [t?.why, w.pos('gap').length], ['single', 0]); near('the loss: the spread and two fees', t.net, 2000 * 1.02 - 2000 * 1.0202 - 2000 * (1.02 + 1.0202) * .0005, 1e-3); w.go(2000); is('and not again at once', w.trades.filter(x => x.rule === 'gap').length, 1);
  const y = world(); y.set('A', 1.02, 1.0202, 1e6, .002); y.set('B', .9998, 1, 1e6, -.001); y.start(); y.past({}); y.e.scan(y.t); y.t += 5000; y.send(); y.e.step(y.t); y.m.B.a = [[1, 800]]; y.t += 160; y.send(); y.e.step(y.t); const p = y.pos('gap')[0]; is('part of one leg: the rest is put back, the position is even', [p?.q, p?.la, p?.lb], [800, 800, 800]); near('at its price', p.cash, 800 * .02 - 1200 * .0002, 1e-9);
}
// ---- Getting out ----
{
  const start = () => { const w = world(); w.set('A', 1.02, 1.0202, 1e6, .002); w.set('B', .9998, 1, 1e6, -.001); w.start(); w.past({}); w.go(9000); return w; }, why = w => w.e.view(w.t).wait.find(x => x.r === 'gap')?.why; let w = start(); w.set('A', 1.08, 1.0802); w.go(2000); is('5% down: out', why(w), '亏到线了'); w.go(30 * MIN, 5000); is('and not back within two hours', w.pos('gap').length, 0);
  w = start(); w.set('A', 1.42, 1.4202); w.set('B', 1.3918, 1.392); w.go(2000); is('one leg has run away', why(w), '一条腿快爆了'); w = start(); w.set('A', 1.02, 1.0202, 1e6, -.05); w.go(2000); is('funding turned against us for more than the gap is worth', why(w), '费率不划算了'); w = start(); w.e.chain('B', [['X', true]], w.t); w.e.chain('B', [['X', false]], w.t); w.go(2000); is('deposits shut', why(w), '充提关了');
  w = start(); w.spec['BX'] = null; w.go(2000); is('the contract is gone', why(w), '合约要下架'); w = start(); delete w.m.B; w.go(90000); is('without prices nothing is done', w.pos('gap')[0]?.why, undefined); w.spec['BX'] = null; w.go(2000); is('gone, and no price', w.pos('gap')[0]?.why, 'gone'); w.go(12 * MIN, 1000); is('no price for ten minutes: written off below the last one', [w.pos('gap').length, w.e.view(w.t).wait.length + w.trades.length > 0], [0, true]);
  w = start(); w.go(24 * HOUR + MIN, 30000); is('24 hours', w.trades.find(x => x.rule === 'gap')?.why || w.e.view(w.t).wait[0]?.why, '拿满时间');
}
// ---- Deposits shut: funding first, and the way back when they open ----
{
  const w = world(); w.set('A', .7, .7002, 1e6, .001, T0 + 40 * MIN, 8); w.set('B', .9998, 1, 1e6, -.01, T0 + 40 * MIN, 1); w.e.chain('A', [['X', true]], w.t - HOUR); w.start(); w.past({}); w.go(20000); is('open: nothing', w.pos('shut').length, 0);
  w.e.chain('A', [['X', false]], w.t); w.go(20000); const p = w.pos('shut')[0]; is('shut: short the cheap one, long the dear one that pays', [p?.a, p?.b, p?.kind], ['A', 'B', 'eat']); w.go(2 * HOUR, 5000); is('stays while it pays', w.pos('shut').length, 1); w.e.chain('A', [['X', true]], w.t); w.go(2000); is('open again: out at once', w.e.view(w.t).wait.find(x => x.r === 'shut')?.why, '充提开了');
  w.go(11 * MIN, 1000); const q = w.pos('shut')[0]; is('and in the other way round, for the gap to close', [q?.a, q?.b, q?.kind], ['B', 'A', 'close']); w.set('A', .9978, .998, 1e6); w.go(3000); is('it closed', w.e.view(w.t).wait.find(x => x.k === 'close')?.why, '价差合上了'); is('told', w.events.some(x => x.includes('充提开了')), true);
}
// ---- Settled at different times ----
{
  const w = world(); w.set('A', 1.005, 1.0052, 1e6, .006, T0 + 40 * MIN, 1); w.set('B', .9998, 1, 1e6, .02, T0 + 3 * HOUR + 40 * MIN, 8); w.start(); w.past({}); w.go(20000); const p = w.pos('clock')[0]; is('A pays every hour, B wants its money in four', [p?.a, p?.b, p?.till], ['A', 'B', T0 + 2 * HOUR + 40 * MIN]);
  w.go(p.till - w.t, 5000); is('stays for what it came for', w.pos('clock').length, 1); w.go(30000); is('and is out before B asks', w.e.view(w.t).wait.find(x => x.r === 'clock')?.why || w.trades.find(x => x.rule === 'clock')?.why, '该收的收完了');
}
// ---- The rule to compare with: eight hours of settled funding ----
{
  const w = world({ t: T0 + 46 * MIN }); w.set('A', .97, .9702, 1e6, .004, T0 + 100 * MIN, 1); w.set('B', .9998, 1, 1e6, 0, T0 + 100 * MIN, 1); w.start(); w.past({}); const l = r => Array.from({ length: 8 }, (_, i) => [Math.floor(w.t / HOUR) * HOUR - i * HOUR, r]); w.e.rates('A', 'X', l(.001), w.t); w.e.rates('B', 'X', l(0), w.t); w.go(20000); is('.8% in eight hours: in, whatever the gap', w.pos('fund').map(p => [p.a, p.b]), [['A', 'B']]);
  w.e.rates('A', 'X', l(-.001), w.t); w.go(2000); is('the other way round now: out', w.e.view(w.t).wait.find(x => x.r === 'fund')?.why, '费率不划算了');
}
// ---- Money, funding near the edges, and a restart ----
{
  const w = world(); w.set('A', 1.02, 1.0202, 1e6, .002); w.set('B', .9998, 1, 1e6, -.001); w.start(); w.past({}); w.go(9000); const p = w.pos('gap')[0]; w.e.settle('A', 'X', [[p.t0 + 5000, .002]], p.t0 + 9000); is('settled five seconds after going in: not paid to us', p.fund, 0); w.e.settle('B', 'X', [[p.t0 - 4000, .001]], p.t0 + 9000); is('but charged if it is against us', p.fund < 0, true);
  w.go(MIN); const s = JSON.parse(JSON.stringify(w.e.save())), a = w.e.view(w.t), old = w.e; w.e = w.make(); w.e.load(s, w.trades, old.curve()); w.start(); w.past({}); w.go(2000); const b = w.e.view(w.t); is('kept over a restart', [b.pos.length, b.pos[0].id, b.pos[0].fund], [a.pos.length, a.pos[0].id, a.pos[0].fund]); const f = w.pos('gap')[0].fund; w.e.settle('B', 'X', [[p.t0 - 4000, .001]], w.t); near('funding is not counted again', w.pos('gap')[0].fund, f); is('no second position after it', w.pos('gap').length, 1);
  is('what has to be asked for: nothing before the hour, both legs after it', [w.e.due(w.t).l.length, (w.go(41 * MIN, 5000), w.e.due(w.t).l.map(x => x[0]).sort())], [0, ['A', 'B']]); is('at most 10,000 of a leg per rule', E.CAPITAL, 10000); const c = w.e.point(w.t); is('a point of the curve', c.length, 5);
}
// ---- The exchanges' answers become real coins ----
(async () => {
  const A = { 'fapi/v1/exchangeInfo': { symbols: [['1000PEPEUSDT', '1000PEPE', '100'], ...Array.from({ length: 25 }, (_, i) => ['Z' + i + 'USDT', 'Z' + i, '1'])].map(([symbol, baseAsset, stepSize]) => ({ symbol, baseAsset, quoteAsset: 'USDT', status: 'TRADING', contractType: 'PERPETUAL', underlyingType: 'COIN', filters: [{ filterType: 'LOT_SIZE', stepSize, minQty: '1' }, { filterType: 'MIN_NOTIONAL', notional: '5' }] })) }, 'ticker/bookTicker': [{ symbol: '1000PEPEUSDT', bidPrice: '0.01', askPrice: '0.0102' }, { symbol: 'NOPEUSDT', bidPrice: '1', askPrice: '2' }], premiumIndex: [{ symbol: '1000PEPEUSDT', lastFundingRate: '-0.001', nextFundingTime: 5000 }], fundingInfo: [{ symbol: '1000PEPEUSDT', fundingIntervalHours: 4 }], 'usdt/contracts': Array.from({ length: 25 }, (_, i) => ({ name: 'Y' + i + '_USDT', status: 'trading', quanto_multiplier: '100', order_size_min: 0, funding_interval: 14400, funding_next_apply: 9, funding_rate: '0.001', in_delisting: i === 1 })), 'usdt/tickers': [{ contract: 'Y0_USDT', highest_bid: '2', lowest_ask: '2.1', volume_24h_quote: '7', funding_rate: '-0.002' }] };
  const seen = [], conns = {}, x = V({ get: async u => { for (const k in A) if (u.includes(k)) return A[k]; throw Error('unknown ' + u); }, connect: (k, n, o) => { conns[n] = o; }, drop: k => { conns.dropped = k; }, book: (...a) => seen.push(a.slice(0, 4)), log() { } });
  await x.specs('Binance'); await x.specs('Gate'); is('a thousand in one', [x.spec.Binance.get('PEPE').step, x.spec.Gate.get('Y0').step, x.spec.Gate.get('Y1').ends], [100000, 100, 1]); is('quotes', [await x.quotes('Binance'), await x.quotes('Gate')], [[['PEPE', .00001, .0000102, null, null, null, null]], [['Y0', 2, 2.1, 7, -.002, null, null]]]); is('funding', await x.funding('Binance'), [['PEPE', -.001, 5000, 4]]);
  x.books('Binance', new Set(['PEPE'])); conns.Binance.handle({ e: 'depthUpdate', s: '1000PEPEUSDT', T: 1, b: [['0.01', '3']], a: [['0.0102', '4']] }); is('a book in real coins', seen[0], ['Binance', 'PEPE', [[.00001, 3000]], [[.0000102, 4000]]]); const sent = []; conns.Binance.open({ readyState: 1, send: m => sent.push(JSON.parse(m)) }); x.books('Binance', new Set(['Z1'])); is('coins come and go on one line', sent.map(m => m.method + m.params[0]), ['UNSUBSCRIBE1000pepeusdt@depth20@100ms', 'SUBSCRIBEz1usdt@depth20@100ms']); x.books('Binance', new Set()); is('without any the line is closed', conns.dropped, 'arb:Binance');
  // ---- The program and the part that guards it, with exchanges that refuse everything ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arb-')), got = [], S = require('../server/arb.cjs')({ log() { }, dir, off: true, others: () => 100, sendTo: (w, t) => got.push(JSON.parse(t)) }), page = {}; is('not for us', S.message(page, { op: 'board' }), false); S.message(page, { op: 'arb', on: 1 }); is('before it runs it says so', got[0]?.paused, '正在启动'); process.env.HTTPS_PROXY = ''; S.start(); await new Promise(r => setTimeout(r, 12000)); is('it runs, and one exchange that fails does not end it', S.status().on, true); S.closed(page); S.stop(); await new Promise(r => setTimeout(r, 500)); is('its accounts are on the disk', fs.existsSync(path.join(dir, 'state.json')), true);
  console.log(ok, 'right,', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
})();
