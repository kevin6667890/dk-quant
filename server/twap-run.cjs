'use strict';
// Records how contracts of OKX and Bybit end and keeps the paper account of twap-book.cjs; a program of its own, started by event.cjs. Public data only: no keys, no orders.
// Files in DK_TWAP: <venue>_<contract>_<end>.jsonl (the tape: first a line with the contract, then the records; packed after the end), results.jsonl (one line an event).
// When it ends: the contract list says it, and OKX's notices say it as well. On 29 December 2026 the two differed (INIT: list the 30th, notice the 31st), so both times are recorded, and three minutes
// after each the list is asked whether the contract is still there: then that was not the end, and it does not count. twap-events.json: times read by hand.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises'), B = require('./twap-book.cjs'), DIR = process.env.DK_TWAP, J = JSON.stringify, MIN = 60000;
const OKX = 'https://www.okx.com/api/v5/', BYBIT = 'https://api.bybit.com/v5/', MONTHS = 'January February March April May June July August September October November December'.split(' ');
const okxSpecs = q => q.data.filter(a => a.ctType === 'linear' && ['USDT', 'USDC'].includes(a.settleCcy) && a.ctValCcy === String(a.uly).split('-')[0]).map(a => ({ venue: 'OKX', id: a.instId, index: a.uly, end: +a.expTime || 0, minutes: 60, unit: +a.ctVal * (+a.ctMult || 1), step: +a.lotSz, min: +a.minSz, floor: 0, live: a.state === 'live' }));
const bybitSpecs = l => l.filter(a => a.contractType === 'LinearPerpetual' && ['USDT', 'USDC'].includes(a.settleCoin)).map(a => ({ venue: 'Bybit', id: a.symbol, index: a.symbol, end: +a.deliveryTime || 0, minutes: 30, unit: 1, step: +a.lotSizeFilter.qtyStep, min: +a.lotSizeFilter.minOrderQty, floor: +(a.lotSizeFilter.minNotionalValue || 0), live: a.status === 'Trading' }));
// "INITUSDT · December 31, 2026, 08:00 UTC" in the text of a notice -> [['INIT-USDT-SWAP', ms]]
function noticeTimes(html) {
  const s = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&\w+;|&#\d+;/g, ' ').replace(/\s+/g, ' '), o = new Map();
  for (const m of s.matchAll(new RegExp('\\b([A-Z0-9]{1,20})[-/]?(USD[TC])\\W{1,6}(' + MONTHS.join('|') + ') (\\d{1,2}), (\\d{4}),? (?:at )?(\\d{1,2}):(\\d\\d) ?(am|pm)? ?\\(?UTC(?![+\\-])', 'g'))) { const h = m[8] ? +m[6] % 12 + (m[8] === 'pm' ? 12 : 0) : +m[6], t = Date.UTC(+m[5], MONTHS.indexOf(m[3]), +m[4], h, +m[7]); o.set(m[1] + '-' + m[2] + '-SWAP|' + t, [m[1] + '-' + m[2] + '-SWAP', t]); }
  return [...o.values()];
}
// Every end that is to come, from the list and from what notices say
function plan(rows, told, now) {
  const o = new Map(); for (const x of rows) if (x.live && x.unit > 0 && x.step > 0 && x.min > 0) for (const [end, by] of [[x.end, '合约表'], ...told.filter(a => a.venue === x.venue && a.id === x.id).map(a => [a.end, '公告'])]) if (end > now && end % MIN === 0) { const e = { ...x, end, by }, k = B.key(e), had = o.get(k); if (had) had.by = '合约表和公告'; else o.set(k, e); } return o;
}
// What the exchanges push -> records
function reader(e, put) {
  const rows = l => (l || []).map(([p, q]) => [+p, +q]); let sides, index = 0, u = 0, last = 0, held = null, fund = null;
  const book = (ts, b, a) => { const t = Date.now(), x = { kind: 'book', t, ts, b, a }; if (t - last >= 50) { put(x); last = t; held = null; } else held = x; }, late = () => { if (held && Date.now() - last >= 50) { put({ ...held, t: Date.now() }); last = Date.now(); held = null; } };
  if (e.venue === 'OKX') return { late, url: 'wss://ws.okx.com:8443/ws/v5/public', ping: () => 'ping', subs: () => [J({ op: 'subscribe', args: [{ channel: 'index-tickers', instId: e.index }, { channel: 'books5', instId: e.id }, { channel: 'trades', instId: e.id }] })], open() { }, handle(q) {
    const c = q.arg?.channel; for (const a of q.data || []) { const t = Date.now(), ts = +a.ts; if (c === 'index-tickers' && a.instId === e.index) put({ kind: 'index', t, ts, p: +a.idxPx }); else if (c === 'books5') book(ts, rows(a.bids), rows(a.asks)); else if (c === 'trades') put({ kind: 'trade', t, ts, p: +a.px, q: +a.sz, s: a.side === 'sell' ? 1 : 0 }); } } };
  return { late, url: 'wss://stream.bybit.com/v5/public/linear', ping: () => J({ op: 'ping' }), subs: () => [J({ op: 'subscribe', args: ['tickers.' + e.id, 'orderbook.50.' + e.id, 'publicTrade.' + e.id] })], open() { sides = null; index = 0; u = 0; held = fund = null; }, handle(q, ws) {
    const d = q.data, t = Date.now(); if (q.topic === 'tickers.' + e.id) { if (d.indexPrice !== undefined) index = +d.indexPrice; if (index > 0) put({ kind: 'index', t, ts: +q.ts, p: index }); if (d.fundingRate !== undefined || d.nextFundingTime !== undefined) { fund = { r: d.fundingRate ?? fund?.r, at: d.nextFundingTime ?? fund?.at }; if (+fund.at > 0) put({ kind: 'fund', t, r: +fund.r, at: +fund.at }); } }
    else if (q.topic === 'publicTrade.' + e.id) for (const a of d) put({ kind: 'trade', t, ts: +a.T, p: +a.p, q: +a.v, s: a.S === 'Sell' ? 1 : 0 });
    else if (q.topic === 'orderbook.50.' + e.id) { if (q.type === 'snapshot' || +d.u === 1) { sides = [new Map(), new Map()]; u = 0; } if (!sides) return; if (+d.u < u) { ws.terminate(); return; } u = +d.u; const l = [d.b, d.a].map((r, i) => { for (const [p, z] of rows(r)) z ? sides[i].set(p, z) : sides[i].delete(p); return [...sides[i]].sort((x, y) => i ? x[0] - y[0] : y[0] - x[0]).slice(0, 5); }); if (l[0].length && l[1].length && l[0][0][0] >= l[1][0][0]) { ws.terminate(); return; } book(+(q.cts || q.ts), ...l); } } };
}
module.exports = { okxSpecs, bybitSpecs, noticeTimes, plan, reader };
if (require.main !== module) return;

