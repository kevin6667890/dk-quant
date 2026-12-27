'use strict';
// The arbitrage simulation as a program of its own, started by arb.cjs: asks the exchanges, feeds arb-engine.cjs, writes its files. If
// it ends, nothing else does. Paper only: no keys, no orders. To the parent: { view }, { curve }, { status }. From it: { watching }, { curve: 1 }.
// Files in DK_ARB: state.json (open positions and accounts), trades.jsonl (one line per finished trade), curve.jsonl (every 5 minutes).
const fs = require('fs'), path = require('path'), os = require('os'), DIR = process.env.DK_ARB, F = n => path.join(DIR, n), J = JSON.stringify, MIN = 60000, SCAN = 6000;
fs.mkdirSync(DIR, { recursive: true }); const say = q => { if (process.connected) process.send(q, () => { }); }, log = (...a) => say({ log: a.map(x => x?.message || String(x)).join(' ') }), sleep = ms => new Promise(ok => setTimeout(ok, ms));
const { links, connect, drop } = require('./link.cjs')({ dropped() { } }), faults = {}, events = []; let watching = false, lastEvent = 0;

// Every question goes through here: a host that says "too much" is left alone for a while. Binance counts for the whole address, and the
// quotes of the board come over the same one, so this program stops asking long before the limit (2,400 a minute).
const hosts = new Map(); let asked = 0, bytes = 0;
async function get(url) { // "too much" (429) is about one kind of question, a refusal (418, 403) about all of them
  const U = new URL(url), h = U.host, part = h + U.pathname.split('/').slice(0, 6).join('/'), o = hosts.get(h) || { until: 0, weight: 0, at: 0 }, own = hosts.get(part) || { until: 0 }; hosts.set(h, o); hosts.set(part, own); if (Date.now() < own.until) throw Error(h + ' 这类问题休息中'); if (Date.now() < o.until) throw Error(h + ' 休息中'); if (o.weight > 1400 && Date.now() - o.at < 45000) throw Error(h + ' 问得太多，先等等'); asked++;
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'dk-quant' } }), w = +r.headers.get('x-mbx-used-weight-1m'); if (w) { o.weight = w; o.at = Date.now(); }
  if (r.status === 429 || r.status === 418 || r.status === 403) { (r.status === 429 && !w ? own : o).until = Date.now() + Math.max(+r.headers.get('retry-after') * 1000 || 0, r.status === 429 ? MIN : 10 * MIN); throw Error(h + ' HTTP ' + r.status); } if (!r.ok) throw Error(h + ' HTTP ' + r.status);
  const t = await r.text(); bytes += t.length; return JSON.parse(t);
}
let E; const V = require('./arb-venues.cjs')({ get, connect, drop, log, ws: process.env.DK_ARB_WS ? JSON.parse(process.env.DK_ARB_WS) : {}, book: (v, c, b, a, t) => { if (E.levels(v, c, b, a, t, Date.now())) { E.touch(c, v); if (c === PULSE) lag[v] = Date.now() - t; } } }), lag = {};
E = require('./arb-engine.cjs')({ names: V.NAMES, fee: V.FEE, spec: (v, c) => V.spec[v].get(c), alive: v => Date.now() - V.lastBook(v) < 5000, log, trade: t => { fs.appendFile(F('trades.jsonl'), J(t) + '\n', e => { if (e) fault('文件', e); }); dirty = true; }, event: t => { events.push([Date.now(), t]); if (events.length > 60) events.shift(); dirty = true; lastEvent = Date.now(); } });
const fault = (k, e) => { faults[k] = { t: Date.now(), n: (faults[k]?.n || 0) + 1, s: String(e?.message || e).slice(0, 120) }; }, tried = async (k, f) => { try { const r = await f(); if (faults[k]) faults[k].ok = Date.now(); return r; } catch (e) { fault(k, e); } };
let dirty = false; const lines = f => { try { return fs.readFileSync(F(f), 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };
function save() { try { fs.writeFileSync(F('state.new'), J({ ...E.save(), events })); fs.renameSync(F('state.new'), F('state.json')); dirty = false; } catch (e) { fault('文件', e); } }
{ let s = null; try { s = JSON.parse(fs.readFileSync(F('state.json'), 'utf8')); } catch { /* the first time */ } events.push(...s?.events || []); E.load(s, lines('trades.jsonl').slice(-400), lines('curve.jsonl').slice(-2500)); }

// ---- Asking, each at its own pace; a fault of one exchange never stops the others ----
const quoteAt = {}, every = (ms, f, first = 0) => { const go = async () => { await f().catch(e => fault('程序', e)); setTimeout(go, ms).unref?.(); }; setTimeout(go, first); };
async function market() { const t = Date.now(); await Promise.all(V.NAMES.map(v => tried(v + ' 报价', async () => { if (!V.spec[v].size) return; const l = await V.quotes(v); E.quote(v, l, t); quoteAt[v] = Date.now(); }))); E.scan(Date.now()); books(); }
const PULSE = 'LTC'; function books() { for (const v of V.NAMES) if (V.spec[v].size) V.books(v, new Set([...E.watch(v), PULSE])); } // one coin that is always traded, but not too much: it shows that a line is alive
async function specs() { for (const v of V.NAMES) await tried(v + ' 合约', () => V.specs(v)); }
async function rates(l = V.NAMES) { await Promise.all(l.map(v => tried(v + ' 费率', async () => { if (V.spec[v].size) E.funding(v, await V.funding(v)); }))); }
// The complete lists are many megabytes, so they come every ten minutes; the coins that are looked at are asked one by one in between.
async function chains() { for (const v of V.CHAINS) { await tried(v + ' 充提', async () => E.chain(v, (await V.chains(v)).filter(([c]) => V.NAMES.some(x => V.spec[x].has(c))), Date.now())); await sleep(3000); } }
async function chainsOf(l) { for (const c of l) for (const v of ['Gate', 'Bitget']) if (E.told(v, c)) { await tried(v + ' 充提', async () => E.chain(v, await V.chains(v, c), Date.now())); await sleep(v === 'Bitget' ? 450 : 100); } } // Bitget answers three of these a second
const queue = new Map(); let running = 0; // prices of 30 days and settled funding: a few at a time
function more() { const w = E.wants(); for (const [v, c] of w.hist) add('h|' + v + '|' + c, async () => { const [h, f] = [await V.candles(v, c, 1, 80), await V.candles(v, c, 4, 185)]; E.history(v, c, h, f, Date.now()); }); for (const [v, c] of w.settled) add('s|' + v + '|' + c, async () => { const l = await V.settled(v, c, Date.now() - 9 * 60 * MIN); E.rates(v, c, l, Date.now()); }); }
const failed = new Map(); function add(k, f) { if (queue.has(k) || queue.size > 160 || (failed.get(k) || 0) > Date.now()) return; queue.set(k, f); work(); }
async function work() { if (running >= 4) return; for (const [k, f] of queue) { if (f.on) continue; f.on = true; running++; try { await f(); failed.delete(k); } catch (e) { failed.set(k, Date.now() + 5 * MIN); fault(k.split('|')[1] + ' 历史', e); } queue.delete(k); running--; await sleep(80); setImmediate(work); return; } }
// What was settled while positions were open: soon after every full hour and again later, since the exchanges list it a little late.
const asks = [40, 100, 200, 420]; let hour = 0, step = 0;
async function settle(all) { const now = Date.now(), h = Math.floor(now / 3600000), s = (now % 3600000) / 1000; if (h !== hour) { hour = h; step = 0; } const late = E.due(now).l.length && [...E.view(now).wait].some(p => now - p.t1 > 3 * MIN); if (!all && !late && !(step < asks.length && s >= asks[step])) return; if (!late) while (step < asks.length && s >= asks[step]) step++; for (const [v, c, from] of E.due(now).l) { await tried(v + ' 结算', async () => { E.settle(v, c, await V.settled(v, c, from), Date.now()); dirty = true; }); await sleep(60); } }

(async () => {
  await specs(); await rates(); await tried('Binance 成交额', async () => E.volumes('Binance', await V.volumes('Binance'))); await market(); await tried('Binance 成交额', async () => E.volumes('Binance', await V.volumes('Binance'))); E.scan(Date.now()); await settle(true); log('arbitrage simulation runs:', V.NAMES.map(v => v + ' ' + V.spec[v].size).join(', '));
  every(SCAN, market, SCAN); every(30000, () => rates(['Binance', 'OKX', 'Bitget']), 30000); every(3 * MIN, () => rates(['Gate']), 20000); every(60 * MIN, specs, 60 * MIN); every(5 * MIN, () => tried('Binance 成交额', async () => E.volumes('Binance', await V.volumes('Binance'))), 5 * MIN); every(10 * MIN, chains, 1000); every(MIN, () => chainsOf(E.watch().filter(c => !E.wants().chains.includes(c))), 30000); every(2000, async () => more(), 500); every(15000, () => settle(false), 15000);
  every(10000, () => chainsOf(E.wants().chains), 10000); // coins that are shut and looked at: every ten seconds
  setInterval(() => { const t = Date.now(); late = Math.max(late, t - tick - 50); tick = t; try { E.step(t); } catch (e) { fault('程序', e); } }, 50);
  setInterval(() => { if (watching) say({ view: view() }); }, 2000); setInterval(() => { const p = E.point(Date.now()); fs.appendFile(F('curve.jsonl'), J(p) + '\n', () => { }); if (watching) say({ curve: E.curve() }); }, 5 * MIN);
})().catch(e => { log('arbitrage simulation could not start', e); process.exit(1); });
let late = 0, tick = Date.now(), cpu = process.cpuUsage(), cpuAt = Date.now(), load = 0; setInterval(() => { const c = process.cpuUsage(cpu), t = Date.now(); load = (c.user + c.system) / 10 / (t - cpuAt); cpu = process.cpuUsage(); cpuAt = t; }, 10000);
function health() { const now = Date.now(); return { venues: Object.fromEntries(V.NAMES.map(v => { const l = links.get('arb:' + v), bad = Object.entries(faults).filter(([k, f]) => k.startsWith(v + ' ') && !(f.ok > f.t) && now - f.t < 5 * MIN).map(([k, f]) => k.slice(v.length + 1) + '：' + f.s); return [v, { coins: V.spec[v].size, quote: quoteAt[v] ? Math.round((now - quoteAt[v]) / 1000) : null, books: V.want(v).size, live: l?.state === '已连接' && now - V.lastBook(v) < 5000, lag: lag[v] ?? null, bad: bad[0] || '' }]; })), mb: Math.round(process.memoryUsage().rss / 1048576), cpu: Math.round(load * 10) / 10, late }; }
const view = () => ({ ...E.view(Date.now()), events: events.slice(-14).reverse(), health: health() });
setInterval(() => { const m = process.memoryUsage(), mb = Math.round(m.rss / 1048576), w = view(); say({ status: { ...health(), heap: Math.round(m.heapUsed / 1048576), asked, gb: Math.round(bytes / 1e7) / 100, weight: hosts.get('fapi.binance.com')?.weight || 0, freeMB: Math.round(os.freemem() / 1048576), totalMB: Math.round(os.totalmem() / 1048576), machine: os.loadavg().map(x => Math.round(x * 100) / 100), since: w.since, coins: w.coins, watch: E.watch(), signals: w.signals, missed: w.missed, single: w.single, rules: w.rules.map(r => [r.k, r.all, r.net, r.open, r.n, r.win]), pos: w.pos.map(p => [p.r, p.c, p.a, p.b, p.usd, p.pct]), opp: w.opp.slice(0, 8).map(o => [o.r, o.c, o.a, o.b, o.gap, o.dev, o.day, o.net, o.why]), counts: E.counts(), faults: Object.fromEntries(Object.entries(faults).slice(-12)), queue: queue.size } }); late = 0; if (mb > 190) end('memory ' + mb); }, 10000);
setInterval(save, 10000); let saved = 0; setInterval(() => { if (dirty && Date.now() - saved > 1000) { saved = Date.now(); save(); } }, 1000);
process.on('message', q => { if ('watching' in q) { watching = q.watching; if (watching) say({ view: view(), curve: E.curve() }); } });
function end(why) { log('arbitrage simulation stops:', why); save(); setTimeout(() => process.exit(0), 100); }
process.on('disconnect', () => { save(); process.exit(0); }); for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { save(); process.exit(0); }); process.on('unhandledRejection', e => fault('程序', e));
