'use strict';
// The liquidation leaderboard: totals per coin and per venue and the largest single ones, by Toronto day, for the last 7 days.
// At a start the days are counted again from the files hist.cjs keeps; after that every new liquidation is added.
// Hyperliquid comes by the hour and late (hl.cjs), so its hours are counted apart and an hour read again replaces itself. Hours
// before the first record of the other venues are left out, or it would stand alone there.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const DAYS = 7, TOP = 8, COINS = 12, HUGE = 5e5, MOST = 300; // from HUGE dollars on every single one is kept, for the page's filter
// 1000PEPE, SHIB1000 and the like are the same coin as PEPE, SHIB.
const coin = b => b === 'ANTHROPIC' ? 'ANT' : b.replace(/^(10{3,6}|1M)(?=[A-Z])/, '').replace(/(?<=[A-Z])1000$/, '');

// api: { dir, log, dayOf(t) -> { start, end } }
module.exports = function createBoard(api) {
  const days = new Map(), late = new Map(), cache = new Map(); let ready = false, first = null;
  const blank = () => ({ all: [0, 0, 0, 0], v: new Map(), c: new Map(), top: [], huge: [] });
  const put = (a, long, usd) => { a[long ? 0 : 1] += usd; a[2]++; if (usd > a[3]) a[3] = usd; };
  const row = (m, k) => m.get(k) || (m.set(k, [0, 0, 0, 0]), m.get(k));
  function bounds() { // newest first
    const l = [api.dayOf(Date.now())]; while (l.length < DAYS) l.push(api.dayOf(l.at(-1).start - 3600000)); return l;
  }
  let list = [];
  const refresh = () => { const now = Date.now(); if (!list.length || now >= list[0].end) { list = bounds(); for (const m of [days, late]) for (const k of m.keys()) if (k < list.at(-1).start) m.delete(k); } return list; };
  function count(t, venue, base, side, usd, orderOnly) {
    if (venue === 'Bitfinex' || orderOnly || !base) return; const b = refresh().find(x => t >= x.start && t < x.end); if (!b) return;
    let d = days.get(b.start); if (!d) days.set(b.start, d = blank()); into(d, t, venue, base, side, usd); quarter(t, base, side, usd);
  }
  // Per coin and quarter of an hour, for the last 50 hours (story.cjs). Without Hyperliquid, which comes late.
  const spells = new Map(), QUARTER = 900000;
  function quarter(t, base, side, usd) {
    const k = Math.floor(t / QUARTER); if (!(usd > 0) || t < Date.now() - 50 * 3600000) return; let m = spells.get(k); if (!m) { spells.set(k, m = new Map()); for (const x of spells.keys()) if (x < Date.now() / QUARTER - 200) spells.delete(x); }
    const c = coin(base), a = m.get(c) || [0, 0]; a[side === 'SELL' ? 0 : 1] += usd; m.set(c, a);
  }
  function spell(base, from, to) { const c = coin(base), o = [0, 0]; for (const [k, m] of spells) if (k * QUARTER >= from && k * QUARTER < to) { const a = m.get(c); if (a) { o[0] += a[0]; o[1] += a[1]; } } return o; } // [longs, shorts] in dollars
  function into(d, t, venue, base, side, usd) {
    const v = usd > 0 ? usd : 0, long = side === 'SELL', c = coin(base); put(d.all, long, v); put(row(d.v, venue), long, v); put(row(d.c, c), long, v);
    if (v >= HUGE) { d.huge.push([t, venue, base, Math.round(v), long ? 1 : 0]); if (d.huge.length > 4 * MOST) d.huge = d.huge.sort((a, b) => b[0] - a[0]).slice(0, MOST); }
    if (v > 0 && (d.top.length < TOP || v > d.top.at(-1)[3])) { d.top.push([t, venue, c, v, long ? 1 : 0]); d.top.sort((a, b) => b[3] - a[3]); d.top.length = Math.min(TOP, d.top.length); }
  }
  async function hour(t, file) {
    if (t < refresh().at(-1).start) return; const d = blank();
    try { for await (const s of readline.createInterface({ input: fs.createReadStream(file).on('error', () => { }).pipe(zlib.createGunzip()) })) { let x; try { x = JSON.parse(s); } catch { continue; } into(d, x[0], x[1], x[3], x[4], x[7]); } } catch (e) { api.log('leaderboard', path.basename(file), e.message); return; }
    late.set(t, d); cache.clear();
  }
  // Those of Hyperliquid that were recognised at once (whales.cjs): they stand in for an hour until its file is there.
  const parts = [], HOUR = 3600000;
  function part(x) { parts.push(x); while (parts.length && parts[0].t < Date.now() - 12 * HOUR) parts.shift(); cache.clear(); }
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
    for (const [t, f] of api.late?.() || []) await hour(t, f);
    ready = true; cache.clear();
  }
  const sum = (to, from) => { for (const [k, a] of from) { const b = row(to, k); b[0] += a[0]; b[1] += a[1]; b[2] += a[2]; b[3] = Math.max(b[3], a[3]); } };
  const best = m => [...m].map(([k, a]) => [k, ...a.map(Math.round)]).sort((a, b) => b[1] + b[2] - a[1] - a[2] || b[3] - a[3]);
  function answer(d) { // 0 today, 1 yesterday, 7 the last seven days
    const hit = cache.get(d); if (hit && Date.now() - hit.at < 2000) return hit.text;
    const l = refresh(), use = d === 7 ? l : [l[d]], o = blank();
    const hours = first === null ? [] : [...late].filter(([t]) => t >= first && t >= use.at(-1).start && t < use[0].end).map(q => q[1]);
    const soon = blank(); for (const x of parts) if (x.t >= use.at(-1).start && x.t < use[0].end && !late.has(Math.floor(x.t / HOUR) * HOUR)) into(soon, x.t, x.venue, x.base, x.side, x.amount);
    for (const x of [...use.map(b => days.get(b.start)), ...hours, soon]) { if (!x) continue; sum(new Map([['', o.all]]), [['', x.all]]); sum(o.v, x.v); sum(o.c, x.c); o.top.push(...x.top); }
    const c = best(o.c), text = JSON.stringify({ k: 'board', d, ready, hl: late.size ? Math.max(...late.keys()) + 3600000 : undefined, hlPart: soon.all[2] || undefined, from: use.at(-1).start, to: Math.min(Date.now(), use[0].end), first, all: o.all.map(Math.round), v: best(o.v), c: c.slice(0, COINS), coins: c.length, top: o.top.sort((a, b) => b[3] - a[3]).slice(0, TOP).map(x => [x[0], x[1], x[2], Math.round(x[3]), x[4]]) });
    cache.set(d, { at: Date.now(), text }); return text;
  }
  // Today's large ones, newest first. Hyperliquid's come with their hour's file.
  function huge() {
    const b = refresh()[0], l = [...(days.get(b.start)?.huge || [])]; for (const [t, d] of late) if (t >= b.start && t < b.end) l.push(...d.huge);
    return JSON.stringify({ k: 'huge', ready, day: b.start, l: l.sort((x, y) => y[0] - x[0]).slice(0, MOST) });
  }
  return {
    load, hour, part, spell, first: () => first, add: x => count(x.t, x.venue, x.base, x.side, x.amount, x.orderOnly),
    message(ws, q) { if (q.op === 'huge') { if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(huge()); return true; } if (q.op !== 'board') return false; if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(answer([0, 1, 7].includes(q.d) ? q.d : 0)); return true; },
    status: () => ({ ready, days: days.size, first: first && new Date(first).toISOString(), today: Math.round((days.get(refresh()[0].start)?.all || [0, 0]).slice(0, 2).reduce((a, b) => a + b, 0)) }),
  };
};
