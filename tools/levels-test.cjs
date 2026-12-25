// The minute record: what a line holds, an old mark price, the day's end, an archive that must not be replaced. node tools/levels-test.cjs
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-')); let ok = 0, wrong = 0, feed, subs;
const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); g ? ok++ : wrong++; console.log(g ? '✓' : '✗', n, g ? '' : JSON.stringify(a) + ' ≠ ' + JSON.stringify(b)); };
(async () => {
  // Through the real whales.cjs, with one account and an invented feed.
  const st = globalThis.setTimeout, si = globalThis.setInterval; globalThis.setInterval = () => 0; globalThis.setTimeout = (f, ms) => ms > 1000 ? 0 : st(f, ms);
  fs.mkdirSync(dir + '/w'); fs.writeFileSync(dir + '/w/accounts.jsonl', JSON.stringify(['0xaa', 0, Date.now(), Date.now() + 9e6, 0, { BTC: [2, 50000, 47000, 1, 0], ETH: [-10, 1500, 1700, 1, 0] }, [['BTC', -1, 48000, 1, 'sl', -1, 5, 0]], Date.now()]) + '\n');
  globalThis.fetch = async (u, o) => { const q = o?.body && JSON.parse(o.body); if (q?.type !== 'metaAndAssetCtxs') throw Error('off'); return { ok: true, status: 200, json: async () => q.dex ? [{ universe: [] }, []] : [{ universe: [{ name: 'BTC' }, { name: 'ETH' }] }, [{ openInterest: '100', markPx: '50000' }, { openInterest: '1000', markPx: '1550' }]] }; };
  const w = require('../server/whales.cjs')({ connect: (k, v, o) => { feed = o.handle; subs = o.subs(); }, tap() { }, log() { }, dir: dir + '/w' }); w.start(); for (let k = 0; k < 100 && !subs; k++) await new Promise(r => st(r, 100));
  is('mark price asked for two coins only', subs.filter(s => /activeAssetCtx/.test(s)).map(s => JSON.parse(s).subscription.coin), ['BTC', 'ETH']);
  feed({ channel: 'activeAssetCtx', data: { coin: 'BTC', ctx: { markPx: '50010', oraclePx: '50020', openInterest: '101' } } });
  let t = Date.now(); const D = dir + '/l'; fs.mkdirSync(D); const L = require('../server/levels.cjs')({ dir: D, log() { }, version: 43, ages: w.ages, levels: w.levels, mark: w.mark, now: () => t }), name = x => new Date(x).toISOString().slice(0, 10); await L.take();
  const at = p => Math.round(Math.log(p) * 2000), rows = () => fs.readFileSync(D + '/' + name(t) + '.jsonl', 'utf8').trim().split('\n').map(x => JSON.parse(x)); is('BTC line', rows()[0], [t, 'BTC', 50000, 50010, 50020, 0, 101, 1, 2, 0, [[at(47000), 94, 0, 0]], [[at(48000), 48, 0, 0]], 43, [0, 0, 0, 0]]);
  is('no mark price yet for ETH: null, the rest is kept', rows()[1], [t, 'ETH', 1550, null, null, null, null, 1, 0, 1, [[at(1700), 0, 17, 0]], [], 43, [0, 0, null, null]]);
  t += 61000; await L.take(); is('an old mark price is not passed off as new', rows().filter(x => x[1] === 'BTC').at(-1).slice(3, 7), [null, null, 61, null]);
  const d0 = name(t), n0 = fs.readFileSync(D + '/' + d0 + '.jsonl', 'utf8'); await L.pack(); is('today stays as it is', fs.readdirSync(D), [d0 + '.jsonl']); t = Date.parse(d0) + 864e5 + 4 * 6e4; await L.pack(); is('four minutes after midnight still waiting', fs.readdirSync(D), [d0 + '.jsonl']);
  t += 2 * 6e4; await L.take(); await L.pack(); is('then packed, complete', [zlib.gunzipSync(fs.readFileSync(D + '/' + d0 + '.jsonl.gz')).toString() === n0, fs.existsSync(D + '/' + d0 + '.jsonl'), fs.existsSync(D + '/' + name(t) + '.jsonl')], [true, false, true]);
  fs.writeFileSync(D + '/' + d0 + '.jsonl', 'late\n'); await L.pack(); is('an archive is never replaced', [zlib.gunzipSync(fs.readFileSync(D + '/' + d0 + '.jsonl.gz')).toString() === n0, /exists/.test(L.status().issue)], [true, true]);
  const none = require('../server/levels.cjs')({ dir: D + '/x', log() { }, levels: () => null, mark: () => undefined }); await none.take(); is('nothing known, nothing written', none.status().lines, 0);
  console.log(ok, 'right,', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
})();
