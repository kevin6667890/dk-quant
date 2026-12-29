// What stood still is written down with its name; short work is not. node tools/stall-test.cjs
const got = [], S = require('../server/stall.cjs')('test', x => got.push(x), { top: true }), wait = ms => new Promise(r => setTimeout(r, ms)), busy = ms => { const t = Date.now(); while (Date.now() - t < ms); }; let wrong = 0;
const is = (n, c, x) => { if (!c) wrong++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : JSON.stringify(x)); };
(async () => {
  await wait(300); const a = got.length; setTimeout(function short() { busy(80); }, 0); await wait(400); is('80 ms: nothing', !got.slice(a).some(x => x.did.some(d => /short/.test(d[0]))) , got);
  setTimeout(function slowOne() { busy(700); }, 0); await wait(1100); const x = got.find(x => /slowOne/.test(x.did[0]?.[0])) || got.at(-1) || { did: [], box: {}, programs: { ms: [] } }; is('0.7 s: written, with the name', x.ms > 450 && /slowOne/.test(x.did[0]?.[0]) && x.did[0][1] >= 690, got);
  if (process.platform === 'linux') { is('own work, by the processor clock', x.cpu > 500, x); is('the machine and its programs', x.box.user + x.box.nice + x.box.idle >= 0 && x.programs.ms.some(p => p[0] === 'stall-test.cjs'), x); }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600); await wait(300); is('waiting without computing: small cpu', got.slice(-2).some(x => x.ms > 400 && x.cpu < 200), got.at(-1));
  const s = await require('util').promisify(setTimeout)(10, 'v'); is('setTimeout still works with util.promisify', s === 'v', s); is('JSON as before', JSON.stringify(JSON.parse('{"a":[1,2]}', (k, v) => v === 2 ? 3 : v), null, 1) === '{\n "a": [\n  1,\n  3\n ]\n}', 0);
  console.log(wrong ? wrong + ' wrong' : 'all right'); process.exit(wrong ? 1 : 0);
})();
