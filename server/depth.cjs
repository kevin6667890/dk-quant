'use strict';
// Once a second each, one after the other so that the pages never wait for all of them, for BTC and ETH: the order books of the four exchanges as flow.cjs holds them anyway, so no connection is added. No exchange
// gives them out afterwards in this form, so they are kept for good: depth/2026-12-28-18.jsonl, one file per UTC hour, compressed after it.
// Lines: [time ms, coin, venue, ms since the book last changed, best five bids [price, coins, price, coins, ...], best five asks, bids, asks], the
// last two being what lies within 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1 and 2% of the middle, in thousands of dollars, added up from the
// middle; null where the book does not reach that far. A second without a line: that book was not there.
// api: { dir, log, books() -> [[coin, venue, { b, a, bb, ba, at }, reach or none]], now }
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises'), BANDS = [.0001, .0002, .0005, .001, .002, .005, .01, .02], TOP = 5, HOUR = 3600000, MIN_FREE = 5e9;

// One side of a book. bid: 1 or 0; reach: how far it is complete, where that is known (else as far as it goes).
function side(map, bid, mid, reach) {
  const sums = Array(BANDS.length).fill(0), top = []; let end = mid; for (const [p, q] of map) {
    const d = (bid ? mid - p : p - mid) / mid; if (d < 0) continue; if (bid ? p < end : p > end) end = p; for (let i = 0; i < BANDS.length; i++) if (d <= BANDS[i] + 1e-12) { sums[i] += p * q; break; }
    if (top.length < TOP || (bid ? p > top[TOP - 1][0] : p < top[TOP - 1][0])) { let i = top.length; while (i && (bid ? p > top[i - 1][0] : p < top[i - 1][0])) i--; top.splice(i, 0, [p, q]); if (top.length > TOP) top.pop(); }
  }
  if (reach > 0) end = reach; const far = (bid ? mid - end : end - mid) / mid; let s = 0; return [top.flatMap(([p, q]) => [p, +q.toPrecision(5)]), sums.map((x, i) => { s += x; return far >= BANDS[i] ? Math.round(s / 1000) : null; })];
}
function row(t, coin, venue, x, reach) { const mid = (x.bb + x.ba) / 2, [bt, bs] = side(x.b, 1, mid, reach?.[0]), [at, as] = side(x.a, 0, mid, reach?.[1]); return [t, coin, venue, t - x.at, bt, at, bs, as]; }

module.exports = function createDepth(api) {
  const { dir, log } = api, now = api.now || Date.now, stat = { lines: 0, last: null, ms: 0, max: 0, cpu: 0, mb: 0, issue: '' }, name = t => new Date(t).toISOString().slice(0, 13).replace('T', '-'); let held = [], full = false, packing = false;
  const fail = e => { if (stat.issue !== e.message) log('depth:', e.message); stat.issue = e.message; };
  // i: only the i-th of n parts. ms and max: how long one part held up the program lately (usual, longest of five minutes), waiting for the
  // processor included; cpu: what a second's work takes of the processor by itself.
  let usual = 0, work = 0, tops = [0, 0, 0, 0, 0]; const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
  function take(i = 0, n = 1) {
    const t = now(), a = process.hrtime.bigint(), c0 = cpu(); api.books().forEach(([c, v, x, reach], k) => { if (k % n === i && t - x.at < 6000) held.push([t, JSON.stringify(row(t, c, v, x, reach)) + '\n']); });
    const ms = Number(process.hrtime.bigint() - a) / 1e6; usual += (ms - usual) * .02; work += (cpu() - c0 - work) * .02; tops[0] = Math.max(tops[0], ms); stat.ms = Math.round(usual * 100) / 100; stat.max = Math.round(Math.max(...tops) * 10) / 10; stat.cpu = Math.round(work * n * 100) / 100; if (held.length > 20000) held.splice(0, 10000);
  }
  function files() { const m = new Map(); for (const [t, s] of held) m.set(name(t), (m.get(name(t)) || '') + s); return m; }
  async function write() { if (!held.length) return; if (full) { held = []; return; } const m = files(), n = held.length; held = []; try { for (const [f, s] of m) await fs.promises.appendFile(path.join(dir, f + '.jsonl'), s); stat.lines += n; stat.last = now(); stat.issue = ''; } catch (e) { fail(e); } }
  function flush() { try { for (const [f, s] of files()) if (!full) fs.appendFileSync(path.join(dir, f + '.jsonl'), s); } catch { } held = []; }
  // An hour is packed five minutes after its end, away from the full hour when much else runs.
  async function pack() {
    if (packing) return; packing = true; try {
      const s = await fs.promises.statfs(dir); full = s.bavail * s.bsize < MIN_FREE; if (full) fail(Error('disk nearly full')); let sum = 0;
      for (const f of await fs.promises.readdir(dir)) { const p = path.join(dir, f); if (!/^\d{4}-\d\d-\d\d-\d\d\.jsonl$/.test(f) || f.slice(0, 13) >= name(now() - HOUR / 12)) { sum += (await fs.promises.stat(p).catch(() => null))?.size || 0; continue; } if (fs.existsSync(p + '.gz')) throw Error(f + '.gz exists already'); await pipeline(fs.createReadStream(p), zlib.createGzip({ level: 7 }), fs.createWriteStream(p + '.gz.new')); await fs.promises.rename(p + '.gz.new', p + '.gz'); await fs.promises.unlink(p); sum += (await fs.promises.stat(p + '.gz')).size; }
      stat.mb = Math.round(sum / 1e5) / 10;
    } catch (e) { fail(e); } packing = false;
  }
  return { take, write, flush, pack, start() { try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { fail(e); return; } let k = 0; setInterval(() => { try { take(k++ % 8, 8); } catch (e) { fail(e); } }, 125); setInterval(() => { tops = [0, ...tops.slice(0, 4)]; }, 60000); setInterval(write, 10000); pack(); setInterval(pack, 5 * 60000); }, status: () => ({ ...stat }) };
};
Object.assign(module.exports, { side, row, BANDS });
