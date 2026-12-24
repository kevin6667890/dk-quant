'use strict';
// The liquidation leaderboard: totals per coin and per venue and the largest single ones, by Toronto day, for the last 7 days.
// At a start the days are counted again from the files hist.cjs keeps; after that every new liquidation is added.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const DAYS = 7, TOP = 8, COINS = 12;
// 1000PEPE, SHIB1000 and the like are the same coin as PEPE, SHIB.
const coin = b => b === 'ANTHROPIC' ? 'ANT' : b.replace(/^(10{3,6}|1M)(?=[A-Z])/, '').replace(/(?<=[A-Z])1000$/, '');

// api: { dir, log, dayOf(t) -> { start, end } }
module.exports = function createBoard(api) {
  const days = new Map(), cache = new Map(); let ready = false, first = null;
  const blank = () => ({ all: [0, 0, 0, 0], v: new Map(), c: new Map(), top: [] });
  const put = (a, long, usd) => { a[long ? 0 : 1] += usd; a[2]++; if (usd > a[3]) a[3] = usd; };
  const row = (m, k) => m.get(k) || (m.set(k, [0, 0, 0, 0]), m.get(k));
  function bounds() { // newest first
    const l = [api.dayOf(Date.now())]; while (l.length < DAYS) l.push(api.dayOf(l.at(-1).start - 3600000)); return l;
  }
  let list = [];
  const refresh = () => { const now = Date.now(); if (!list.length || now >= list[0].end) { list = bounds(); for (const k of days.keys()) if (k < list.at(-1).start) days.delete(k); } return list; };
  function count(t, venue, base, side, usd, orderOnly) {
    if (orderOnly || !base) return; const b = refresh().find(x => t >= x.start && t < x.end); if (!b) return;
    let d = days.get(b.start); if (!d) days.set(b.start, d = blank());
    const v = usd > 0 ? usd : 0, long = side === 'SELL', c = coin(base); put(d.all, long, v); put(row(d.v, venue), long, v); put(row(d.c, c), long, v);
    if (v > 0 && (d.top.length < TOP || v > d.top.at(-1)[3])) { d.top.push([t, venue, c, v, long ? 1 : 0]); d.top.sort((a, b) => b[3] - a[3]); d.top.length = Math.min(TOP, d.top.length); }
  }
  // The files are opened, and today's length noted, before anything new is written; so nothing is counted twice.
  async function load() {
    const from = new Date(refresh().at(-1).start).toISOString().slice(0, 10), open = [];
    try {
      const l = fs.readdirSync(api.dir).filter(f => /^\d{4}-\d\d-\d\d\.jsonl(\.gz)?$/.test(f)).sort();
      for (const f of l) if (f.slice(0, 10) >= from && !(f.endsWith('.gz') && l.includes(f.slice(0, -3)))) { const fd = fs.openSync(path.join(api.dir, f), 'r'); open.push([f, fd, fs.fstatSync(fd).size]); }
    } catch (e) { if (e.code !== 'ENOENT') api.log('leaderboard:', e.message); }
    for (const [f, fd, size] of open) {
      try {
        if (!size) { fs.closeSync(fd); continue; }
        const raw = fs.createReadStream(null, { fd, start: 0, end: size - 1 }), src = f.endsWith('.gz') ? raw.pipe(zlib.createGunzip()) : raw;
        raw.on('error', e => src.destroy(e));
        for await (const s of readline.createInterface({ input: src })) {
          let x; try { x = JSON.parse(s); } catch { continue; }
          if (!Array.isArray(x)) { if (x?.start && (first === null || x.t < first)) first = x.t; continue; }
          count(x[0], x[1], x[3], x[4], x[7], x[8] & 1);
        }
      } catch (e) { api.log('leaderboard', f, e.message); }
    }
    ready = true; cache.clear();
  }
  const sum = (to, from) => { for (const [k, a] of from) { const b = row(to, k); b[0] += a[0]; b[1] += a[1]; b[2] += a[2]; b[3] = Math.max(b[3], a[3]); } };
  const best = m => [...m].map(([k, a]) => [k, ...a.map(Math.round)]).sort((a, b) => b[1] + b[2] - a[1] - a[2] || b[3] - a[3]);
  function answer(d) { // 0 today, 1 yesterday, 7 the last seven days
    const hit = cache.get(d); if (hit && Date.now() - hit.at < 2000) return hit.text;
    const l = refresh(), use = d === 7 ? l : [l[d]], o = blank();
    for (const b of use) { const x = days.get(b.start); if (!x) continue; sum(new Map([['', o.all]]), [['', x.all]]); sum(o.v, x.v); sum(o.c, x.c); o.top.push(...x.top); }
    const c = best(o.c), text = JSON.stringify({ k: 'board', d, ready, from: use.at(-1).start, to: Math.min(Date.now(), use[0].end), first, all: o.all.map(Math.round), v: best(o.v), c: c.slice(0, COINS), coins: c.length, top: o.top.sort((a, b) => b[3] - a[3]).slice(0, TOP).map(x => [x[0], x[1], x[2], Math.round(x[3]), x[4]]) });
    cache.set(d, { at: Date.now(), text }); return text;
  }
  return {
    load, add: x => count(x.t, x.venue, x.base, x.side, x.amount, x.orderOnly),
    message(ws, q) { if (q.op !== 'board') return false; if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(answer([0, 1, 7].includes(q.d) ? q.d : 0)); return true; },
    status: () => ({ ready, days: days.size, first: first && new Date(first).toISOString(), today: Math.round((days.get(refresh()[0].start)?.all || [0, 0]).slice(0, 2).reduce((a, b) => a + b, 0)) }),
  };
};
