// Open interest kept by the server, as a page asks for it. node tools/oi-test.cjs
const fs = require('fs'), os = require('os'), path = require('path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oi-')); let ok = 0, wrong = 0; const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); g ? ok++ : wrong++; console.log(g ? '✓' : '✗', n, g ? '' : JSON.stringify(a) + ' ≠ ' + JSON.stringify(b)); };
const S = 3e5, t0 = Date.parse('2026-11-01T00:00:00Z'); fs.writeFileSync(dir + '/BTCUSDT.csv', Array.from({ length: 3000 }, (_, i) => `${t0 + i * S},${i},1`).join('\n') + '\n' + (t0 + 9e8));
const oi = require('../server/oi.cjs')({ dir, log() { }, read: async () => [], coins: () => [] }), ask = q => new Promise(r => { const ws = { readyState: 1, bufferedAmount: 0, send: m => r(JSON.parse(m)) }; oi.message(ws, { op: 'oi', ...q }); setTimeout(() => r(null), 300); });
(async () => {
  is('four hours a step', (await ask({ s: 'BTCUSDT', p: 48 * S, from: t0, to: t0 + 144 * S })).x, [[t0, 0], [t0 + 48 * S, 48], [t0 + 96 * S, 96], [t0 + 144 * S, 144]]); is('at most 1,000, the newest', (r => [r.x.length, r.x.at(-1)[1]])(await ask({ s: 'BTCUSDT', p: S, from: t0, to: t0 + 2500 * S })), [1000, 2500]);
  is('a coin that is not kept', (await ask({ s: 'XUSDT', p: S, from: 1, to: 2 })).x, []); is('nothing but a contract name is a file', await ask({ s: '../../etc/x', p: S, from: 1, to: 2 }), null); is('other steps are refused', await ask({ s: 'BTCUSDT', p: 1, from: 1, to: 2 }), null); is('other questions are not taken', oi.message({}, { op: 'flow' }), false);
  console.log(ok, 'right,', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
})();
