// The price went through a liquidation price and (part of) the position is gone. Only what is known may be said: liquidated, closed,
// reduced by how much, or not known. Invented exchange. node tools/unsure-test.cjs
const fs = require('fs'), os = require('os'), path = require('path'), now = Date.now(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'un-')), id = n => '0x' + n.padEnd(40, '0'); let feed, px = 50000, hit = false, ok = 0, wrong = 0; const live = [], n = {};
const is = (t, c, x = '') => { c ? ok++ : wrong++; console.log(c ? '✓' : '✗', t, x); }, J = d => ({ ok: true, status: 200, json: async () => d });
// price of liquidation, what is left of 10 BTC, what the exchange says about the fills
const fill = (tid, z, liq, u) => ({ coin: 'BTC', px: '49000', sz: String(z), side: 'A', tid, time: Date.now(), ...(liq ? { liquidation: { liquidatedUser: u } } : {}) });
const WHO = { a1: [49900, 0, u => [fill(1, 10, 0, u)]], a2: [49800, 8, u => [fill(2, 2, 0, u)]], a3: [49700, 8, u => [fill(3, 2, 1, u)]], a4: [49600, 0, () => { throw Error('no answer'); }], a5: [49500, 8, () => []],
  a6: [49400, 0, u => n.a6 < 2 ? [] : [fill(6, 10, 1, u)]], a7: [49300, 0, () => Array.from({ length: 2000 }, (_, i) => fill(1000 + i, 1))], a8: [49200, .8, () => [], 1], a9: [49100, 9.5, () => []] };
const by = Object.fromEntries(Object.entries(WHO).map(([k, v]) => [id(k), [k, ...v]]));
fs.writeFileSync(dir + '/accounts.jsonl', Object.entries(by).map(([u, [, p, , , z = 10]]) => JSON.stringify([u, 0, now - 6e4, now + 9e6, 0, { BTC: [z === 1 ? .5 : z, 50000, p, 1, 0] }, null, now])).join('\n') + '\n');
globalThis.fetch = async (u, o) => { const q = o?.body && JSON.parse(o.body); if (!q) throw Error('off'); if (q.type === 'metaAndAssetCtxs') return J(q.dex ? [{ universe: [] }, []] : [{ universe: [{ name: 'BTC' }] }, [{ openInterest: '1000', markPx: '50000' }]]); const w = by[q.user]; if (!w) return J([]);
  if (q.type === 'clearinghouseState') { const small = w[4] === 1, z = hit ? small ? .4 : w[2] : small ? .5 : 10; return J({ assetPositions: z ? [{ position: { coin: 'BTC', szi: String(z), entryPx: '50000', liquidationPx: hit && w[2] < 9 ? '40000' : String(w[1]) } }] : [] }); }
  if (q.type === 'userFillsByTime') { n[w[0]] = (n[w[0]] || 0) + 1; return J(w[3](q.user)); } return J([]); };
const w = require('../server/whales.cjs')({ connect: (k, v, o) => { feed = o.handle; }, tap() { }, log() { }, dir, liq: x => live.push(x) }); w.start(); setInterval(() => feed?.({ channel: 'allMids', data: { mids: { BTC: String(px) } } }), 500);
const look = v => { let r; w.message({ readyState: 1, bufferedAmount: 0, send: m => { r = JSON.parse(m); } }, { op: 'whales', v, s: 'BTC' }); return r.done; }, at = p => Math.round(Math.log(p) * 2000), wait = s => new Promise(r => setTimeout(r, s * 1000));
(async () => {
  await wait(4); hit = true; px = 49000; await wait(35); const l = look(2), row = k => l.filter(x => x[1] === at(WHO[k][0])).map(x => x.slice(2).join()).join('|'); console.log(JSON.stringify(n));
  is('all of it gone, ordinary fills: closed', row('a1') === 'g,499', row('a1')); is('a fifth gone, ordinary fills: reduced by 20%, not closed', row('a2') === 'r,100,20', row('a2')); is('a fifth liquidated: only that fifth counts', row('a3') === 'l,98', row('a3'));
  is('no answer: unknown after three questions, not closed', row('a4') === 'u,496,100' && n.a4 === 3, row('a4') + ' ' + n.a4); is('no fill to be seen: unknown, with the share', row('a5') === 'u,99,20', row('a5')); is('fills that come late: liquidated', row('a6') === 'l,490' && n.a6 === 2, row('a6'));
  is('more fills than one answer holds: unknown', row('a7') === 'u,493,100' && n.a7 === 1, row('a7')); is('too small to look up: unknown', row('a8') === 'u,5,20' && !n.a8, row('a8')); is('still there: nothing is said', row('a9') === '', row('a9'));
  is('live list: the liquidated ones only', live.length === 2 && live.map(x => x.qty).sort().join() === '10,2', JSON.stringify(live.map(x => x.qty))); const s = w.status(); is('counted', s.unsure === 3 && s.confirmed === 2 && s.toCheck === 0, [s.unsure, s.confirmed].join());
  const old = look(); is('pages up to V104 get only what they know', old.length === l.length && old.every(x => 'spl'.includes(x[2]) || x[2] === 'g') && old.every(x => x.length === 4), JSON.stringify(old.slice(0, 2))); console.log(ok, 'right,', wrong, 'wrong'); process.exit(wrong ? 1 : 0);
})();
