// V129: the trade tape in a flood. The page's own functions, a clock of our own, no browser. node tools/v129.cjs [other index.html]
const fs = require('fs'), path = require('path'), src = fs.readFileSync(process.argv[2] || path.join(__dirname, '../index.html'), 'utf8'); let ok = 0, wrong = 0;
const is = (n, g, more = '') => { g ? ok++ : wrong++; console.log((g ? 'PASS ' : 'FAIL ') + n + ' ' + more); }, cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw Error('not found: ' + a); return src.slice(i, j); };
const code = cut('function flowMessage(', '// Binance serves 30 days of open interest') + cut('const TAPE_POLL_MS=', '// Size column is the fill');
// rate: fills a second at time s; late(i): how many ms fill i takes to get here. -> what a viewer sees
function run({ secs = 8, rate, late, from = 3, src = () => 0 }) {
  let now = 1.8e12, frame = null, timers = []; const D = class extends Date { static now() { return now; } }, shown = [], painted = []; let high = 0; const c = { sym: 'ETHUSDT', id: 'x', direct: false, tape: [], tapeVersion: 0, host: { querySelector: () => null } };
  const f = new Function('Date', 'liveChart', 'document', 'FLOW_VENUES', 'SV', 'paintTape', 'paintDerivatives', 'flowDirectStop', 'flowSwitch', 'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'binanceFetch', 'performance', code + ';return {flowMessage,startTape}')(D, c, { hidden: false }, ['Binance', 'OKX', 'Bybit', 'Bitget'], {}, (_, a) => { painted.push(now); shown.push(...a.map(x => [x.t, now, x.src])); high = Math.max(high, c.tapeLag); }, () => { }, () => { }, () => { }, g => { frame = g; return 1; }, (g, ms) => { timers.push([now + ms, g]); return 1; }, () => { }, () => { }, { now: () => now });
  f.startTape(c); const t0 = now, way = new Map(); high = 0; let n = 0, i = 0, most = 0, cpu = 0, worst = 0;
  for (let ms = 0; ms < secs * 1000; ms++) {
    now = t0 + ms; n += rate(ms / 1000) / 1000; while (n >= 1) { n--; const k = Math.ceil((ms + late(i, ms / 1000)) / 100), x = [src(i), 1500 + i % 7, 1, now, i++ % 2]; way.has(k) ? way.get(k).push(x) : way.set(k, [x]); }
    if (ms % 100 === 0) { const x = way.get(ms / 100); way.delete(ms / 100); const a = process.hrtime.bigint(); if (x) f.flowMessage({ k: 't', s: 'ETHUSDT', x }); const b = Number(process.hrtime.bigint() - a) / 1e6; cpu += b; worst = Math.max(worst, b); }
    const a = process.hrtime.bigint(); if (ms % 16 === 0 && frame) { const g = frame; frame = null; g(); } for (const t of timers.splice(0)) if (t[0] <= now) t[1](); else timers.push(t); cpu += Number(process.hrtime.bigint() - a) / 1e6; most = Math.max(most, c.tapeQueue.length);
  }
  const p = painted.filter(t => t > t0 + from * 1000); let gap = 0, last = t0 + from * 1000; for (const t of [...p, now]) { gap = Math.max(gap, t - last); last = t; } let back = 0; for (let k = 1; k < shown.length; k++) if (shown[k][0] < shown[k - 1][0]) back++;
  const old = shown.filter(s => s[1] > now - 1000).map(s => s[1] - s[0]).sort((a, b) => a - b); return { paints: p.length, gap, back: Math.round(back / Math.max(1, shown.length) * 1000) / 10, behind: old[old.length >> 1], most, ms: Math.round(cpu / secs), worst: Math.round(worst), wait: Math.round(c.tapeLag), high: Math.round(high), bnb: shown.reduce((m, s) => s[2] === 'Binance' && s[1] > t0 + from * 1000 ? Math.max(m, s[1] - s[0]) : m, 0), forced: c.tapeForced || 0 };
}
const j = r => JSON.stringify(r), usual = i => 100 + i % 100;
{ const r = run({ rate: () => 60, late: usual }); is('a usual day: in order, without a stop', r.gap < 200 && r.back === 0, j(r)); }
{ const r = run({ rate: () => 300, late: i => i % 40 ? usual(i) : 450 }); is('a busy one with a slow venue: still in order', r.gap < 200 && r.back === 0, j(r)); }
for (const l of [100, 600, 900]) { const r = run({ rate: () => 12500, late: () => l }); is(`12,500 a second, all ${l} ms late`, r.paints > 250 && r.gap < 200, j(r)); }
{ const r = run({ rate: () => 12500, late: (i, s) => i % 18750 ? usual(i) : 600 }); is('20:11: 12,500 a second and one slow fill every 1.5 s', r.paints > 250 && r.gap < 200 && r.behind < 400, j(r)); }
for (const n of [25000, 50000]) { const r = run({ rate: () => n, late: i => i % 100 ? usual(i) : 900 }); is(`${n} a second, 1% slow`, r.paints > 250 && r.gap < 200, j(r)); } { const r = run({ rate: () => 50000, late: () => 2500, secs: 10, from: 4 }); is('50,000 a second, all 2.5 s late: more than there is room for, and it still runs', r.paints > 250 && r.gap < 200, j(r)); }
{ const r = run({ rate: s => s < 4 ? 60 : s < 7 ? 12500 : 60, late: (i, s) => s < 4 ? usual(i) : s < 7 && i % 10 < 3 ? 1500 + i % 300 : usual(i), secs: 16, from: 3.5 }); is('a jump: from 60 to 12,500 a second with 30% of them 1.5 s late, and back', r.gap < 400 && r.behind < 900, j(r)); }
// V133: a small packet with one fill 1.5 s late (Gemini, 29 December)
{ const r = run({ rate: () => 150, late: i => i % 300 ? usual(i) : 1500 }), u = run({ rate: () => 150, late: usual }); is('150 a second and one that is 1.5 s late every 2 s: the others do not wait for it', r.behind < u.behind + 50 && r.gap < 200, j([r, u])); }
// V138: 30 December, 00:07: 6,000 a second and OKX's fills up to 4 s late, all others on time. Every fill comes when it comes; nobody waits for OKX.
{ const src = i => [0, 0, 0, 0, 1, 1, 1, 2, 2, 3][i % 10], okx = (i, s) => src(i) === 1 && s >= 4 && s < 7 ? Math.min(4000, (s - 4) * 2500) + i % 90 : usual(i);
  const r = run({ rate: s => s < 4 ? 150 : s < 9 ? 6000 : 150, late: okx, src, secs: 16, from: 3.5 }); is('OKX up to 4 s late: the others stay under a second, no stop', r.high < 700 && r.bnb < 1000 && r.gap < 200, j(r));
  const q = run({ rate: () => 40, late: (i, s) => src(i) === 1 && s >= 4 ? 3000 : usual(i), src, secs: 12, from: 3.5 }); is('a quiet market, OKX 3 s late: the others do not wait', q.high < 700 && q.bnb < 1000, j(q));
  const w = run({ rate: () => 600, late: (i, s) => s >= 4 ? 1500 + i % 90 : usual(i), src, secs: 14, from: 3.5 }); is('all of them 1.5 s late (the way here): it says so and still runs', w.wait > 1300 && w.gap < 500, j(w)); }
// V130: more than the room for 60,000: all must come on the list, none twice, and the time it is behind has an end.
{ const r = run({ rate: () => 400000, late: i => i % 20 ? usual(i) : 480, secs: 5, from: 3 }); is('70,000 waiting are too many: what is over goes on the list at once', r.most > 60000 && r.forced > 0, j(r)); }
console.log(ok, 'ok', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
