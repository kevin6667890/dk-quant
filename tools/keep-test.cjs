// What is kept for good: order books once a second (depth.cjs), funding rates and deposits (keep-run.cjs). node tools/keep-test.cjs
const D = require('../server/depth.cjs'), K = require('../server/keep-run.cjs'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'); let ok = 0, wrong = 0;
const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); g ? ok++ : wrong++; console.log((g ? 'PASS ' : 'FAIL ') + n + (g ? '' : ' ' + JSON.stringify(a) + ' instead of ' + JSON.stringify(b))); };
// middle 100: 99.99 is 0.01% away, 99.95 0.05%, 99.5 0.5%, 97 3%
const bids = new Map([[99.5, 1000], [99.99, 100], [97, 5], [99.95, 200]]), asks = new Map([[100.01, 100], [100.02, 300], [100.03, 1], [100.04, 1], [100.05, 1], [100.06, 1]]);
is('bids: best first, sums from the middle', D.side(bids, 1, 100), [[99.99, 100, 99.95, 200, 99.5, 1000, 97, 5], [10, 10, 30, 30, 30, 129, 129, 129]]);
is('asks: five levels, nothing said beyond the last', D.side(asks, 0, 100), [[100.01, 100, 100.02, 300, 100.03, 1, 100.04, 1, 100.05, 1], [10, 40, 40, null, null, null, null, null]]);
is('no further than it is complete', D.side(bids, 1, 100, 99.8)[1], [10, 10, 30, 30, 30, null, null, null]);
is('a whole line', D.row(5000, 'BTC', 'OKX', { b: new Map([[99, 1000]]), a: new Map([[101, 2000]]), bb: 99, ba: 101, at: 4900 }), [5000, 'BTC', 'OKX', 100, [99, 1000], [101, 2000], [0, 0, 0, 0, 0, 0, 99, null], [0, 0, 0, 0, 0, 0, 202, null]]);
is('what changed, what is gone', K.changes({ a: [1, 2], b: 3, c: 1 }, { a: [1, 2], b: 4, d: 5 }), { b: 4, d: 5, c: null });
const many = f => Array.from({ length: 120 }, (_, i) => f('C' + i));
is('Gate says what is shut', K.chainsOf('Gate', [...many(c => ({ currency: c, chains: [] })), { currency: 'X', chains: [{ name: 'ETH', deposit_disabled: true, withdraw_disabled: false }, { name: 'SOL', deposit_disabled: false, withdraw_disabled: false }] }, { currency: 'OLD', delisted: true }]).X, { ETH: 2, SOL: 3 });
is('Bitget says it in words', K.chainsOf('Bitget', { data: [...many(c => ({ coin: c, chains: [] })), { coin: 'X', chains: [{ chain: 'BSC', rechargeable: 'false', withdrawable: 'false' }, { chain: 'ERC20', rechargeable: 'true', withdrawable: 'false' }] }] }).X, { BSC: 0, ERC20: 1 });
is('Binance', K.chainsOf('Binance', { data: [...many(c => ({ coin: c })), { coin: 'X', networkList: [{ network: 'BSC', depositEnable: true, withdrawEnable: true }] }] }).X, { BSC: 3 }); is('an empty answer is no answer', (() => { try { K.chainsOf('Binance', { data: [] }); } catch (e) { return e.message; } })(), 'only 0 coins');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dkdepth-')), H = 3600000; let t = Date.UTC(2027, 0, 4, 18, 59, 58); const x = { b: new Map([[99, 1]]), a: new Map([[101, 2]]), bb: 99, ba: 101 };
  const d = D({ dir, log() { }, now: () => t, books: () => [['BTC', 'OKX', { ...x, at: t - 5 }, null], ['BTC', 'Bybit', { ...x, at: t - 7000 }, null]] }); for (let i = 0; i < 4; i++) { d.take(); t += 1000; } await d.write();
  const lines = f => fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').length; is('each second into its own hour, a dead book is left out', [fs.readdirSync(dir), lines('2027-01-04-18.jsonl'), lines('2027-01-04-19.jsonl')], [['2027-01-04-18.jsonl', '2027-01-04-19.jsonl'], 2, 2]);
  await d.pack(); is('not packed right after the hour', fs.readdirSync(dir).length, 2); is('', fs.readdirSync(dir)[0], '2027-01-04-18.jsonl'); t = Date.UTC(2027, 0, 4, 19, 6); await d.pack(); is('packed five minutes later, whole', [fs.readdirSync(dir), zlib.gunzipSync(fs.readFileSync(path.join(dir, '2027-01-04-18.jsonl.gz'))).toString().trim().split('\n').length], [['2027-01-04-18.jsonl.gz', '2027-01-04-19.jsonl'], 2]);
  d.take(); d.flush(); is('nothing is lost when it ends', lines('2027-01-04-19.jsonl'), 3); fs.rmSync(dir, { recursive: true }); console.log(ok, 'ok', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
})();