fs.mkdirSync(DIR, { recursive: true }); const F = n => path.join(DIR, n), say = q => { if (process.connected) process.send(q, () => { }); }, log = (...a) => say({ log: ['twap:', ...a].map(x => x?.message || String(x)).join(' ') });
const SWAP = Object.entries(JSON.parse(process.env.DK_TWAP_HOSTS || '{}')), at = u => { for (const [a, b] of SWAP) if (u.startsWith(a)) return b + u.slice(a.length); return u; }, TUNE = { list: 5 * MIN, news: 30 * MIN, before: 5 * MIN, after: 3 * MIN, fund: MIN, ...JSON.parse(process.env.DK_TWAP_TUNE || '{}') }; // tests: invented exchanges, less waiting
const faults = {}, fault = (k, e) => { faults[k] = { t: Date.now(), n: (faults[k]?.n || 0) + 1, s: String(e?.message || e).slice(0, 120) }; }, tried = async (k, f) => { try { const r = await f(); if (faults[k]) faults[k].ok = Date.now(); return r; } catch (e) { fault(k, e); } };
async function get(url, text) { const r = await fetch(at(url), { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (dk-quant)', 'Accept-Language': 'en-US' } }); if (!r.ok) throw Error(new URL(url).host + ' HTTP ' + r.status); if (text) return r.text(); const q = await r.json(), c = q.code ?? q.retCode; if (+c !== 0) throw Error(new URL(url).host + ' ' + (q.msg || q.retMsg || c)); return q; }
const lines = f => { let s = ''; try { s = fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; } return s.split('\n').flatMap(l => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } }); }, append = (f, x) => { let cut = ''; try { const n = fs.statSync(f).size; if (n) { const h = fs.openSync(f, 'r'), b = Buffer.alloc(1); fs.readSync(h, b, 0, 1, n - 1); fs.closeSync(h); if (b[0] !== 10) cut = '\n'; } } catch { } fs.appendFileSync(f, cut + J(x) + '\n'); };
const { links, connect, drop } = require('./link.cjs')({ dropped: v => { for (const h of active.values()) if (h.line === v) h.put({ kind: 'gap', t: Date.now() }); } });
const active = new Map(), rows = { OKX: [], Bybit: [] }, asked = { OKX: 0, Bybit: 0 }, seen = new Map(); let results = lines(F('results.jsonl')), told = []; const done = new Set(results.map(r => r.key));
const byHand = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'twap-events.json'), 'utf8')).map(x => ({ ...x, end: Date.parse(x.end) }));

