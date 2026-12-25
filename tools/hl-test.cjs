// Hyperliquid's hourly files against an invented Amazon: no key, a file not uploaded for the second time yet, one cut short, one that
// changes later, merging, the leaderboard before and after a restart, the ZIP, the list of accounts, and a file of full size.
// Needs lz4. node tools/hl-test.cjs [big]
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib'), { execFileSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-')), H = 3600000, KEY = dir + '/aws.json', sleep = ms => new Promise(r => setTimeout(r, ms));
let ok = 0, wrong = 0; const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); g ? ok++ : wrong++; console.log(g ? '✓' : '✗', n, g ? '' : JSON.stringify(a) + ' ≠ ' + JSON.stringify(b)); };
const files = {}, asked = []; let cut = false;
const s3 = http.createServer((q, r) => {
  asked.push(q.method + ' ' + q.url); const f = files[q.url]; if (!/^AWS4-HMAC-SHA256 Credential=AKIATEST\//.test(q.headers.authorization) || q.headers['x-amz-request-payer'] !== 'requester' || !f) { r.writeHead(403); return r.end(); }
  r.writeHead(200, { 'content-length': f.b.length, etag: f.etag, 'last-modified': new Date(f.m).toUTCString() }); if (q.method === 'HEAD') return r.end(); if (cut) { r.write(f.b.subarray(0, f.b.length / 2)); setTimeout(() => r.destroy(), 50); } else r.end(f.b);
});
const lz = s => execFileSync('lz4', ['-c'], { input: s, maxBuffer: 1e9 });
const F = (t, u, coin, side, sz, px, start, liq) => [u, { coin, px: String(px), sz: String(sz), side, time: t, startPosition: String(start), dir: 'x', tid: 1, oid: 1, ...(liq ? { liquidation: { liquidatedUser: liq, markPx: String(px), method: 'market' } } : {}) }];
const block = ev => JSON.stringify({ local_time: 'x', block_time: 'x', block_number: 1, events: ev }) + '\n';
s3.listen(0, async () => {
  process.env.DK_S3 = 'http://127.0.0.1:' + s3.address().port; process.env.DK_AWS = KEY;
  const { pathOf } = require('../server/hlread.cjs'), makeHl = require('../server/hl.cjs'), makeBoard = require('../server/board.cjs'), real = Date.now(); let off = 0;
  const top = Math.floor((real - 62 * 60000) / H) * H - H, clock = top + H + 63 * 60000, put = (t, s, etag, m = t + 2 * H) => { files[pathOf(t)] = { b: lz(s), etag, m }; };
  const body = t => block([F(t + 1000, '0xaa', 'BTC', 'A', 2, 50000, 5, '0xAA'), F(t + 1000, '0xbb', 'BTC', 'B', 2, 50000, 0, '0xAA')]) + block([F(t + 9000, '0xaa', 'BTC', 'A', 3, 49000, 3, '0xAA'), F(t + 9000, '0xcc', 'BTC', 'B', 3, 49000, 100, '0xAA')])
    + block([F(t + 200000, '0xaa', 'BTC', 'A', 1, 49000, 1, '0xAA')]) + block([F(t + 5000, '0xdd', 'xyz:GOLD', 'B', 10, 4000, -10, '0xdd'), F(t + 5000, '0xee', 'xyz:GOLD', 'A', 10, 4000, 500), F(t + 5000, '0xee', '@107', 'A', 1e6, 40, 1e9), F(t + 6000, '0xdd', 'kPEPE', 'A', 1e6, .01, 1e6, '0xdd')]) + block([]);
  const liqDir = dir + '/liq', hlDir = dir + '/hl'; fs.mkdirSync(liqDir); const dayStart = t => Math.floor((t - 5 * H) / (24 * H)) * 24 * H + 5 * H, dayOf = t => ({ start: dayStart(t), end: dayStart(t) + 24 * H });
  const d0 = new Date(top - 30 * H).toISOString().slice(0, 10); fs.writeFileSync(liqDir + '/' + d0 + '.jsonl', JSON.stringify({ t: top - 30 * H, start: 1 }) + '\n' + JSON.stringify([top - 30 * H, 'Binance', 'BTCUSDT', 'BTC', 'SELL', 1, 1, 7, 0]) + '\n');
  const users = []; let hl, board; const make = async () => { hl = makeHl({ dir: hlDir, log: () => { }, now: () => clock + off, hour: (t, f) => board.hour(t, f), seen: (l, t) => { users.push([t, l]); return l.length; } }); board = makeBoard({ dir: liqDir, log: console.log, dayOf, late: hl.files }); hl.prepare(); await board.load(); };
  const ask = d => { let x; board.message({ readyState: 1, bufferedAmount: 0, send: t => { x = JSON.parse(t); } }, { op: 'board', d }); return x; }, venue = q => q.v.find(x => x[0] === 'Hyperliquid');
  await make(); await hl.tick(); is('no key: nothing is asked', [asked.length, hl.status().key, hl.status().issue], [0, false, '']);
  fs.writeFileSync(KEY, '{"id":"AKIATEST","secret":"x"}');
  // The newest hour is there, but only its first upload; the one before it is complete.
  put(top, block([F(top, '0xaa', 'BTC', 'A', 1, 1, 1, '0xaa')]), '"first"', top + H + 120000); put(top - H, body(top - H), '"b"');
  await hl.tick(); is('first upload is left alone', asked, ['HEAD ' + pathOf(top)]); is('and says what it waits for', [hl.status().waits.hour, hl.status().waits.status], [new Date(top).toISOString().slice(0, 13), 200]); await hl.tick(); is('hour before it is read', hl.status().hours, 1);
  const rows = zlib.gunzipSync(fs.readFileSync(hl.files()[0][1])).toString().trim().split('\n').map(JSON.parse); const t1 = top - H;
  is('merged, one side only, no spot', rows, [[t1 + 1000, 'Hyperliquid', 'BTC', 'BTC', 'SELL', 49400, 5, 247000, 0], [t1 + 5000, 'Hyperliquid', 'xyz:GOLD', 'XAU', 'BUY', 4000, 10, 40000, 0], [t1 + 6000, 'Hyperliquid', 'kPEPE', 'PEPE', 'SELL', .01, 1e6, 10000, 0], [t1 + 200000, 'Hyperliquid', 'BTC', 'BTC', 'SELL', 49000, 1, 49000, 0]]);
  is('accounts with 100,000 dollars after their last trade', users.at(-1)[1], [['0xbb', '', 100000], ['0xcc', '', 5047000], ['0xee', 'xyz', 1960000]]);
  const w = ask(7); is('leaderboard: long, short, count, largest', venue(w).slice(1), [306000, 40000, 4, 247000]); is('up to', w.hl, top);
  cut = true; put(top, body(top), '"second"'); off += 6 * 60000; await hl.tick(); is('cut short: not counted', [hl.status().hours, hl.status().issue], [1, 'file incomplete']); cut = false; off += 11 * 60000; await hl.tick(); is('read on the next try', [hl.status().hours, hl.status().issue], [2, '']);
  put(top, body(top) + block([F(top + 700000, '0xaa', 'ETH', 'A', 1, 1000, 1, '0xaa')]), '"third"'); off += 71 * 60000;
  for (const f of Object.keys(files)) if (![pathOf(top), pathOf(top - H)].includes(f)) delete files[f]; for (let k = 0; k < 4; k++) await hl.tick();
  is('a file that changed replaces its hour', venue(ask(7)).slice(1), [613000, 80000, 9, 247000]); const before = [ask(0), ask(1), ask(7)].map(x => [x.all, x.v, x.c, x.top]); await make(); is('same after a restart', [ask(0), ask(1), ask(7)].map(x => [x.all, x.v, x.c, x.top]), before);
  is('nothing half-written stays', fs.readdirSync(hlDir).filter(f => !f.endsWith('.gz')), []);
  const T9 = top + H + 600000; board.part({ t: T9, venue: 'Hyperliquid', base: 'BTC', side: 'SELL', amount: 50000 }); board.part({ t: top + 5000, venue: 'Hyperliquid', base: 'BTC', side: 'SELL', amount: 99999 }); is('recognised at once: counts while its hour has no file, never beside the file', [venue(ask(7)).slice(1), ask(7).hlPart], [[663000, 80000, 10, 247000], 1]);
  await board.hour(top + H, hl.files()[0][1]); is('the file takes its place', [venue(ask(7)).slice(1), ask(7).hlPart], [[919000, 120000, 13, 247000], undefined]); await make();
  // An hour before the other venues began is kept but not on the leaderboard.
  await board.hour(top - 40 * H, hl.files()[0][1]); is('hours before the first record are left out', venue(ask(7)).slice(1), [613000, 80000, 9, 247000]);
  const D = dayOf(top - H), dl = require('../server/download.cjs')({ dir: liqDir, log: console.log, days: () => [{ day: 'x', ...D }], late: d => hl.files().filter(([t]) => t >= d.start && t < d.end).map(q => q[1]) }), sv = http.createServer((q, r) => dl.send(q.url, r)); await new Promise(r => sv.listen(0, r));
  fs.writeFileSync(dir + '/x.zip', Buffer.from(await (await fetch(`http://127.0.0.1:${sv.address().port}/?d=1`)).arrayBuffer())); const csv = execFileSync('python3', ['-c', `import zipfile;z=zipfile.ZipFile(${JSON.stringify(dir + '/x.zip')});print(z.testzip());print(z.read(z.infolist()[0]).decode('utf-8-sig'))`]).toString(); is('in the ZIP', [csv.startsWith('None'), csv.includes('Hyperliquid,xyz:GOLD,XAU,空单,4000,10,40000')], [true, true]);
  // The list of accounts: new ones are added, the list makes room when it is full.
  const whales = require('../server/whales.cjs')({ connect: () => { }, log: () => { }, dir: dir + '/w', tap: () => { } }); is('new accounts', [whales.seen([['0xAB', '', 2e5], ['0xab', 'xyz', 3e5]], real), whales.seen([['0xab', '', 2e5]], real), whales.status().accounts], [2, 0, 2]);
  fs.mkdirSync(dir + '/w2'); fs.writeFileSync(dir + '/w2/accounts.jsonl', Array.from({ length: 60000 }, (_, i) => JSON.stringify(['0x' + i, 0, i < 50000 ? i + 1 : 0, Date.now() + 9e6, i < 50000 ? 3 : 0, i < 50000 ? {} : null, null, 0])).join('\n') + '\n');
  const g = globalThis.fetch, si = globalThis.setInterval, st = globalThis.setTimeout; globalThis.fetch = () => Promise.reject(Error('off')); globalThis.setInterval = () => 0; globalThis.setTimeout = () => 0; const full = require('../server/whales.cjs')({ connect: () => { }, log: () => { }, dir: dir + '/w2', tap: () => { } }); full.start(); globalThis.setInterval = si; globalThis.setTimeout = st; globalThis.fetch = g;
  is('full list makes room', [full.status().accounts, full.seen([['0xnew', '', 5e5]], Date.now()), full.status().accounts], [60000, 1, 54001]);
  if (process.argv[2]) { // about the size of the real one: 660,000 fills, 280 MB
    let s = []; for (let i = 0, n = 0; n < 660000; i++) { const ev = []; for (let k = 0; k < 16; k++, n++) { const u = '0x' + (n * 7919 % 17000).toString(16).padStart(40, '0'), f = F(top - 9 * H + i * 80, u, k % 4 ? 'BTC' : 'xyz:NVDA', k % 2 ? 'A' : 'B', (n % 997) / 1000 + .001, 49000 + n % 500, n % 31, n % 400 ? null : u); Object.assign(f[1], { hash: '0x' + (n * 2654435761 % 2 ** 32).toString(16).padStart(64, '0'), closedPnl: '-0.003753', fee: '0.201943', feeToken: 'USDC', crossed: true, twapId: null, cloid: '0x' + n.toString(16).padStart(32, '0') }); ev.push(f); } s.push(block(ev)); }
    s = s.join(''); console.log('invented file', Math.round(s.length / 1048576), 'MB'); put(top - 9 * H, s, '"big"'); s = null; const out = dir + '/big'; const t0 = Date.now(); const q = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=160', path.join(__dirname, '../server/hlread.cjs'), String(top - 9 * H), out], { env: { ...process.env, DK_S3: await serve(files[pathOf(top - 9 * H)]) }, maxBuffer: 1e8 })); console.log({ ...q, users: q.users.length, wall: (Date.now() - t0) / 1000 }); }
  console.log(ok, 'right,', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
});
// execFileSync blocks this process, so the big file is served by another one.
async function serve(f) { fs.writeFileSync(dir + '/big.lz4', f.b); const p = require('child_process').spawn(process.execPath, ['-e', `const b=require('fs').readFileSync(${JSON.stringify(dir + '/big.lz4')});const s=require('http').createServer((q,r)=>{r.writeHead(200,{'content-length':b.length,etag:'x'});r.end(b);}).listen(0,()=>console.log(s.address().port));setTimeout(()=>process.exit(),60000)`]); return 'http://127.0.0.1:' + await new Promise(r => p.stdout.once('data', b => r(String(b).trim()))); }
