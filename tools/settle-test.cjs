// What the arbitrage simulation books for interest and funding around the full hour, and that a finished trade is never lost when the disk says no.
// node tools/settle-test.cjs
const make = require('../server/arb-engine.cjs'), { RV } = make, T = 1800000000000, MIN = 60000, HOUR = 3600000; let wrong = 0;
const is = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); if (!g) wrong++; console.log((g ? 'PASS ' : 'FAIL ') + n, g ? '' : JSON.stringify([a, b])); }, r = x => Math.round(x * 1e6) / 1e6;
function rig(p, api = {}) { // a position that is held already, both prices 100
  const rule = p.rule, loan = rule === 'loan', a = loan ? 'OKX现货' : 'Bybit', b = 'OKX', trades = [], e = make({ names: ['OKX', 'Bybit'], spot: { 'OKX现货': 'OKX' }, fee: { [a]: 0, [b]: 0 }, alive: () => true, spec: () => ({ loan: { day: .24, quota: 1e9 } }), trade: t => { if (api.no) return false; trades.push(t); return true; } });
  const q = (t, next = {}) => { for (const v of [a, b]) { e.quote(v, [['X', 100, 100, 1e7, 0, next[v] || (loan && v === a ? Math.floor(t / HOUR + 1) * HOUR : v === a ? T : T + 8 * HOUR), loan && v === a ? 1 : 8]], t); e.levels(v, 'X', [[100, 1000]], [[100, 1000]], t, t); } };
  q(p.t0); const pos = { id: 1, v: RV, rule, kind: '', coin: 'X', a, b, q: 10, la: 10, lb: 10, usd: 1000, ua: 1000, ub: 1000, big: 1000, ra: 0, rb: 0, cuts: { a: [], b: [] }, xa: 0, xb: 0, nx: {}, must: {}, ok: {}, ask: {}, dark: 0, bad: '', pa: 100, pb: 100, gap0: 0, usual: 0, dev0: 0, day0: 0, exp: 0, cash: 0, fee: 0, fund: 0, funds: [], seen: {}, hours: {}, peak: 0, low: 0, net: 0, pct: 0, at: p.t0, ma: 100, mb: 100, gap: 0, wait: 0, ...p.more, t0: p.t0 };
  if (p.t1) Object.assign(pos, { t1: p.t1, la: 0, lb: 0, cuts: { a: [[p.t1, 10]], b: [[p.t1, 10]] }, why: 'time' }); if (p.part) pos.cuts.a = [[p.part, 4], [p.t1, 6]];
  e.load({ v: RV, seq: 2, coinsAt: 1, [p.t1 ? 'settling' : 'positions']: [pos], book: {}, stat: { since: 1 } }, [], []); return { e, a, b, trades, q, get: () => [...e.positions(), ...e.save().settling][0] };
}
const hourly = [[T - HOUR, -.0001], [T, -.0001], [T + HOUR, -.0001], [T + 2 * HOUR, -.0001]];
for (const [n, t0, t1, want, part] of [['borrowed 30 s before the hour, back 3 minutes after it: one hour', T - 30000, T + 3 * MIN, -.1], ['borrowed 30 s after the hour, back before the next: nothing', T + 30000, T + 3 * MIN, 0], ['borrowed and back within the hour: nothing', T + MIN, T + 50 * MIN, 0], ['back 30 s before the hour: nothing', T - 20 * MIN, T - 30000, 0], ['over two full hours: two', T - 30000, T + HOUR + MIN, -.2], ['four of ten given back in between: the rest pays', T - 30000, T + HOUR + MIN, -.16, T + 5 * MIN]]) {
  const w = rig({ rule: 'loan', t0, t1, part }); for (let k = 0; k < 2; k++) { w.e.settle(w.a, 'X', hourly.filter(x => x[0] < t1 + 5 * MIN), t1 + 6 * MIN + k); w.e.settle(w.b, 'X', [], t1 + 6 * MIN + k); } const p = w.get(); is(n, r(p.fund), want); is('  and nothing is waited for in vain', Object.keys(p.must).length, 0);
}
{ const w = rig({ rule: 'loan', t0: T - 30000, more: { fund: -.1, net: -.1, funds: [[T - 30000, 'OKX现货', -.0001, -.1, 100]] } }), p = w.get(); is('a loan that was charged on borrowing before: taken back once', [r(p.fund), r(p.net), p.funds.length], [0, 0, 0]); const s = w.e.save(); w.e.load(s, [], []); is('and not a second time', r(w.get().fund), 0); }
{ // Bybit names the next settlement 300 ms before the present one
  const w = rig({ rule: 'clock', t0: T - 5 * MIN }), step = t => { w.q(t, t < T - 300 ? {} : { Bybit: T + 8 * HOUR }); w.e.step(t); }; for (let t = T - 60000; t < T + 20000; t += t > T - 1000 && t < T + 1000 ? 100 : 5000) step(t);
  is('the present one is still waited for', Object.values(w.get().must).map(x => x[0]), [T]); is('and asked for', w.e.due(T + 70000).some(x => x[0] === 'Bybit'), true); w.e.settle('Bybit', 'X', [], T + 80000); is('an empty answer is no proof that there was none', Object.keys(w.get().must).length, 1); w.e.settle('Bybit', 'X', [[T - 8 * HOUR, .001], [T, .001]], T + 90000); is('found: booked', [r(w.get().fund), Object.keys(w.get().must).length], [1, 0]);
  const x = rig({ rule: 'clock', t0: T - 5 * MIN }); x.e.step(T - 4 * MIN); x.q(T - 3 * MIN, { Bybit: T + 4 * HOUR }); x.e.step(T - 3 * MIN); is('moved to another time minutes before: nothing to wait for', Object.keys(x.get().must).length, 0);
}
{ // the disk is full for a while
  const api = { no: true }, w = rig({ rule: 'clock', t0: T - HOUR, t1: T - 30 * MIN, more: { net: 150, ok: { a: T, b: T } } }, api), rule = () => w.e.view(T).rules.find(x => x.k === 'clock'); w.e.step(T); w.e.step(T + 6000);
  is('not written: not closed, still in the sum', [w.e.save().settling.length, rule().n, rule().all], [1, 0, 150]); const s = JSON.parse(JSON.stringify(w.e.save())); w.e.load(s, w.trades, []); is('a restart in between loses nothing', [w.e.save().settling.length, rule().all, rule().dd], [1, 150, 0]);
  api.no = false; w.e.step(T + 12000); w.e.step(T + 18000); is('written later, once', [w.trades.length, w.e.save().settling.length, rule().n, rule().all], [1, 0, 1, 150]); w.e.load(s, w.trades, []); is('an old state beside the new file: counted once', [w.e.save().settling.length, rule().n, rule().all], [0, 1, 150]);
}
console.log(wrong ? wrong + ' wrong' : 'all right'); process.exit(wrong ? 1 : 0);