async function list() {
  await tried('OKX 合约表', async () => { const l = okxSpecs(await get(OKX + 'public/instruments?instType=SWAP')); if (!l.length) throw Error('空的'); rows.OKX = l; asked.OKX = Date.now(); });
  await tried('Bybit 合约表', async () => { const l = []; let c = ''; for (let i = 0; i < 20; i++) { const q = (await get(BYBIT + 'market/instruments-info?category=linear&limit=1000&cursor=' + encodeURIComponent(c))).result; l.push(...q.list); c = q.nextPageCursor; if (!c) break; } if (!l.length) throw Error('空的'); rows.Bybit = bybitSpecs(l); asked.Bybit = Date.now(); });
}
async function news() {
  await tried('OKX 公告', async () => { const q = await get(OKX + 'support/announcements?annType=announcements-delistings'); for (const a of (q.data[0]?.details || []).filter(a => /delist/i.test(a.title) && /perpetual|futures/i.test(a.title) && Date.now() - a.pTime < 14 * 24 * 60 * MIN).slice(0, 8)) if (!seen.has(a.url)) { const l = noticeTimes(await get(a.url, true)); seen.set(a.url, l.length); told.push(...l.map(([id, end]) => ({ venue: 'OKX', id, end }))); if (!l.length) log('no time found in', a.url); } });
}
const coming = () => [...plan([...rows.OKX, ...rows.Bybit], [...told, ...hand], Date.now()).values()].sort((a, b) => a.end - b.end); let hand = []; try { hand = byHand(); } catch (e) { fault('手工时间表', e); }

