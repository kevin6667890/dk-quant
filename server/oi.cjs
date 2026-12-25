'use strict';
// Keeps Binance's open interest every 5 minutes for good, because Binance itself only serves the latest 30 days.
// One file per contract: oi/BTCUSDT.csv, lines "time ms,contracts in coins,value in US dollars", oldest first.
// The first run fetches the 30 days Binance still has; after a stop the missing part is fetched the same way.
const fs = require('fs'), path = require('path');
const STEP = 300000, SPAN = 499 * STEP, BACK = 30 * 86400000 - 3600000, MIN_FREE = 3e9, MAX_FILES = 40;

// api: { dir, log, read(path) -> parsed answer of Binance, coins() -> contracts in use }
module.exports = function createOI(api) {
  const { dir, log } = api, last = new Map(), from = new Map(), stat = { rows: 0, failed: 0, issue: '' }; let busy = false, mb = 0;
  const file = s => path.join(dir, s + '.csv'), wait = ms => new Promise(r => setTimeout(r, ms));
  // Where the file ends; a line cut short by a power loss is taken off and fetched again.
  function open(s) {
    let t = 0;
    try {
      const f = file(s), size = fs.statSync(f).size, n = Math.min(size, 4096), b = Buffer.alloc(n), h = fs.openSync(f, 'r+');
      try {
        fs.readSync(h, b, 0, n, size - n); const end = b.lastIndexOf(10) + 1; if (end < n) fs.ftruncateSync(h, size - n + end);
        t = +b.subarray(0, end).toString().trimEnd().split('\n').at(-1).split(',')[0] || 0;
      } finally { fs.closeSync(h); }
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    last.set(s, t); return t;
  }
  async function fill(s) {
    for (let i = 0; i < 25; i++) {
      const now = Date.now(), done = last.get(s) ?? open(s), start = Math.max(done + 1, from.get(s) || 0, now - BACK), end = Math.min(now, start + SPAN);
      if (now - start < STEP) return;
      const d = await api.read(`/futures/data/openInterestHist?symbol=${s}&period=5m&limit=500&startTime=${start}&endTime=${end}`);
      if (!Array.isArray(d)) throw Error('unexpected answer');
      const rows = d.map(x => [+x.timestamp, +x.sumOpenInterest, +x.sumOpenInterestValue]).filter(x => x[0] > done && x.every(v => Number.isFinite(v) && v >= 0)).sort((a, b) => a[0] - b[0]).filter((x, k, a) => !k || x[0] !== a[k - 1][0]);
      if (rows.length) { fs.appendFileSync(file(s), rows.map(x => x[0] + ',' + x[1] + ',' + Math.round(x[2])).join('\n') + '\n'); last.set(s, rows.at(-1)[0]); stat.rows += rows.length; }
      if (end >= now) return; // up to date; newer points come with the next round
      from.set(s, end + 1); await wait(400); // also steps over a stretch without data, such as before a contract was listed
    }
  }
  async function round() {
    if (busy) return; busy = true;
    try {
      const l = fs.readdirSync(dir).filter(f => /^[A-Z0-9]+\.csv$/.test(f)), all = new Set(l.map(f => f.slice(0, -4))), s = fs.statfsSync(dir);
      mb = l.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0) / 1e6;
      for (const c of api.coins()) if (all.size < MAX_FILES) all.add(c); // a coin once kept stays kept, also after it leaves the home page
      if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full');
      let bad = '';
      for (const c of all) { try { await fill(c); } catch (e) { if (e.message !== 'HTTP 400') { stat.failed++; bad = c + ' ' + e.message; } } await wait(300); }
      stat.issue = bad;
    } catch (e) { stat.failed++; stat.issue = e.message; log('open interest:', e.message); }
    busy = false;
  }
  // A page asks for what is older than Binance's 30 days: one value per step, at most 1,000. Files are read again after ten minutes.
  const read = new Map(); const STEPS = [STEP, 3 * STEP, 12 * STEP, 48 * STEP, 288 * STEP];
  async function rows(s) {
    const c = read.get(s); if (c && Date.now() - c.at < 600000) return c.l; const l = (async () => { try { return (await fs.promises.readFile(file(s), 'utf8')).split('\n').map(x => x.split(',')).filter(x => x.length === 3).map(x => [+x[0], +x[1]]); } catch { return []; } })();
    if (read.size >= 4) read.delete(read.keys().next().value); read.set(s, { at: Date.now(), l }); return l;
  }
  return {
    round,
    message(ws, q) {
      if (q.op !== 'oi') return false; if (typeof q.s !== 'string' || !/^[A-Z0-9]{1,20}USDT$/.test(q.s) || !STEPS.includes(q.p) || !(q.from > 0) || !(q.to > q.from)) return true;
      rows(q.s).then(l => { const x = l.filter(r => r[0] % q.p === 0 && r[0] >= q.from && r[0] <= q.to).slice(-1000); if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(JSON.stringify({ k: 'oi', s: q.s, p: q.p, x })); }).catch(() => { }); return true;
    },
    start() { try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { stat.issue = e.message; log('open interest folder:', e.message); } setTimeout(round, 30000); setInterval(round, STEP); },
    status: () => ({ coins: last.size, newest: Math.max(0, ...last.values()) || null, mb: Math.round(mb * 100) / 100, ...stat }),
  };
};
