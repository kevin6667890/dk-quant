'use strict';
// Large positions on Hyperliquid, noticed while they are opened. Every trade there names its buyer and its seller, so nobody has to be asked in
// turn: what each account bought and sold is added up, and only who moved a lot within an hour is asked once for the position.
// Opened means: from under half the limit to over it within an hour. Then followed until it is closed: doubled, halved, closed, turned,
// liquidated. Accounts in 15 coins or more are market makers and hedgers: written down, not followed. Nothing is sent to a phone yet.
// Files: big/events.jsonl, for good · big/state.json, what is being followed and the last hour's sums.
const fs = require('fs'), path = require('path');
const SCALE = +process.env.DK_BIG_SCALE || 1; // smaller for a trial
const MIN = 60000, HOUR = 60 * MIN, STEP = 5 * MIN, LIMIT = { BTC: 2e7 * SCALE, ETH: 2e7 * SCALE }, OTHER = 1e7 * SCALE, MANY = 15, MOST = 120, AFTER = [1, 4, 24], GONE = .1;

// api: { dir, log, connect, info(question) -> answer, now?, wait? }
module.exports = function createBig(api) {
  const J = JSON.stringify, now = api.now || Date.now, pause = api.wait || (ms => new Promise(r => setTimeout(r, ms))), limit = c => LIMIT[c] || OTHER;
  const sums = new Map(), held = new Map(), asked = new Map(), px = new Map(), ids = new Set(), due = new Map(), stat = { trades: 0, asked: 0, failed: 0, opened: 0, hedgers: 0, issue: '' };
  let coins = [], opens = [], recent = [], running = false, stopped = false, timers = [], rest = 0;
  const STATE = path.join(api.dir, 'state.json'), EVENTS = path.join(api.dir, 'events.jsonl'), signed = p => +p.szi, r0 = Math.round;

  // ---- What everybody bought and sold in the last hour, in coins, by five minutes ----
  const net = (a, t) => { let n = 0; for (const [s, v] of a) if (s > t - HOUR) n += v; return n; };
  function add(u, c, sz, t) {
    const k = u + '|' + c, s = Math.floor(t / STEP) * STEP; let a = sums.get(k); if (!a) sums.set(k, a = []); const l = a.at(-1); if (l && l[0] === s) l[1] += sz; else { a.push([s, sz]); while (a[0][0] <= t - HOUR) a.shift(); }
    if (held.has(k)) { if (!due.has(k)) due.set(k, now() + 5000); return; } // one of those followed has traded
    const usd = Math.abs(net(a, t)) * px.get(c); if (usd < limit(c) / 2) return;
    const was = asked.get(k); if (was && usd < was.usd * 1.25 && now() - was.at < 10 * MIN) return; if (!due.has(k)) due.set(k, now() + 3000);
  }
  function trade(t) {
    if (!t || ids.has(t.tid) || !(t.px > 0) || !(t.sz > 0) || t.time < now() - HOUR || !Array.isArray(t.users)) return; ids.add(t.tid); if (ids.size > 40000) { let n = 20000; for (const i of ids) { ids.delete(i); if (!--n) break; } }
    stat.trades++; px.set(t.coin, +t.px); const [buyer, seller] = t.users; if (buyer === seller) return; add(buyer.toLowerCase(), t.coin, +t.sz, t.time); add(seller.toLowerCase(), t.coin, -t.sz, t.time);
  }
  function tidy() {
    const t = now(); for (const [k, a] of sums) { while (a.length && a[0][0] <= t - HOUR) a.shift(); if (!a.length) sums.delete(k); }
    if (sums.size > 60000) for (const [k] of [...sums].map(([k, a]) => [k, Math.abs(net(a, t)) * (px.get(k.split('|')[1]) || 0)]).sort((x, y) => x[1] - y[1]).slice(0, sums.size - 40000)) sums.delete(k);
    for (const [k, x] of asked) if (x.at < t - HOUR) asked.delete(k);
  }

  // ---- The accounts, asked one after another ----
  async function info(q) { const w = rest - now(); if (w > 0) await pause(w); try { stat.asked++; const a = await api.info(q); stat.issue = ''; return a; } catch (e) { stat.failed++; stat.issue = e.message; if (/429/.test(e.message)) rest = now() + 30000; throw e; } }
  function say(e) { e.t = now(); recent.push(e); if (recent.length > 60) recent.shift(); try { fs.appendFileSync(EVENTS, J(e) + '\n'); } catch (x) { stat.issue = x.message; } api.log('large position', e.k, e.u, e.c, e.side, r0((e.usd || 0) / 1e4) + '万'); }
  async function past(u) { try { const p = Object.fromEntries(await info({ type: 'portfolio', user: u })); const v = +(p.perpAllTime || p.allTime)?.pnlHistory?.at(-1)?.[1]; return Number.isFinite(v) ? r0(v) : null; } catch { return null; } }
  // What was earned from the opening on, fees off, funding not in it; and whether the exchange closed it.
  async function result(h) {
    let pnl = 0, liq = false, from = h.at, all = false; const seen = new Set();
    for (let i = 0; i < 5; i++) { const l = await info({ type: 'userFillsByTime', user: h.u, startTime: from }); let last = from; for (const x of l) { if (x.time > last) last = x.time; if (seen.has(x.tid)) continue; seen.add(x.tid); if (x.coin !== h.c) continue; pnl += x.closedPnl - x.fee; if (x.liquidation && String(x.liquidation.liquidatedUser).toLowerCase() === h.u) liq = true; } if (l.length < 2000 || last === from) { all = l.length < 2000; break; } from = last; }
    return { pnl: all ? r0(pnl) : null, liq };
  }
  async function look(k) {
    const [u, c] = k.split('|'), a = sums.get(k) || [], s = await info({ type: 'clearinghouseState', user: u }), p = s.assetPositions.find(x => x.position.coin === c)?.position, sz = p ? signed(p) : 0, price = p ? p.positionValue / Math.abs(sz) : px.get(c) || 0, usd = Math.abs(sz) * price, h = held.get(k);
    if (h) {
      h.seen = now(); const turned = sz && Math.sign(sz) !== h.dir;
      if (turned || Math.abs(sz) < h.max * GONE) {
        let r = { pnl: null, liq: false }; try { r = await result(h); } catch { }
        say({ k: turned ? 'turned' : r.liq ? 'liquidated' : 'closed', u, c, side: h.dir > 0 ? 'long' : 'short', usd: r0(h.max * h.px), hours: +((now() - h.at) / HOUR).toFixed(1), pnl: r.pnl }); held.delete(k); if (!turned) return;
      } else {
        h.px = price; h.max = Math.max(h.max, Math.abs(sz)); const k2 = Math.abs(sz) >= 2 * h.ref ? 'doubled' : Math.abs(sz) <= h.ref / 2 ? 'halved' : ''; if (k2) { h.ref = Math.abs(sz); say({ k: k2, u, c, side: h.dir > 0 ? 'long' : 'short', usd: r0(usd), entry: +p.entryPx, open: r0(+p.unrealizedPnl) }); } return;
      }
    }
    const moved = net(a, now()), before = sz - moved; asked.set(k, { usd: Math.abs(moved) * price, at: now() });
    if (usd < limit(c) || (before && Math.sign(before) === Math.sign(sz) && Math.abs(before) * price >= limit(c) / 2) || Math.sign(moved) !== Math.sign(sz)) return;
    const many = s.assetPositions.length, side = sz > 0 ? 'long' : 'short', e = { k: many >= MANY ? 'hedger' : 'open', u, c, side, usd: r0(usd), lev: p.leverage.value, entry: +p.entryPx, px: +price.toPrecision(8), liq: +p.liquidationPx || null, worth: r0(+s.marginSummary.accountValue), coins: many };
    if (many >= MANY) { stat.hedgers++; asked.set(k, { usd: Infinity, at: now() + 11 * HOUR }); say(e); return; }
    e.past = await past(u); stat.opened++; if (held.size >= MOST) held.delete([...held].sort((x, y) => x[1].seen - y[1].seen)[0][0]);
    held.set(k, { u, c, dir: Math.sign(sz), at: a[0]?.[0] || now(), ref: Math.abs(sz), max: Math.abs(sz), px: price, seen: now() }); say(e); opens.push({ t: e.t, u, c, side, usd: e.usd, px: e.px, past: e.past, after: {} }); if (opens.length > 500) opens.shift();
  }
  // How the price stood one, four and twenty-four hours after an opening: does it pay to go along?
  async function later() {
    for (const o of opens) for (const h of AFTER) {
      const t = o.t + h * HOUR; if (o.after[h] !== undefined || now() < t + 2 * MIN) continue; if (now() - t > 72 * HOUR) { o.after[h] = null; continue; }
      const m = Math.floor(t / MIN) * MIN, l = await info({ type: 'candleSnapshot', req: { coin: o.c, interval: '1m', startTime: m, endTime: m + MIN - 1 } }); o.after[h] = +l?.[0]?.o || null; try { fs.appendFileSync(EVENTS, J({ k: 'after', t: now(), open: o.t, u: o.u, c: o.c, h, px: o.after[h] }) + '\n'); } catch { }
    }
  }
  async function turn() {
    if (running || stopped) return; running = true;
    try {
      const t = now(); for (const [k, h] of held) if (!due.has(k) && t - h.seen > 5 * MIN) due.set(k, t);
      for (const [k, at] of [...due]) { if (at > now()) continue; due.delete(k); try { await look(k); } catch (e) { due.set(k, now() + 20000); } await pause(400); if (stopped) break; }
      await later();
    } catch { } running = false;
  }

  // ---- The coins worth listening to, and the line ----
  async function choose() {
    const [m, c] = await info({ type: 'metaAndAssetCtxs' }), l = m.universe.map((u, i) => [u.name, c[i].openInterest * c[i].markPx, +c[i].markPx]).filter(x => x[1] >= 1e7); for (const [n, , p] of l) if (!px.has(n)) px.set(n, p);
    const add = l.map(x => x[0]).filter(x => !coins.includes(x)); if (!add.length) return; coins = [...coins, ...add];
    api.connect('big:hl', 'Hyperliquid 大仓位', { url: 'wss://api.hyperliquid.xyz/ws', pace: 40, stale: 60000, ping: () => '{"method":"ping"}', alive: q => q.channel === 'trades', subs: () => coins.map(coin => J({ method: 'subscribe', subscription: { type: 'trades', coin } })), handle: q => { if (q.channel === 'trades') for (const t of q.data || []) trade(t); } });
  }
  function save() {
    const t = now(), l = []; for (const [k, a] of sums) { const c = k.split('|')[1]; if (Math.abs(net(a, t)) * (px.get(c) || 0) >= limit(c) / 20) l.push([k, a]); }
    try { fs.writeFileSync(STATE + '.tmp', J({ t, held: [...held], sums: l, opens, recent, opened: stat.opened, hedgers: stat.hedgers })); fs.renameSync(STATE + '.tmp', STATE); } catch (e) { stat.issue = e.message; }
  }
  function load() { try { const d = JSON.parse(fs.readFileSync(STATE, 'utf8')); for (const [k, h] of d.held) { h.seen = 0; held.set(k, h); } for (const [k, a] of d.sums) sums.set(k, a); opens = d.opens || []; recent = d.recent || []; stat.opened = d.opened || 0; stat.hedgers = d.hedgers || 0; } catch { } }
  return {
    trade, turn, save, choose, tidy,
    start() {
      try { fs.mkdirSync(api.dir, { recursive: true }); } catch { } load(); const go = () => choose().catch(e => { api.log('large positions:', e.message); if (!coins.length && !stopped) timers.push(setTimeout(go, 60000)); });
      timers.push(setTimeout(go, 15000), setInterval(go, 6 * HOUR), setInterval(turn, 2000), setInterval(tidy, MIN), setInterval(save, MIN)); for (const t of timers) t.unref?.();
    },
    stop() { stopped = true; timers.forEach(clearTimeout); save(); },
    status: () => ({ ...stat, coins: coins.length, sums: sums.size, following: [...held.values()].map(h => [h.u, h.c, h.dir > 0 ? 'long' : 'short', r0(h.max * h.px)]), recent: recent.slice(-25), opens: opens.slice(-25).map(o => [o.t, o.c, o.side, o.px, o.after]) }),
  };
};