function start(e) {
  const k = B.key(e), file = F(k + '.jsonl'), old = lines(file); if (old.length && old[0].kind === 'event') e = old[0]; const m = B.run(e), h = { e, m, line: k, bytes: 0, indexAt: 0, asked: 0, fundAt: 0, state: 'record', put }; active.set(k, h); if (!old.length) append(file, { kind: 'event', ...e }); else { append(file, { kind: 'gap', t: Date.now() }); for (const x of old.slice(1)) m.push(x); m.push({ kind: 'gap', t: Date.now() }); }
  function put(x) { if (h.state !== 'record') return; x.t = Math.max(x.t, m.last()); m.push(x); if (x.kind === 'index') h.indexAt = Date.now(); const s = J(x) + '\n'; h.bytes += s.length; if (h.bytes > 2e8 && x.kind === 'book') return; try { fs.appendFileSync(file, s); } catch (err) { fault('文件', err); } }
  h.r = reader(e, put); connect(k, k, { ...h.r, url: at(h.r.url), handle: (q, ws) => h.r.handle(q, ws), most: 5000, stale: 45000 }); log('records', k);
}
// The index is pushed when it changes; if it has not for a while the exchange is asked, and an answer that it is the same counts as well.
// Bybit was not asked before 30 December 2026: quiet contracts (KASPERP, RESOLVPERP) then missed 9 and 6 of their 30 minutes.
async function look(h) {
  const now = Date.now(), e = h.e; h.r.late();
  if (e.venue === 'Bybit') { if (now - h.indexAt > 3000 && now - h.asked > 3000) { h.asked = now; await tried('Bybit 指数', async () => { const q = await get(BYBIT + 'market/tickers?category=linear&symbol=' + e.id), x = q.result.list[0]; if (x?.symbol === e.id && +x.indexPrice > 0) h.put({ kind: 'index', t: Date.now(), ts: +q.time || now, p: +x.indexPrice, asked: 1 }); }); } return; }
  if (now - h.indexAt > 3000 && now - h.asked > 3000) { h.asked = now; await tried('OKX 指数', async () => { const x = (await get(OKX + 'market/index-tickers?instId=' + e.index)).data[0]; if (x?.instId === e.index) h.put({ kind: 'index', t: Date.now(), ts: +x.ts, p: +x.idxPx, asked: 1 }); }); }
  if (now - h.fundAt > TUNE.fund) { h.fundAt = now; await tried('OKX 费率', async () => { const x = (await get(OKX + 'public/funding-rate?instId=' + e.id)).data[0]; h.put({ kind: 'fund', t: Date.now(), r: x.fundingRate ? +x.fundingRate : null, at: +x.fundingTime }); }); }
}
async function finish(k, h) {
  if (asked[h.e.venue] < h.e.end + TUNE.after) { await list(); if (asked[h.e.venue] < h.e.end) { h.next = Date.now() + MIN; return; } } const x = rows[h.e.venue].find(a => a.id === h.e.id), still = !!x?.live, r = { ...h.m.result(), by: h.e.by, still, at: Date.now() }; if (still && Date.now() < h.e.end + 10 * MIN && x.end === h.e.end) { h.next = Date.now() + MIN; return; } // the list may be a little late
  append(F('results.jsonl'), r); results.push(r); done.add(k); active.delete(k); log(k, still ? 'was not the end' : r.net != null ? 'net ' + r.net.toFixed(2) : r.miss || (r.signal ? '' : 'no signal'));
  await tried('压缩', async () => { const f = F(k + '.jsonl'); await pipeline(fs.createReadStream(f), zlib.createGzip({ level: 9 }), fs.createWriteStream(f + '.gz.new')); fs.renameSync(f + '.gz.new', f + '.gz'); fs.unlinkSync(f); });
}
let busy = false; setInterval(() => { for (const h of active.values()) if (h.state === 'record') { if (Date.now() >= h.e.end) { h.put({ kind: 'end', t: Date.now() }); h.state = 'over'; h.next = Date.now() + TUNE.after; const l = links.get(h.line); if (l) drop(l); } else look(h); } }, 100);
setInterval(async () => { if (busy) return; busy = true; try { for (const [k, h] of active) if (h.state === 'over' && Date.now() >= h.next) await tried('收尾', () => finish(k, h)); for (const e of coming()) { const k = B.key(e); if (!active.has(k) && !done.has(k) && Date.now() >= e.end - e.minutes * MIN - TUNE.before) await tried('录制', async () => start(e)); } } finally { busy = false; } }, 1000);
// One whose end came while this program was off
function leftOver() { for (const f of fs.readdirSync(DIR)) if (f.endsWith('.jsonl') && f !== 'results.jsonl') { const l = lines(F(f)), e = l[0]; if (e?.kind !== 'event' || e.end > Date.now() || done.has(B.key(e))) continue; const m = B.run(e); for (const x of l.slice(1)) m.push(x); m.push({ kind: 'gap', t: Date.now() }); active.set(B.key(e), { e, m, state: 'over', next: 0 }); } }
const total = v => { const l = results.filter(r => r.venue === v && !r.still), f = l.filter(r => r.net != null); return { events: l.length, signals: l.filter(r => r.signal).length, trades: f.length, won: f.filter(r => r.net > 0).length, net: +f.reduce((s, r) => s + r.net, 0).toFixed(2) }; };
setInterval(() => say({ status: { mb: Math.round(process.memoryUsage().rss / 1048576), v: B.RV, lists: [rows.OKX.length, rows.Bybit.length], notices: Object.fromEntries(seen), next: coming().slice(0, 8).map(e => [e.venue, e.id, new Date(e.end).toISOString().slice(0, 16), e.by]), now: [...active.values()].map(h => { const r = h.m.result(); return { id: h.e.id, end: h.e.end, state: h.state, missing: r.missing, gaps: r.gaps, trades: r.trades, worst: r.worst, signal: !!r.signal, fill: !!r.fill, mb: +(h.bytes / 1e6 || 0).toFixed(1) }; }), OKX: total('OKX'), Bybit: total('Bybit'), last: results.slice(-3).map(({ key, by, still, missing, worst, miss, settle, net }) => ({ key, by, still, missing, worst, miss, settle, net })), faults } }), 5000);
(async () => { leftOver(); await list(); news(); setInterval(list, TUNE.list); setInterval(news, TUNE.news); })();
for (const s of ['SIGTERM', 'SIGINT', 'disconnect']) process.on(s, () => process.exit(0)); process.on('unhandledRejection', e => log('unhandled', e));
