'use strict';
// Keeps every liquidation for good, one file per UTC day: liq/2026-12-23.jsonl, compressed to .jsonl.gz once the day is over.
// Lines: [time ms, venue, symbol, base, "SELL" = long liquidated / "BUY" = short liquidated, price, quantity as the venue gives it,
// US dollars or null, flags: 1 order only, 2 late feed, 4 size estimated, ms from the event until this server had it (since
// program 43)]. Whoever studies what the price did afterwards must count from event + that. Lines in {} mark a start of this program and
// which venues were down from that minute on, so a quiet hour can be told from a missing one.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises');
const J = JSON.stringify, MIN_FREE = 3e9;
const name = t => new Date(t).toISOString().slice(0, 10);

// api: { dir, log, down() -> names of venues without a connection, version }
module.exports = function createHistory(api) {
  const { dir, log } = api, wait = new Map(); let issue = '', lost = 0, written = 0, busy = false, wasDown = null, free = null, files = 0, bytes = 0;
  const line = (t, x) => { const d = name(t); let a = wait.get(d); if (!a) wait.set(d, a = []); if (a.length < 200000) a.push(J(x)); else lost++; };
  const num = v => Number.isFinite(v) && v > 0 ? +v.toPrecision(12) : null;
  function add(x) { line(x.t, [x.t, x.venue, x.symbol, x.base, x.side, num(x.price), num(x.qty), x.amount === null ? null : Math.round(x.amount * 100) / 100, (x.orderOnly ? 1 : 0) | (x.delayed ? 2 : 0) | (x.estimated ? 4 : 0), Date.now() - x.t]); }
  // Synchronous on purpose: it is a few KB every five seconds, and also runs while the program is stopping.
  function flush() {
    if (free !== null && free < MIN_FREE) { for (const a of wait.values()) lost += a.length; wait.clear(); issue = 'disk nearly full'; return; }
    for (const [d, a] of wait) {
      try { fs.appendFileSync(path.join(dir, d + '.jsonl'), a.join('\n') + '\n'); written += a.length; wait.delete(d); issue = ''; }
      catch (e) { if (issue !== e.message) log('history not saved:', e.message); issue = e.message; } // kept and tried again
    }
  }
  function measure() {
    try { const l = fs.readdirSync(dir).filter(f => /\.jsonl(\.gz)?$/.test(f)); files = l.length; bytes = l.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0); const s = fs.statfsSync(dir); free = s.bavail * s.bsize; } catch (e) { log('history size:', e.message); }
  }
  // A day is compressed an hour after it ends (events may be ten minutes late); the plain file goes only once the other is complete.
  async function pack() {
    if (busy) return; busy = true;
    try {
      const today = name(Date.now() - 3600000);
      for (const f of fs.readdirSync(dir)) {
        if (!/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) || f.slice(0, 10) >= today) continue; const p = path.join(dir, f);
        await pipeline(fs.createReadStream(p), zlib.createGzip({ level: 9 }), fs.createWriteStream(p + '.gz.tmp')); fs.renameSync(p + '.gz.tmp', p + '.gz'); fs.unlinkSync(p);
      }
    } catch (e) { log('history not compressed:', e.message); }
    busy = false; measure();
  }
  function mark() {
    const now = Date.now(), d = api.down().sort(), k = d.join(); if (k === wasDown) return; wasDown = k; line(now, { t: now, down: d });
  }
  return {
    add, flush,
    start() {
      try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { issue = e.message; log('history folder:', e.message); }
      const now = Date.now(); line(now, { t: now, start: api.version }); measure(); pack();
      setInterval(flush, 5000); setInterval(mark, 60000); setInterval(pack, 600000);
    },
    status: () => ({ files, mb: Math.round(bytes / 1e4) / 100, written, lost, freeGB: free === null ? null : Math.round(free / 1e8) / 10, issue }),
  };
};
