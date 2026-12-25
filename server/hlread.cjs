'use strict';
// Reads one hour of Hyperliquid's own record of all trades: s3://hl-mainnet-node-data/node_fills_by_block/hourly/YYYYMMDD/H.lz4
// (Tokyo, whoever downloads pays). 30-60 MB, about 280 MB unpacked; it is read as it arrives and never kept, neither on disk nor as
// a whole in memory. Started by hl.cjs as a process of its own with the lowest priority: node hlread.cjs <hour, ms> <file to write>.
// Written: the liquidations, lines as in hist.cjs. Printed: one line { fills, n, usd, users, ... }, users = [address, area, dollars].
const fs = require('fs'), http = require('http'), https = require('https'), crypto = require('crypto'), zlib = require('zlib'), readline = require('readline'), { spawn } = require('child_process');
const REGION = 'ap-northeast-1', HOST = 'hl-mainnet-node-data.s3.ap-northeast-1.amazonaws.com', EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const KEYFILE = process.env.DK_AWS || '/etc/dk-quant/aws.json', TEST = process.env.DK_S3, HOUR = 3600000, BIG = 1e5; // DK_S3: http://127.0.0.1:... in tests
const pathOf = t => { const s = new Date(t).toISOString(); return `/node_fills_by_block/hourly/${s.slice(0, 10).replace(/-/g, '')}/${+s.slice(11, 13)}.lz4`; };
function key() { try { const k = JSON.parse(fs.readFileSync(KEYFILE, 'utf8')); return k.id && k.secret ? k : null; } catch { return null; } }

