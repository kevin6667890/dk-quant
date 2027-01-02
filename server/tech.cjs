'use strict';
// Figures for the brief (story.cjs): the indicators with the chart's own settings, and whether a headline can be called the reason for a
// move. That is decided here by the clock and the size of the move, not by the model. Pure.
const MIN = 60000, mean = (a, i, n) => { if (i < n - 1) return null; let v = 0; for (let j = i - n + 1; j <= i; j++) { if (!Number.isFinite(a[j])) return null; v += a[j]; } return v / n; };
const med = l => { const s = [...l].sort((a, b) => a - b); return s[s.length >> 1] || 0; };
// As indicators() in index.html: BOLL 19,3 · StochRSI 14,14,3,3 · RSI 14 behind it; MA30 and MA120 are only for here.
function lines(bars) {
  const p = bars.map(b => b.c), n = p.length, none = () => Array(n).fill(null), r = none(), raw = none(), k = none(), d = none(), mid = none(), up = none(), lo = none(), ma = { 30: none(), 60: none(), 120: none(), 200: none() }; let gain = 0, loss = 0;
  for (let i = 0; i < n; i++) {
    for (const m in ma) ma[m][i] = mean(p, i, +m); mid[i] = mean(p, i, 19); if (mid[i] !== null) { let v = 0; for (let j = i - 18; j <= i; j++) v += (p[j] - mid[i]) ** 2; const s = Math.sqrt(v / 19); up[i] = mid[i] + 3 * s; lo[i] = mid[i] - 3 * s; }
    if (i) { const ch = p[i] - p[i - 1], g = Math.max(ch, 0), l = Math.max(-ch, 0); if (i <= 14) { gain += g / 14; loss += l / 14; } else { gain = (gain * 13 + g) / 14; loss = (loss * 13 + l) / 14; } if (i >= 14) r[i] = loss === 0 ? gain === 0 ? 50 : 100 : 100 - 100 / (1 + gain / loss); }
    if (i >= 27) { const rr = r.slice(i - 13, i + 1), a = Math.min(...rr), b = Math.max(...rr); raw[i] = b === a ? null : 100 * (r[i] - a) / (b - a); } k[i] = mean(raw, i, 3); d[i] = mean(k, i, 3);
  }
  return { r, k, d, mid, up, lo, ma };
}
// Lines gone through between a price and another, the slow chart first; where: value of each line when the move began.
function crossed(from, to, sets) { // sets: [[name of the chart, { name: value }]]
  const out = []; for (const [chart, l] of sets) for (const [name, v] of Object.entries(l)) if (v && (from - v) * (to - v) < 0) out.push([to < from ? '跌破' : '站上', chart, name, v]); return out;
}
// dir: which way the headline points; one: 1 m candles; usual15: median move of 15 minutes, as a part of the price.
// 'yes' only if it was quiet before, moved that way within a quarter of an hour, much more than usual, and stayed there.
function link(t, dir, one, usual15, market) {
  const i = one.findIndex(b => b.t === Math.floor(t / MIN) * MIN); if (i < 30 || !dir || i + 15 >= one.length) return 'no'; const p = one[i].o, r = (b, a = p) => b / a - 1;
  const before = r(p, one[i - 30].o) * dir, quick = r(one[i + 15].c) * dir, hour = one[i + 60] ? r(one[i + 60].c) * dir : quick; if (!(quick >= 3 * usual15 && quick >= .002) || before > .5 * quick || hour < .5 * quick) return 'no';
  if (market) { const j = market.findIndex(b => b.t === one[i].t); if (j >= 0 && market[j + 15] && r(market[j + 15].c, market[j].o) * dir > .35 * quick) return 'market'; } return 'yes';
}
// A war or the Fed moves more than one market: did the other one go the same way within the quarter of an hour, more than it usually does?
function echo(t, dir, other) {
  const i = other.findIndex(b => b.t === Math.floor(t / MIN) * MIN); if (i < 0 || !other[i + 15]) return false; const usual = med(other.slice(15).map((b, k) => Math.abs(b.c / other[k].c - 1))); const mv = (other[i + 15].c / other[i].o - 1) * dir; return mv > 0 && mv >= 2 * usual;
}
// The same hour on the market it follows: moved the same way, and more than that market usually does.
const led = (own, market, usual) => market != null && own * market > 0 && Math.abs(market) >= .3 * Math.abs(own) && Math.abs(market) >= 2 * usual;
module.exports = { lines, crossed, link, led, med, echo };
