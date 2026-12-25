'use strict';
// Paper copying played over the last 30 days: 10,000 dollars behind each of the accounts that the rule of ../pick picked 30 days ago, and
// the same behind accounts it did not pick. What the rule knew and what is played do not overlap.
//   node replay.cjs SAMPLE [picked, 60] [others, 60]     SAMPLE: the folder of ../pick/crawl.py with picked.json (choose.py)  -> result.json
// Prices: the leader's own, made worse by what the delay costs. That is measured where Binance's single trades are at hand (BTC, ETH; see
// drift.py) and three times as much is taken for other coins. Everything asked is kept in SAMPLE/cache.
const fs = require('fs'), path = require('path'), Paper = require('./engine.cjs'), DAY = 864e5, HOUR = 36e5, dir = process.argv[2], N = [+(process.argv[3] || 60), +(process.argv[4] || 60)], cache = path.join(dir, 'cache'); fs.mkdirSync(cache, { recursive: true });
const DRIFT = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'drift.json'), 'utf8')).slip; } catch { return { BTC: .0003, ETH: .0004 }; } })(), major = c => c === 'BTC' ? DRIFT.BTC : c === 'ETH' ? DRIFT.ETH : 3 * Math.max(DRIFT.BTC, DRIFT.ETH);
let spent = 0, since = Date.now(); async function ask(body, cost = 20) { // 700 points a minute, of the 1,200 allowed
  spent += cost; const ahead = since + spent / 700 * 6e4 - Date.now(); if (ahead > 0) await new Promise(r => setTimeout(r, ahead)); else if (ahead < -6e4) { since = Date.now(); spent = 0; }
  for (let k = 0; k < 6; k++) { try { const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.json(); } catch { /* again */ } await new Promise(r => setTimeout(r, 5000 * (k + 1))); } return null;
}
async function kept(name, f) { const p = path.join(cache, name + '.json'); if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); const d = await f(); if (d !== null) fs.writeFileSync(p, JSON.stringify(d)); return d; }
// All fills between two times; null: more than the exchange still gives (10,000), so nobody could follow by hand anyway.
const fills = (u, a, b) => kept('f-' + u, async () => { let l = [], at = a; for (let k = 0; k < 6; k++) { const p = await ask({ type: 'userFillsByTime', user: u, startTime: at, endTime: b, aggregateByTime: true }, 60); if (!p) return null; const old = new Set(l.map(f => f.tid + f.coin + f.time + f.startPosition)); l = l.concat(p.filter(f => !old.has(f.tid + f.coin + f.time + f.startPosition))); if (p.length < 2000) return l.sort((x, y) => x.time - y.time); at = p.at(-1).time; } return []; });
const hours = (c, a, b) => kept('h-' + c.replace(/[^\w]/g, '_'), async () => { const k = await ask({ type: 'candleSnapshot', req: { coin: c, interval: '1h', startTime: a, endTime: b } }, 32); let f = [], at = a; for (let i = 0; i < 3; i++) { const p = await ask({ type: 'fundingHistory', coin: c, startTime: at, endTime: b }, 45); if (!p) break; f = f.concat(p.map(x => [x.time, +x.fundingRate])); if (p.length < 500) break; at = p.at(-1).time + 1; } return { k: (k || []).map(x => [x.t, +x.c]), f }; });
const at = (l, t) => { let a = 0, b = l.length - 1; if (!l.length || t < l[0][0]) return l[0]?.[1] ?? 0; while (a < b) { const m = (a + b + 1) >> 1; if (l[m][0] <= t) a = m; else b = m - 1; } return l[a][1]; };
const median = l => { l = l.slice().sort((x, y) => x - y); return l.length ? l[l.length >> 1] : null; }, pct = v => +(100 * v).toFixed(2);

