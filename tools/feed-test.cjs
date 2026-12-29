// What reaches the pages and the files: how far Binance's book is known after far levels were thrown away, the time of Gate's next settlement, the last
// picture of a candle on a slow line. node tools/feed-test.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), dir = path.join(__dirname, '../server'), D = require('../server/depth.cjs'); let wrong = 0;
const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); if (!g) wrong++; console.log((g ? 'PASS ' : 'FAIL ') + n, g ? '' : JSON.stringify([a, b])); };
(async () => {
  { // ---- flow.cjs ----
    process.env.FLOW_ALWAYS = 'BTCUSDT'; const conn = {}, links = new Map(); let snap = { lastUpdateId: 1, bids: [['99.9', '10'], ['99.8', '20'], ['99.1', '50'], ['95', '1']], asks: [['100.1', '1'], ['105', '1']] };
    const F = require('../server/flow.cjs')({ connect: (k, n, o) => { conn[k] = o; links.set(k, { key: k, state: '已连接' }); }, drop() { }, links, okx: new Map(), gate: new Map(), getJSON: async u => /depth/.test(u) ? snap : [], log: (...a) => console.log(...a), sendTo() { } }); F.start(); await new Promise(r => setTimeout(r, 20));
    const c = conn['f:BTCUSDT:Binance'], ws = { terminate() { is('the line is not cut', 1, 0); } }; let id = 1; c.open(ws); await new Promise(r => setTimeout(r, 20)); const send = (b, a) => { const u = id + 1; c.handle({ e: 'depthUpdate', s: 'BTCUSDT', U: u, u, pu: id, b, a }, ws); id = u; }, row = () => { const [coin, v, x, reach] = F.books()[0]; return D.row(Date.now(), coin, v, x, reach).slice(6).map(l => l.slice(-2)); };
    send([['99.9', '10']], []); is('99.9 / 100.1, known from 95 to 105', row(), [[8, 8], [0, 0]]);
    send([...Array.from({ length: 5000 }, (_, i) => [String(101.1 + i / 10000), '1']), ['104', '1']], [['100.1', '0'], ['104.2', '1']]); send(Array.from({ length: 5000 }, (_, i) => [String(101.1 + i / 10000), '0']).concat([['104', '0'], ['99.9', '10'], ['99.8', '20']]), [['100.1', '1']]);
    is('up to 104 and back: what was thrown away is not known, instead of too little', row()[0], [null, null]); snap = { lastUpdateId: 1, bids: [['99.9', '10'], ['99.8', '20'], ['99.1', '50'], ['95', '1']], asks: [['100.1', '1'], ['105', '1']] };
    const src = fs.readFileSync(path.join(dir, 'flow.cjs'), 'utf8'); is('the read that fills it in looks at what lies beyond the reach', /p <= mine\.reach\[1\] : p >= mine\.reach\[0\]/.test(src), true);
    // a coin of a millionth with the finest and the widest step
    const step = vm.runInNewContext(src.slice(src.indexOf('const LADDER'), src.indexOf('const bookStep')) + ';(' + /LADDER\[Math\.max\(0[^;]+\]/.exec(src)[0].replace(/^/, '(base,off)=>') + ')', {}); is('a price step always exists', [step(1e-9, -2), step(5e5, 3)], [1e-9, 5e5]);
  }
  { // ---- keep-run.cjs: Gate names the next settlement only with its contracts ----
    const t0 = Date.UTC(2026, 11, 29, 0); let now = t0, reads = 0; const out = [], spec = { Gate: new Map(Array.from({ length: 50 }, (_, i) => ['C' + i, { coin: 'C' + i, next: t0, h: 1 }])) }, src = fs.readFileSync(path.join(dir, 'keep-run.cjs'), 'utf8').split('\n'), end = src.findIndex(l => l.startsWith('async function chains()'));
    const V = { NAMES: ['Gate'], spec, async specs() { reads++; for (const x of spec.Gate.values()) x.next = Math.floor(now / 36e5 + 1) * 36e5; }, quotes: async () => [...spec.Gate.values()].map(x => [x.coin, 0, 0, 0, .001]) }, ctx = { Date: class extends Date { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } }, require: k => k === 'fs' ? { mkdirSync() { }, appendFileSync: (p, s) => out.push(JSON.parse(s)) } : k === './arb-venues.cjs' ? () => V : require(k), module: {}, process: { env: { DK_KEEP: '/tmp' } }, console, URL, AbortSignal, fetch, setTimeout };
    ctx.require.main = ctx.module; vm.runInNewContext('(function(){' + src.slice(0, end).join('\n') + '\nthis.rates=rates}).call(this)', ctx); const seen = []; let cur; for (const m of [2, 7, 27, 32, 57, 62]) { now = t0 + m * 6e4; await ctx.rates(); cur = out.at(-1)[3].C0 || cur; seen.push(cur[1]); } is('always the next one', seen, ['01:00', '01:00', '01:00', '01:00', '01:00', '02:00']); is('and the contracts are read once an hour more, not every time', reads, 2);
  }
  { // ---- quotes.cjs: a slow line ----
    const got = [], conn = {}, fast = { bufferedAmount: 0 }, slow = { bufferedAmount: 3e5 }, H = require('../server/quotes.cjs')({ connect: (k, n, o) => { conn[k] = o; }, drop() { }, links: new Map(), log() { }, sendTo: (w, t) => got.push([w === slow ? 'slow' : 'fast', t]), clients: () => [fast, slow], file: path.join(require('os').tmpdir(), 'dk-feed-' + process.pid) });
    for (const w of [fast, slow]) H.watch(w, [], [['BTCUSDT', '1m']]); got.length = 0; const k = (x, n) => conn['k:BTCUSDT|1m'].handle({ s: 'BTCUSDT', E: 5, k: { t: 1, o: '1', h: '1', l: '1', c: '1', v: '1', q: String(n), Q: '1', x, L: 77 } }); k(false, 300); k(true, 1000);
    is('the running candle is skipped on a slow line, its last picture is not', got.map(([w, t]) => [w, JSON.parse(t).x[6]]), [['fast', '300'], ['fast', '1000'], ['slow', '1000']]);
const told = [], sent = [], Q = require('../server/quotes.cjs')({ connect: (k, n, o) => { conn[k] = o; }, drop() { }, links: new Map(), sendTo: (w, t) => sent.push(JSON.parse(t)), clients: () => [fast], held: () => new Set(['ETHUSDT']), onTrades: l => told.push(...l) }); Q.watch(fast, ['BTCUSDT', 'ETHUSDT'], []); sent.length = 0;
    for (const s of ['BTCUSDT', 'ETHUSDT']) [5, 9, 2, 6].forEach((p, i) => conn['q:' + s].handle({ data: { e: 'aggTrade', s, p: String(p), T: Date.now(), a: i, l: i } })); await new Promise(r => setTimeout(r, 250));
    is('of a tenth of a second the high, the low and the last price', sent.map(q => q.x.map(([s, f]) => [s, f.map(x => x[0])])), [[['BTCUSDT', [9, 2, 6]], ['ETHUSDT', [9, 2, 6]]]]); is('and the coin with an alert goes to the phones', told, [['ETHUSDT', 9], ['ETHUSDT', 2], ['ETHUSDT', 6]]);
  }
  console.log(wrong ? wrong + ' wrong' : 'all right'); process.exit(wrong ? 1 : 0);
})();
