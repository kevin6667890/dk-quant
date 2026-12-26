'use strict';
// Once a minute, for BTC and ETH: how late each venue's trades reach this server. The tape shows a late fill as if it were 200 ms
// old (flow.cjs), and the trades themselves are not kept, so this is the only record of who was slow. By the venues' own clocks: a
// clock that is off shows as a steady delay, also below zero. lag/2026-12-25.jsonl, one file per UTC day, compressed after it.
// Lines: [time ms, contract, { venue: [trades, median ms, 95% ms, longest ms, too late or too early to be shown] }].
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises'), MIN = 60000, MIN_FREE = 3e9;
// api: { dir, log, lags() -> { contract: { venue: [..] } } since the last call, now }
module.exports = function createLag(api) {
  const { dir, log } = api, now = api.now || Date.now, day = t => new Date(t).toISOString().slice(0, 10), stat = { lines: 0, last: null, issue: '' }; let busy = false, newest = {};
  const fail = e => { if (stat.issue !== e.message) log('delays:', e.message); stat.issue = e.message; };
  async function take() {
    const t = now(), l = await api.lags(); let text = ''; newest = l; for (const s in l) if (Object.keys(l[s]).length) text += JSON.stringify([t, s, l[s]]) + '\n'; if (!text) return;
    try { const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); await fs.promises.appendFile(path.join(dir, day(t) + '.jsonl'), text); stat.lines += text.split('\n').length - 1; stat.last = t; stat.issue = ''; } catch (e) { fail(e); }
  }
  async function pack() {
    if (busy) return; busy = true;
    try { for (const f of await fs.promises.readdir(dir)) { if (!/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) || f.slice(0, 10) >= day(now() - 5 * MIN)) continue; const p = path.join(dir, f); if (fs.existsSync(p + '.gz')) throw Error(f + '.gz exists already'); await pipeline(fs.createReadStream(p), zlib.createGzip({ level: 9 }), fs.createWriteStream(p + '.gz.new')); await fs.promises.rename(p + '.gz.new', p + '.gz'); await fs.promises.unlink(p); } } catch (e) { fail(e); } busy = false;
  }
  const next = () => setTimeout(() => { take().catch(fail); next(); }, MIN - now() % MIN + 80);
  return { take, pack, start() { try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { fail(e); } next(); pack(); setInterval(pack, 10 * MIN); }, status: () => ({ ...stat, now: Object.fromEntries(Object.entries(newest).map(([s, l]) => [s, Object.fromEntries(Object.entries(l).map(([v, x]) => [v, x[1]]))])) }) };
};
