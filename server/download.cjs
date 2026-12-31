'use strict';
// The kept liquidations as spreadsheets: one CSV per Toronto day in a ZIP. GET /status?d=0 (today), 1 (yesterday), 7 (last seven
// days), m (this month), l (last month). One at a time, at most 20 an hour; a day is built in memory, so its size is known.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const HEAD = '\ufeff时间（多伦多）,交易所,合约,币种,爆的是,价格,数量,金额（美元）,备注\r\n';
const T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b, c) => { for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return c; };
const cell = v => { v = String(v ?? ''); return /[",\r\n]|^[=+@-]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
// api: { dir, log, days(kind) -> [{ day: '2026-12-24', start, end }], late(day) -> files of Hyperliquid's hours, put below the others }
module.exports = function createDownload(api) {
  let busy = false, log = []; const stat = { sent: 0, failed: 0 };
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  async function build(d) {
    const z = zlib.createDeflateRaw({ level: 6 }), out = []; let c = 0xffffffff, size = 0, rows = 0, text = HEAD; z.on('data', b => out.push(b)); const ended = new Promise((ok, no) => { z.on('end', ok); z.on('error', no); });
    const push = async () => { const b = Buffer.from(text); text = ''; c = crc(b, c); size += b.length; if (!z.write(b)) await new Promise(r => z.once('drain', r)); await new Promise(r => setImmediate(r)); };
    const files = [...new Set([d.start, d.end - 1].map(t => new Date(t).toISOString().slice(0, 10)))].map(day => { const p = path.join(api.dir, day + '.jsonl'); return fs.existsSync(p) ? p : p + '.gz'; }).concat(api.late?.(d) || []);
    for (const p of files) {
      if (!fs.existsSync(p)) continue; const src = p.endsWith('.gz') ? fs.createReadStream(p).pipe(zlib.createGunzip()) : fs.createReadStream(p);
      for await (const l of readline.createInterface({ input: src, crlfDelay: Infinity })) {
        if (l[0] !== '[') continue; let x; try { x = JSON.parse(l); } catch { continue; } if (x[1] === 'Bitfinex' || x[0] < d.start || x[0] >= d.end) continue; rows++;
        text += [clock.format(x[0]), x[1], x[2], x[3], x[4] === 'SELL' ? '多单' : '空单', x[5], x[6], x[7], [x[8] & 1 && '只有委托', x[8] & 2 && '晚到', x[8] & 4 && '数量是估的'].filter(Boolean).join(' ')].map(cell).join() + '\r\n'; if (text.length > 60000) await push();
      }
    }
    await push(); z.end(); await ended; return { name: '爆仓 ' + d.day + '.csv', data: Buffer.concat(out), crc: (c ^ 0xffffffff) >>> 0, size, rows };
  }
  async function send(url, res) {
    const kind = new URL(url, 'http://x').searchParams.get('d'), no = (code, t) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(t); };
    if (!['0', '1', '7', 'm', 'l'].includes(kind)) return no(400, 'd'); const now = Date.now(); log = log.filter(t => now - t < 3600000); if (busy || log.length >= 20) return no(429, '正在给别人打包，等一分钟再试'); log.push(now); busy = true; let gone = false; res.on('close', () => { gone = true; });
    try {
      const days = api.days(kind), put = b => new Promise(r => { if (gone || res.write(b)) r(); else { const done = () => { res.off('drain', done); res.off('close', done); r(); }; res.on('drain', done); res.on('close', done); } }); let at = 0; const central = [];
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="liquidations-${days[0].day}${days.length > 1 ? '_' + days.at(-1).day : ''}.zip"`, 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Disposition', 'Cache-Control': 'no-store' });
      for (const d of days) {
        if (gone) break; const f = await build(d); if (!f.rows) continue; const name = Buffer.from(f.name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8);
        const [y, m, dd] = d.day.split('-').map(Number); h.writeUInt16LE((y - 1980) << 9 | m << 5 | dd, 12); h.writeUInt32LE(f.crc, 14); h.writeUInt32LE(f.data.length, 18); h.writeUInt32LE(f.size, 22); h.writeUInt16LE(name.length, 26);
        const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50); e.writeUInt16LE(20, 4); h.copy(e, 6, 4, 30); e.writeUInt32LE(at, 42); central.push(e, name); for (const b of [h, name, f.data]) { await put(b); at += b.length; }
      }
      const dir = Buffer.concat(central), n = central.length / 2, end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16); await put(dir); res.end(end); stat.sent++;
    } catch (e) { stat.failed++; api.log('download:', e.message); if (res.headersSent) res.destroy(); else no(500, '打包失败'); }
    busy = false;
  }
  return { send, status: () => ({ ...stat }) };
};
