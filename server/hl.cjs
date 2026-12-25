'use strict';
// Hyperliquid's liquidations, an hour or so late, and the accounts with large positions, from its hourly files (hlread.cjs).
// A file appears just after its hour and is uploaded once more about an hour later; only that second one is read. Kept: one small
// file per UTC hour, hl/2026-12-24-18.jsonl.gz, apart from hist.cjs: that packs a day once it is over, and a line that came later
// would replace the packed day. Without a key (/etc/dk-quant/aws.json) nothing happens at all; a key is noticed within a minute.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { key, head, HOUR } = require('./hlread.cjs');
const MIN = 60000, BACK = 14 * 24, PACE = MIN, MIN_FREE = 3e9;
const name = t => new Date(t).toISOString().slice(0, 13).replace('T', '-') + '.jsonl.gz', timeOf = f => Date.parse(f.slice(0, 10) + 'T' + f.slice(11, 13) + ':00:00Z');

// api: { dir, log, hour(t, file) -> counts a finished hour, seen(users, t) -> new accounts, now }
module.exports = function createHl(api) {
  const { dir, log } = api, now = api.now || Date.now, have = new Set(), later = new Map(), again = new Map();
  let busy = false, on = false, pause = 0, refused = 0, child = null, issue = '', last = null, added = 0, readAt = 0, waits = null;
  const say = s => { if (s && s !== issue) log('Hyperliquid files:', s); issue = s; };
  function read(t) {
    return new Promise((ok, no) => {
      const tmp = path.join(dir, name(t) + '.tmp'); let out = '', err = '';
      child = spawn('nice', ['-n', '19', process.execPath, '--max-old-space-size=160', path.join(__dirname, 'hlread.cjs'), String(t), tmp], { stdio: ['ignore', 'pipe', 'pipe'] });
      const stop = setTimeout(() => child?.kill('SIGKILL'), 5 * MIN); child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err = (err + b).slice(-300); }); child.on('error', no);
      child.on('close', c => { clearTimeout(stop); child = null; try { if (c !== 0) throw Error(err.trim().split('\n').at(-1) || 'reader stopped'); const q = JSON.parse(out); fs.renameSync(tmp, path.join(dir, name(t))); ok(q); } catch (e) { try { fs.unlinkSync(tmp); } catch { } no(e); } });
    });
  }
  // The newest hour first, then back through two weeks; a file that was read soon after its hour is compared once more later.
  function next(n) {
    for (const [t, q] of again) if (n >= q.at) return t;
    const top = Math.floor((n - 62 * MIN) / HOUR) * HOUR - HOUR; for (let k = 0; k < BACK; k++) { const t = top - k * HOUR; if (have.has(t) || n < (later.get(t) || 0)) continue; return k > 5 && n - readAt < PACE ? null : t; }
    // Since program 47 the accounts of an hour's large liquidations are kept as well: the last two days are read once more for them.
    if (api.want && n - readAt >= PACE) for (let k = 0; k < 48; k++) { const t = top - k * HOUR; if (have.has(t) && !again.has(t) && n >= (later.get(t) || 0) && api.want(t)) return t; } return null;
  }
  async function tick() {
    const n = now(); if (busy || n < pause) return; const k = key(); on = !!k; if (!k) return; const t = next(n); if (t === null) return; busy = true;
    const old = again.get(t), age = n - t - HOUR, wait = ms => { if (old) again.delete(t); else later.set(t, n + ms); };
    try {
      const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); const h = await head(k, t);
      // Without the right to list, a file that is not there is refused (403) just like a wrong key.
      if (!old && age < 4 * HOUR) waits = { hour: new Date(t).toISOString().slice(0, 13), status: h.status, uploaded: h.modified ? new Date(h.modified).toISOString() : null };
      if (h.status !== 200) { wait(age < 4 * HOUR ? 5 * MIN : 6 * HOUR); if (age >= 4 * HOUR && ++refused >= 3) { refused = 0; pause = n + 30 * MIN; say('HTTP ' + h.status); } else if (h.status !== 403 && h.status !== 404) say('HTTP ' + h.status); }
      else if (old ? h.etag === old.etag : h.modified < t + HOUR + 30 * MIN && age < 3 * HOUR) { wait(5 * MIN); refused = 0; if (old) say(''); }
      else {
        const q = await read(t); readAt = now(); refused = 0; have.add(t); later.delete(t); again.delete(t); if (!old && age < 6 * HOUR) again.set(t, { etag: q.etag, at: readAt + 70 * MIN });
        const { users, etag, big, ...rest } = q; last = { hour: new Date(t).toISOString().slice(0, 13), ...rest }; await api.hour(t, path.join(dir, name(t)), big); added += api.seen(users, t + HOUR); say('');
      }
    } catch (e) { wait(10 * MIN); if (/not installed|disk/.test(e.message)) pause = n + 10 * MIN; say(e.message); }
    busy = false;
  }
  return {
    tick, files: () => [...have].sort((a, b) => a - b).map(t => [t, path.join(dir, name(t))]),
    prepare() { try { fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) if (/^\d{4}-\d\d-\d\d-\d\d\.jsonl\.gz$/.test(f)) have.add(timeOf(f)); else if (f.endsWith('.tmp')) fs.unlinkSync(path.join(dir, f)); } catch (e) { say(e.message); } },
    start() { setInterval(tick, 15000); }, stop() { child?.kill('SIGKILL'); },
    status: () => { const top = have.size ? Math.max(...have) : null; return { key: on, upto: top === null ? null : new Date(top + HOUR).toISOString(), hours: have.size, last, added, waits: waits && !have.has(Date.parse(waits.hour + ':00:00Z')) ? waits : null, issue }; },
  };
};
// big: the file's liquidations of 25,000 dollars or more, [time, last fill, coin, side, dollars, quantity, account, fill numbers];
// mine: what was recognised at once, { u, symbol, t, got, amount, fills }. Each fill of the file can vouch for one of mine only.
module.exports.match = function match(big, mine, t, knows) {
  const fills = new Map(), usd = l => Math.round(l.reduce((a, q) => a + q[4], 0)), used = new Set(), late = []; let wrong = 0, wrongUSD = 0, twice = 0;
  for (const q of big) for (const id of q[7]) fills.set(q[6] + q[2] + id, q);
  const got = new Set(); for (const x of mine) {
    const own = String(x.u).split('@')[0] + x.symbol; let hit = 0; for (const id of x.fills) { const k = own + id; if (!fills.has(k)) continue; if (used.has(k)) twice++; else hit++; used.add(k); got.add(fills.get(k)); }
    if (hit) late.push(x.got - x.t); else if (x.t >= t && x.t < t + HOUR && x.amount >= 2.6e4) { wrong++; wrongUSD += x.amount; }
  }
  const part = big.filter(q => got.has(q)), miss = big.filter(q => !got.has(q)), all = part.flatMap(q => q[7].map(id => q[6] + q[2] + id)), known = miss.filter(q => knows(q[6], q[2])).length; late.sort((a, b) => a - b);
  return { file: [big.length, usd(big)], found: [part.length, usd(part)], fills: [all.filter(k => used.has(k)).length, all.length], missed: { known, unknown: miss.length - known }, wrong: [wrong, Math.round(wrongUSD)], twice, seconds: late.length ? [Math.round(late[late.length >> 1] / 1000), Math.round(late.at(-1) / 1000)] : null };
};
