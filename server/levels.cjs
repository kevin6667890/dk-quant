'use strict';
// Once a minute, for BTC and ETH (SOL and HYPE since 2026-12-28): where the known liquidation prices and stop orders lie (levels() of whales.cjs). It cannot be
// fetched afterwards, so it is kept for good: levels/2026-12-25.jsonl, one file per UTC day, compressed once the day is over.
// Lines: [time ms, coin, price (mid), mark price, oracle price, seconds since the mark price came, open interest in coins,
// accounts, share of open interest known long %, short %, liquidations [[step, long, short, passed and not answered yet], ...],
// stops [[step, stops, take profits, passed], ...]]. Thousands of dollars; price of a step = exp(step / 2000), within 25% of the
// price; then (since program 43) the program that found them and the minutes since the positions, and since the stops, were last asked:
// [median, 90%, median, 90%], weighed by nothing but their number. Mark, oracle and open interest are null while they are older than a minute. A minute without a line: nothing was known.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises');
const COINS = ['BTC', 'ETH', 'SOL', 'HYPE'], MIN = 60000, MIN_FREE = 3e9;

// api: { dir, log, levels(coin), mark(coin) -> { mark, oracle, oi, at }, now }
module.exports = function createLevels(api) {
  const { dir, log } = api, now = api.now || Date.now, day = t => new Date(t).toISOString().slice(0, 10), stat = { lines: 0, last: null, bytes: 0, noMark: 0, issue: '' };
  let busy = false;
  const fail = e => { if (stat.issue !== e.message) log('levels:', e.message); stat.issue = e.message; };
  async function take() {
    const t = now(); let text = '';
    for (const c of COINS) {
      const l = api.levels(c); if (!l || !l.liq.length && !l.stops.length) continue; const m = api.mark(c), old = m ? Math.round((t - m.at) / 1000) : null, good = old !== null && old < 60; if (!good && (m || c === 'BTC' || c === 'ETH')) stat.noMark++;
      text += JSON.stringify([t, c, l.px, good ? m.mark : null, good ? m.oracle : null, old, good ? m.oi : null, l.cover.n, l.cover.long, l.cover.short, l.liq, l.stops, api.version ?? null, api.ages?.(c) ?? null]) + '\n';
    }
    if (!text) return;
    try { const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); await fs.promises.appendFile(path.join(dir, day(t) + '.jsonl'), text); stat.lines += text.split('\n').length - 1; stat.last = t; stat.bytes = text.length; stat.issue = ''; } catch (e) { fail(e); }
  }
  // Yesterday's file gets its last line before midnight; five minutes are left for a slow disk. An existing archive is never replaced.
  async function pack() {
    if (busy) return; busy = true;
    try {
      for (const f of await fs.promises.readdir(dir)) {
        if (!/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) || f.slice(0, 10) >= day(now() - 5 * MIN)) continue; const p = path.join(dir, f);
        if (fs.existsSync(p + '.gz')) throw Error(f + '.gz exists already'); await pipeline(fs.createReadStream(p), zlib.createGzip({ level: 9 }), fs.createWriteStream(p + '.gz.new')); await fs.promises.rename(p + '.gz.new', p + '.gz'); await fs.promises.unlink(p);
      }
    } catch (e) { fail(e); } busy = false;
  }
  const next = () => setTimeout(() => { take().catch(fail); next(); }, MIN - now() % MIN + 50); // on the full minute
  return { take, pack, start() { try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { fail(e); } next(); pack(); setInterval(pack, 10 * MIN); }, status: () => ({ ...stat }) };
};
