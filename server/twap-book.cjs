'use strict';
// The last half hour (Bybit) or hour (OKX) of a contract that is being delisted: it is settled at the average of the exchange's index over that time.
// What one paper trade would have made. Worked out from the records of a tape alone, so a replay gives the same as the live run.
// Rules in later/twap/README.md, fixed before the first real case; whoever changes one adds one to RV. First version by GPT (branch review/twap-paper-55c10e7).
// Records, t: when it got here. index { p }, book { b, a } [[price, contracts]], trade { p }, fund { r: rate, at: time it is settled }, gap (line cut).
const MIN = 60000, RV = 1, RULE = Object.freeze({ from: 20 * MIN, stop: 30000, signal: .01, limit: .007, usd: 200, delay: 500, carry: 20000, missing: .01, fee: { OKX: .0005, Bybit: .00055 } });
const good = l => Array.isArray(l) && l.length > 0 && l.every(([p, q]) => p > 0 && q > 0), key = e => [e.venue, e.id, e.end].join('_');
// What an order with a limit takes out of the book. x.unit: coins a contract, x.step and x.min in contracts, x.floor: least amount in dollars
function take(x, side, sign, fair) {
  let n = 0, cost = 0; for (const [p, q] of side) { if (sign * (fair - p) < RULE.limit * fair - fair * 1e-12) break; const k = Math.floor(Math.min(q / x.step, (RULE.usd - cost) / (p * x.unit * x.step)) + 1e-9); if (k <= 0) break; n += k; cost += k * x.step * x.unit * p; if (q - k * x.step >= x.step * .999) break; }
  const size = n * x.step, qty = size * x.unit; return !qty || size < x.min * (1 - 1e-9) || cost < x.floor ? null : { size, qty, cost, price: cost / qty };
}
// e: { venue, id, end, minutes, unit, step, min, floor }
function run(e) {
  const from = e.end - e.minutes * MIN, span = e.end - from; let at = from, last = 0, area = 0, had = 0, index, book, trade, signal, fill, miss, gaps = 0, trades = 0, worst = 0; const funds = new Map();
  const missing = () => Math.max(0, at - from - had), left = t => e.end - t;
  function pass(now) { const t = Math.min(now, e.end); if (t <= at) return; if (index) { const d = Math.max(0, Math.min(t, index.t + RULE.carry) - at); area += d * index.p; had += d; } at = t; }
  // The average as it will be if the index stays where it is. A hole counts like the rest; when it is more than 1% of the time there is no answer.
  const fair = t => { const gone = t - from, a = gone > 0 ? had ? area / had * gone : NaN : 0; return (a + (e.end - Math.max(t, from)) * index.p) / span; }, sure = () => missing() <= span * RULE.missing;
  function push(x) {
    const t = Math.max(last, +x.t); if (!(t > 0)) return;
    // The order gets there half a second after the signal and finds the book as it is then: what was pushed last, before this record.
    if (signal && !fill && !miss && t >= signal.t + RULE.delay) { if (t - last > 5000 || !book) miss = '下单时没有盘口'; else { const f = take(e, signal.sign > 0 ? book.a : book.b, signal.sign, signal.fair); if (f) fill = { ...f, t: signal.t + RULE.delay }; else miss = '半秒后价格没了，或者不够最小一单'; } }
    last = t; pass(t); if (t >= e.end) return;
    if (x.kind === 'gap') { gaps++; index = book = trade = null; if (signal && !fill && !miss) miss = '下单时断线'; return; }
    if (x.kind === 'index' && x.p > 0 && !(index?.ts > x.ts)) index = { p: x.p, t, ts: x.ts }; if (x.kind === 'fund' && Number.isFinite(x.r) && x.at > 0) funds.set(x.at, x.r);
    if (x.kind === 'trade' && x.p > 0) { trades++; trade = { p: x.p, t }; } if (x.kind === 'book') book = good(x.b) && good(x.a) && x.b[0][0] < x.a[0][0] ? { b: x.b, a: x.a } : null;
    if (signal || left(t) > RULE.from || left(t) < RULE.stop || !index || t - index.t > RULE.carry || !book || !trade || t - trade.t > 5000 || !sure()) return;
    const f = fair(t), sign = trade.p < f ? 1 : -1, touch = sign > 0 ? book.a[0][0] : book.b[0][0], off = sign * (f - trade.p) / f; worst = Math.max(worst, off);
    if (off >= RULE.signal && sign * (f - touch) >= RULE.signal * f) signal = { t, fair: f, sign, touch, trade: trade.p };
  }
  function result() {
    const over = last >= e.end, price = over && had && sure() ? area / had : null, o = { key: key(e), venue: e.venue, id: e.id, end: e.end, v: RV, over, missing: Math.round(missing() / 1000), gaps, trades, worst: +(worst * 100).toFixed(2), signal, fill, miss: miss || (signal && !fill && over ? '没成交' : undefined), settle: price };
    if (fill && price) { const fee = RULE.fee[e.venue] * (fill.cost + fill.qty * price), funding = [...funds].reduce((s, [a, r]) => a > fill.t && a <= e.end ? s - signal.sign * r * fill.qty * price : s, 0), gross = signal.sign * fill.qty * (price - fill.price); Object.assign(o, { gross, fee, ...(funds.size ? { funding, net: gross - fee + funding, pct: (gross - fee + funding) / fill.cost * 100 } : { funding: null }) }); } // never told a rate: unknown is not zero, so there is no result (the account counts only those with net)
    return o;
  }
  return { push, result, last: () => last };
}
module.exports = { run, take, key, RULE, RV };