// AWS Signature Version 4 for a request without a body.
function sign({ id, secret }, method, host, path, now = new Date()) {
  const date = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = date.slice(0, 8), scope = `${day}/${REGION}/s3/aws4_request`, mac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
  const h = { host, 'x-amz-content-sha256': EMPTY, 'x-amz-date': date, 'x-amz-request-payer': 'requester' }, names = Object.keys(h).join(';');
  const ask = [method, path, '', ...Object.entries(h).map(([k, v]) => k + ':' + v), '', names, EMPTY].join('\n');
  const text = ['AWS4-HMAC-SHA256', date, scope, crypto.createHash('sha256').update(ask).digest('hex')].join('\n');
  const sig = crypto.createHmac('sha256', [day, REGION, 's3', 'aws4_request'].reduce(mac, 'AWS4' + secret)).update(text).digest('hex');
  return { ...h, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names}, Signature=${sig}` };
}
function request(k, method, t) { // resolves with the response; the caller reads or drops the body
  return new Promise((ok, no) => {
    const path = pathOf(t), u = new URL(TEST || 'https://' + HOST), q = (TEST ? http : https).request({ method, hostname: u.hostname, port: u.port || undefined, path, headers: sign(k, method, TEST ? u.host : HOST, path) }, ok);
    q.setTimeout(30000, () => q.destroy(Error('no answer'))); q.on('error', no); q.end();
  });
}
async function head(k, t) { const r = await request(k, 'HEAD', t); r.resume(); return { status: r.statusCode, etag: r.headers.etag, size: +r.headers['content-length'], modified: Date.parse(r.headers['last-modified']) }; }

const { baseOf } = require('./whales.cjs');

// One liquidation is filled in many pieces: what one account loses in one coin without a pause of a minute counts as one.
// The other side of these trades carries the same mark, so only the account that is named in it counts.
function collector() {
  const pos = new Map(), open = new Map(), rows = [], big = []; let fills = 0, bad = 0;
  const close = q => rows.push([q.t, 'Hyperliquid', q.c, baseOf(q.c), q.s === 'A' ? 'SELL' : 'BUY', +(q.usd / q.z).toPrecision(8), +q.z.toPrecision(12), Math.round(q.usd * 100) / 100, 0]) && q.usd >= 1e3 && big.push([q.t, q.last, q.c, q.s === 'A' ? 'SELL' : 'BUY', Math.round(q.usd), +q.z.toPrecision(12), q.u, q.ids, q.each, Math.round(q.lost)]);
  return {
    line(s) {
      if (!s) return; let l; try { l = JSON.parse(s).events; } catch { bad++; return; }
      for (const [u, f] of l || []) {
        fills++; const c = f.coin, z = +f.sz, px = +f.px; if (c[0] === '@' || c.includes('/') || !(z > 0) || !(px > 0)) continue; // spot
        if (!c.includes(':') || c.startsWith('xyz:')) pos.set(u + ' ' + c, Math.abs(+f.startPosition + (f.side === 'B' ? z : -z)) * px); // what is held after this trade
        const q = f.liquidation; if (!q || q.liquidatedUser?.toLowerCase() !== u.toLowerCase()) continue;
        const id = u + c + f.side, o = open.get(id), lost = (+f.fee || 0) - (+f.closedPnl || 0); /* what these trades cost the account */ if (o && f.time - o.last < 60000) { o.z += z; o.usd += z * px; o.last = f.time; o.ids.push(f.tid); o.each.push(Math.round(z * px)); o.lost += lost; } else { if (o) close(o); open.set(id, { t: f.time, last: f.time, c, s: f.side, z, usd: z * px, u: u.toLowerCase(), ids: [f.tid], each: [Math.round(z * px)], lost }); }
      }
    },
    end() {
      for (const o of open.values()) close(o); open.clear(); rows.sort((a, b) => a[0] - b[0]); const users = new Map();
      for (const [k, v] of pos) if (v >= BIG) { const [u, c] = k.split(' '), id = u + (c.startsWith('xyz:') ? ' xyz' : ' '); users.set(id, Math.max(users.get(id) || 0, v)); }
      return { rows, big, fills, bad, users: [...users].map(([k, v]) => [...k.split(' '), Math.round(v)]) };
    },
  };
}
async function main(t, out) {
  try { fs.writeFileSync('/proc/self/oom_score_adj', '900'); } catch { /* only to be the first to go when memory runs out */ }
  const began = Date.now(), k = key(); if (!k) throw Error('no key'); const r = await request(k, 'GET', t); if (r.statusCode !== 200) { r.resume(); throw Error('HTTP ' + r.statusCode); }
  const z = spawn('lz4', ['-dc'], { stdio: ['pipe', 'pipe', 'ignore'] }), code = new Promise((ok, no) => { z.on('error', e => no(e.code === 'ENOENT' ? Error('lz4 is not installed') : e)); z.on('close', ok); }), c = collector(); let got = 0; code.catch(() => { });
  r.on('data', b => { got += b.length; }); r.on('error', () => z.kill()); r.on('aborted', () => z.kill()); z.stdin.on('error', () => { }); r.pipe(z.stdin);
  for await (const s of readline.createInterface({ input: z.stdout, crlfDelay: Infinity })) c.line(s);
  if (await code !== 0 || got !== +r.headers['content-length']) throw Error('file incomplete'); const q = c.end(); if (!q.fills) throw Error('unknown format');
  fs.writeFileSync(out, zlib.gzipSync(q.rows.map(x => JSON.stringify(x)).join('\n') + (q.rows.length ? '\n' : '')));
  console.log(JSON.stringify({ etag: r.headers.etag, mb: Math.round(got / 1e5) / 10, sec: Math.round((Date.now() - began) / 100) / 10, rss: Math.round(process.memoryUsage().rss / 1048576), fills: q.fills, bad: q.bad, n: q.rows.length, usd: Math.round(q.rows.reduce((a, x) => a + x[7], 0)), users: q.users, big: q.big }));
}
module.exports = { key, head, sign, collector, pathOf, HOUR };
if (require.main === module) main(+process.argv[2], process.argv[3]).catch(e => { console.error(e.message); process.exit(1); });
