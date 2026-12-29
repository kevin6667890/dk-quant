'use strict';
// Hyperliquid's large accounts: watched all day (true) or only photographed now and then (snap-run.cjs). He had the watching stopped on
// 29 December 2026: levels on the chart, winners and losers, following an account. All the code is still there; true brings it back, and
// the pages show it again by themselves. What stays either way: the hourly files (hl.cjs) and the trades on the tape (trades.cjs).
const LIVE = process.env.DK_HYPER === '1';
// Stands where whales.cjs stands in liq.cjs and says that there is nothing. side: the program that takes the photographs.
function quiet(side) {
  const wait = []; const pass = () => { if (wait.length && side.send({ seen: wait.splice(0, 5000) })) return; if (wait.length > 20000) wait.splice(0, wait.length - 20000); }; setInterval(pass, 30000).unref?.();
  return {
    off: true, seen(l) { wait.push(...l); return 0; }, knows: () => false, why: () => 'off', note() { }, holding: () => null, ages: () => null, levels: () => null, mark: () => null, parts: () => ({}), status: () => ({ off: true }),
    low: async () => { throw Error('off'); }, ask: async () => { throw Error('off'); }, start() { }, stop() { },
    message(ws, q) { if (q.op !== 'whales') return false; if (ws.readyState === 1) ws.send(JSON.stringify({ k: 'whales', s: String(q.s || '').slice(0, 20), none: true })); return true; },
  };
}
// Stands where follow.cjs stands; his list in follow/ is not touched.
const unfollowed = { message(ws, q) { if (q.op !== 'follow') return false; if (ws.readyState === 1) ws.send(JSON.stringify(q.a === 'get' ? { k: 'w', mine: true, users: [], steps: [], books: [] } : { k: 'w', err: '盯人功能已经停了' })); return true; }, stop() { }, status: () => ({ off: true }) };
module.exports = { LIVE, quiet, unfollowed };