// One leader: his fills, our 10,000 dollars. times: how much the delay costs, against the measured.
async function play(u, curve, from, to, times) {
  const l = await fills(u, from, to); if (!l) return { u, none: 'not read' }; const mine = l.filter(f => f.coin[0] !== '@' && !f.coin.includes('/')); if (l.length === 0) return { u, none: 'more than 10,000 trades, or none' }; if (!mine.length) return { u, none: 'no perpetuals' };
  const coins = [...new Set(mine.map(f => f.coin))]; if (coins.length > 60) return { u, none: 'more than 60 coins' }; const H = {}; for (const c of coins) H[c] = await hours(c, from - DAY, to);
  const p = Paper({}), first = new Set(); for (const f of mine) if (!first.has(f.coin)) { first.add(f.coin); if (+f.startPosition) p.held([f.coin]); } let i = 0, high = 10000, fall = 0, gone = false; const days = [];
  for (let t = Math.ceil(from / HOUR) * HOUR; t <= to && !gone; t += HOUR) {
    for (; i < mine.length && mine[i].time < t; i++) { const f = mine[i], was = +f.startPosition, d = (f.side === 'B' ? 1 : -1) * f.sz, px = +f.px; p.follow(f.coin, was, Math.abs(was + d) < 1e-9 * Math.max(1, Math.abs(was)) ? 0 : was + d, px, at(curve, f.time), px * (1 + Math.sign(d) * major(f.coin) * times)); }
    for (const c of p.coins()) { const h = H[c], k = h.k.findLast ? h.k.findLast(x => x[0] < t) : null; if (k) p.price(c, k[1]); const r = h.f.find(x => Math.abs(x[0] - t) < 6e5); if (r) p.fund(c, r[1]); }
    const w = p.worth(); high = Math.max(high, w); fall = Math.max(fall, 1 - w / high); if (p.broke()) gone = true; if (t % DAY === 0) days.push(Math.round(w));
  }
  const s = p.status(); return { u, gain: s.worth / 10000 - 1, fall, trades: s.trades, fees: s.fees, slipped: s.slipped, funding: s.funding, gone, days, open: p.positions().length };
}
const sum = l => { const r = l.filter(x => !x.none), g = r.map(x => x.gain); return { asked: l.length, played: r.length, 'not playable': l.filter(x => x.none).reduce((o, x) => (o[x.none] = (o[x.none] || 0) + 1, o), {}), 'gained %': g.length ? Math.round(100 * g.filter(x => x > 0).length / g.length) : null, 'median %': g.length ? pct(median(g)) : null, 'all together %': g.length ? pct(g.reduce((a, b) => a + b, 0) / g.length) : null, 'best %': g.length ? pct(Math.max(...g)) : null, 'worst %': g.length ? pct(Math.min(...g)) : null, 'without the best three, together %': g.length > 6 ? pct(g.slice().sort((a, b) => b - a).slice(3).reduce((a, b) => a + b, 0) / (g.length - 3)) : null, 'fees and delay, share of the 10,000, median %': r.length ? pct(median(r.map(x => (x.fees + x.slipped) / 10000))) : null, 'deepest fall, median %': r.length ? pct(median(r.map(x => x.fall))) : null, 'trades, median': median(r.map(x => x.trades)) }; };

async function main() {
  const q = JSON.parse(fs.readFileSync(path.join(dir, 'picked.json'), 'utf8')), curve = new Map(); for (const l of fs.readFileSync(path.join(dir, 'curves.jsonl'), 'utf8').split('\n')) if (l) { const x = JSON.parse(l); if (x.month) curve.set(x.u, x.month.v); }
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, others = q.others.map(u => [rnd(), u]).sort((a, b) => a[0] - b[0]).map(x => x[1]), groups = { picked: q.u.slice(0, N[0]), others: others.slice(0, N[1]) }, to = Math.floor((q.at + 30 * DAY) / HOUR) * HOUR, out = { rule: q.rule, from: new Date(q.at).toISOString().slice(0, 16), to: new Date(to).toISOString().slice(0, 16), drift: DRIFT };
  for (const [name, l] of Object.entries(groups)) { out[name] = {}; for (const [label, times] of [['delay as measured', 1], ['no delay', 0], ['delay three times as costly', 3]]) { const r = []; for (const u of l) { r.push(await play(u, curve.get(u) || [], q.at, to, times)); if (r.length % 20 === 0) console.log(name, label, r.length, new Date().toISOString().slice(11, 16)); } out[name][label] = sum(r); if (times === 1) out[name].each = r.map(x => x.none ? [x.u.slice(0, 10), x.none] : [x.u.slice(0, 10), pct(x.gain), pct(x.fall), x.trades]); } }
  fs.writeFileSync(path.join(__dirname, 'result.json'), JSON.stringify(out, null, 1)); for (const g of ['picked', 'others']) for (const k of ['delay as measured', 'no delay', 'delay three times as costly']) console.log(g, '|', k, JSON.stringify(out[g][k]));
}
if (require.main === module) main(); else module.exports = { play, sum, at };
