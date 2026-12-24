// The collector against an invented exchange: what happens when the price passes liquidation prices and stops.
const fs = require('fs'), os = require('os'), path = require('path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-'));
const U = n => '0x' + String(n).padStart(40, '0'), ok = (n, c, x = '') => console.log(c ? 'PASS' : 'FAIL', n, x); let px = 50000, feed, asks = {};
const pos = { 1: [10, 49000], 2: [.05, 49100], 3: [-5, 51000], 4: [2, 49200], 5: [1, 40000], 6: [3, 49300] }; // size, liquidation price
let orders = { 5: [{ coin: 'BTC', side: 'A', triggerPx: '49150', sz: '20', orderType: 'Stop Market', reduceOnly: true, isTrigger: true, triggerCondition: 'Price below 49150', oid: 7 }, { coin: 'BTC', side: 'B', triggerPx: '52000', sz: '20', orderType: 'Stop Market', reduceOnly: false, isTrigger: true, triggerCondition: 'Price above 52000', oid: 8 }] };
pos[5] = [20, 40000]; let liquidated = new Set();
global.fetch = async (url, o) => {
  const J = d => ({ ok: true, status: 200, json: async () => d }); if (!o?.body) return { ok: true, status: 200, body: (async function* () { yield new TextEncoder().encode('{"leaderboardRows":[' + [1, 2, 3, 4, 5, 6].map(i => `{ "ethAddress": "${U(i)}", "accountValue": "200000.0" }`).join() + ']}'); })() };
  const q = JSON.parse(o.body), i = q.user && +q.user.slice(2); if (q.type === 'metaAndAssetCtxs') return J([{ universe: [{ name: 'BTC' }] }, [{ openInterest: '1000', markPx: String(px) }]]);
  if (q.type === 'clearinghouseState') { asks[i] = (asks[i] || 0) + 1; return J({ assetPositions: pos[i] ? [{ position: { coin: 'BTC', szi: String(pos[i][0]), entryPx: '50000', liquidationPx: String(pos[i][1]) } }] : [] }); }
  if (q.type === 'frontendOpenOrders') return J(orders[i] || []); if (q.type === 'userFillsByTime') return J(liquidated.has(i) ? [{ coin: 'BTC', px: '48990', sz: '10', liquidation: { liquidatedUser: U(i) } }] : []);
};
const w = require('../server/whales.cjs')({ connect: (k, v, o) => { feed = o.handle; }, tap() { }, log: console.log, dir }), tick = p => { px = p; feed({ channel: 'allMids', data: { mids: { BTC: String(p) } } }); };
const look = () => { let r; w.message({ readyState: 1, bufferedAmount: 0, send: m => { r = JSON.parse(m); } }, { op: 'whales', s: 'BTC' }); return r; }, at = p => Math.round(Math.log(p) * 2000), row = (l, p) => l.find(x => x[0] === at(p)), wait = s => new Promise(r => setTimeout(r, s * 1000));
(async () => {
  w.start(); await wait(1); const hb = setInterval(() => tick(px), 1000); await wait(26); let q = look(); ok('positions in', row(q.liq, 49000)?.[1] === 490 && row(q.liq, 51000)?.[2] === 255 && row(q.liq, 49100)?.[1] === 2, JSON.stringify(q.liq)); ok('closing stop only', row(q.stops, 49150)?.[1] === 983 && !row(q.stops, 52000), JSON.stringify(q.stops));
  await wait(16); liquidated.add(1); delete pos[1]; delete pos[2]; delete pos[4]; orders[5].shift(); const before = { ...asks }; tick(48980); const t0 = Date.now(); let took = 0; const poll = setInterval(() => { const l = look().done; if (!took && l.some(x => x[2] === 's') && l.some(x => x[2] === 'l')) took = Date.now() - t0; }, 200); setTimeout(() => tick(50000), 300); // a wick of a third of a second; account 6 survives it
  await wait(1); q = look(); await wait(9); q = look(); const d = Object.fromEntries(q.done.map(x => [x[0], x])), f = q.done.filter(x => x);
  const kind = (p, k) => f.find(x => x[1] === at(p) && x[2] === k); console.log(JSON.stringify(f)); clearInterval(poll); ok('answer within 5 s', took > 0 && took < 5000, took + ' ms'); ok('large one confirmed as liquidation', kind(49000, 'l')?.[3] === 490); ok('small one leaves a mark', kind(49100, 'g')?.[3] === 2); ok('closed without liquidation', kind(49200, 'g')?.[3] === 98); ok('stop seen on a wick', kind(49150, 's')?.[3] === 983);
  ok('gone from the levels', !row(q.liq, 49000) && !row(q.liq, 49100) && !row(q.stops, 49150)); ok('survivor stays', row(q.liq, 49300)?.[1] === 148, JSON.stringify(q.liq)); ok('untouched one is not asked again', asks[3] - before[3] <= 1);
  tick(49250); await wait(40); ok('a survivor beyond the price is not asked all the time', asks[6] - before[6] <= 6, asks[6] - before[6]); q = look(); ok('and is shown as passed', row(q.liq, 49300)?.[3] === 148, JSON.stringify(row(q.liq, 49300))); clearInterval(hb); w.stop(); process.exit();
})();
