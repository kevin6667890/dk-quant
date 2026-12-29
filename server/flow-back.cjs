'use strict';
// The order book and the trade tape as liq.cjs sees them: they run in the process that talks to the pages (front.cjs).
// The home quotes run there as well (quotes.cjs).
// api: { links, log, dropped(venue, issue), stop(why), held() -> coins with an alert, trade(coin, price), stall(x) }
module.exports = function createFlow(api) {
  const asked = new Map(); let n = 0, taps = [], last = { status: {}, late: 0, mb: 0, links: [0, 0, []] }, worst = 0; const say = q => { if (process.connected) process.send(q, () => { }); };
  const venues = () => { const v = {}; for (const r of api.links.values()) v[r.venue] ||= r.state === '已连接'; say({ v, w: [...api.held()] }); };
  process.on('message', q => { if (q.d) { last = q.d; worst = Math.max(worst, q.d.late); } else if (q.p) for (const x of q.p) api.trade(...x); else if (q.stall) api.stall(q.stall); else if (q.drop) api.dropped(...q.drop); else if (q.log) api.log(q.log); else if (q.l) { asked.get(q.l)?.(q.a); asked.delete(q.l); } });
  process.on('disconnect', () => api.stop('the other process ended'));
  return {
    start() { venues(); setInterval(venues, 2000); }, port: port => say({ port }),
    specs(okx, gate) { say({ s: [[...okx].map(([k, v]) => [k, { ctVal: v.ctVal, ctMult: v.ctMult, state: v.state, ctType: v.ctType, settleCcy: v.settleCcy, ctValCcy: v.ctValCcy }]), [...gate]] }); },
    tap(...a) { if (!taps.length) setTimeout(() => { const x = taps; taps = []; say({ x }); }, 10); taps.push(a); },
    lags: () => new Promise(ok => { const id = ++n; asked.set(id, ok); say({ l: id }); setTimeout(() => { if (asked.delete(id)) ok({}); }, 5000); }),
    profile: sec => new Promise(ok => { const id = ++n; asked.set(id, ok); say({ prof: [id, sec] }); setTimeout(() => { if (asked.delete(id)) ok({ error: 'no answer' }); }, 75000); }),
    status: () => last.status, links: () => last.links, home: () => last.home || {}, coins: () => last.coins || [], late: () => ({ lateMs: worst, mb: last.mb, depth: last.depth }),
  };
};
