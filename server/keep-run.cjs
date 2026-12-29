'use strict';
// Data that no exchange gives out afterwards, written down for good; a program of its own, started by event.cjs. Public questions only, no keys.
// Files in DK_KEEP, by UTC day, compressed after it:
//   rates-<day>.jsonl  every five minutes, per exchange: [time ms, venue, 1 all or 0 only what changed, { coin: [funding rate to come in %, UTC time it
//                      is settled, hours between] }]. The first line of a day and of a start holds all.
//   chains-<day>.jsonl every five minutes, per exchange: [time ms, venue, 1 or 0, { coin: { network: 0-3 } }]: 1 deposits work, 2 withdrawals work, 3 both, 0 none;
//                      null: gone from the list. Binance, Gate and Bitget tell it without a key; OKX and Bybit do not.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { pipeline } = require('stream/promises'), DIR = process.env.DK_KEEP, J = JSON.stringify, MIN = 60000, MIN_FREE = 5e9;
const day = t => new Date(t).toISOString().slice(0, 10);
// What is new or different in b; what is no longer there: null
function changes(a, b) { const o = {}; for (const k in b) if (J(a[k]) !== J(b[k])) o[k] = b[k]; for (const k in a) if (!(k in b)) o[k] = null; return o; }
const bit = (d, w) => (d ? 1 : 0) + (w ? 2 : 0), yes = x => x === true || x === 'true';
const CHAINS = {
  Binance: ['https://www.binance.com/bapi/capital/v1/public/capital/getNetworkCoinAll', q => q.data.map(x => [x.coin, (x.networkList || []).map(y => [y.network, bit(y.depositEnable, y.withdrawEnable)])])],
  Gate: ['https://api.gateio.ws/api/v4/spot/currencies', q => q.filter(x => !x.delisted).map(x => [x.currency, (x.chains || []).map(y => [y.name, bit(!y.deposit_disabled, !y.withdraw_disabled)])])],
  Bitget: ['https://api.bitget.com/api/v2/spot/public/coins', q => q.data.map(x => [x.coin, (x.chains || []).map(y => [y.chain, bit(yes(y.rechargeable), yes(y.withdrawable))])])],
};
const chainsOf = (v, q) => { const l = CHAINS[v][1](q); if (l.length < 100) throw Error('only ' + l.length + ' coins'); return Object.fromEntries(l.map(([c, n]) => [c, Object.fromEntries(n)])); };
module.exports = { changes, chainsOf };
if (require.main !== module) return;

fs.mkdirSync(DIR, { recursive: true }); const say = q => { if (process.connected) process.send(q, () => { }); }, log = (...a) => say({ log: ['keep:', ...a].map(x => x?.message || String(x)).join(' ') }), sleep = ms => new Promise(ok => setTimeout(ok, ms));
const faults = {}, tried = async (k, f) => { try { const r = await f(); if (faults[k]) faults[k].ok = Date.now(); return r; } catch (e) { faults[k] = { t: Date.now(), n: (faults[k]?.n || 0) + 1, s: String(e?.message || e).slice(0, 120) }; } };
async function get(url, headers) { const r = await fetch(url, { signal: AbortSignal.timeout(25000), headers: { 'User-Agent': 'Mozilla/5.0 (dk-quant)', ...headers } }); if (!r.ok) throw Error(new URL(url).host + ' HTTP ' + r.status); const q = await r.json(), c = q?.retCode ?? q?.code; if (c != null && +c !== 0) throw Error(new URL(url).host + ' ' + String(q.retMsg || q.msg || c).slice(0, 80)); return q; }
const V = require('./arb-venues.cjs')({ get, log, connect() { }, drop() { }, book() { } }), last = {}, stat = { rates: {}, chains: {}, fileMB: 0, issue: '' }; let full = false;
function put(kind, v, all) {
  const t = Date.now(), k = kind + v, old = last[k], whole = !old || day(old.t) !== day(t), d = whole ? all : changes(old.all, all), n = Object.keys(d).length; if (full) return; if (n || kind === 'rates') fs.appendFileSync(path.join(DIR, `${kind}-${day(t)}.jsonl`), J([t, v, whole ? 1 : 0, d]) + '\n'); last[k] = { t, all }; stat[kind][v] = [t, Object.keys(all).length, whole ? 0 : n];
}
const pct = r => +(r * 100).toPrecision(5);
async function rates() {
  for (const v of V.NAMES) await tried(v + ' 费率', async () => {
    // Gate tells the time of the next settlement only with its contracts, which are read once an hour: once one has passed they are read again, or it would be missing for half an hour.
    if (v === 'Gate' && [...V.spec.Gate.values()].some(x => !(x.next > Date.now()))) await tried('Gate 合约', () => V.specs('Gate'));
    const l = ['Binance', 'OKX'].includes(v) ? await V.funding(v) : (await V.quotes(v)).map(a => [a[0], a[4], a[5], a[6]]), next = v === 'Gate' ? new Map([...V.spec.Gate.values()].map(x => [x.coin, [x.next, x.h]])) : v === 'Bitget' ? new Map((await V.funding(v)).map(a => [a[0], [a[2], a[3]]])) : null, now = Date.now(), o = {};
    for (const [c, r, t, h] of l) { if (r == null || !Number.isFinite(+r)) continue; const m = next?.get(c) || [t, h]; o[c] = [pct(r), m[0] > now ? new Date(m[0]).toISOString().slice(11, 16) : null, m[1] || null]; } if (Object.keys(o).length < 50) throw Error('only ' + Object.keys(o).length); put('rates', v, o);
  });
}
async function chains() { for (const v in CHAINS) { await tried(v + ' 充提', async () => put('chains', v, chainsOf(v, await get(CHAINS[v][0])))); await sleep(3000); } }
async function specs() { for (const v of V.NAMES) await tried(v + ' 合约', () => V.specs(v)); }
async function pack() { await tried('压缩', async () => { const s = await fs.promises.statfs(DIR); full = s.bavail * s.bsize < MIN_FREE; stat.issue = full ? '硬盘快满了，不再存' : ''; let n = 0; for (const f of await fs.promises.readdir(DIR)) { const p = path.join(DIR, f), m = /^\w+-(\d{4}-\d\d-\d\d)\.jsonl$/.exec(f); if (m && m[1] < day(Date.now() - 10 * MIN)) { if (fs.existsSync(p + '.gz')) throw Error(f + '.gz exists already'); await pipeline(fs.createReadStream(p), zlib.createGzip({ level: 9 }), fs.createWriteStream(p + '.gz.new')); await fs.promises.rename(p + '.gz.new', p + '.gz'); await fs.promises.unlink(p); n += (await fs.promises.stat(p + '.gz')).size; } else n += (await fs.promises.stat(p)).size; } stat.fileMB = Math.round(n / 1e5) / 10; }); }
// On minutes 2, 7, 12 ...: the settlements of the full hour are over by then, and the simulation's own questions come at other times.
const every = (f, ms, off) => { const go = () => setTimeout(async () => { await f().catch(() => { }); go(); }, ms - (Date.now() - off) % ms); go(); };
(async () => { await specs(); await rates(); await chains(); await pack(); every(rates, 5 * MIN, 2 * MIN); every(chains, 5 * MIN, 3.5 * MIN); every(specs, 60 * MIN, 31 * MIN); every(pack, 10 * MIN, 4.5 * MIN); })();
setInterval(() => { const m = process.memoryUsage(), mb = Math.round(m.rss / 1048576); say({ status: { mb, heap: Math.round(m.heapUsed / 1048576), ...stat, faults } }); if (mb > 230) { log('stops: memory', mb); process.exit(0); } }, 10000);
for (const s of ['SIGTERM', 'SIGINT', 'disconnect']) process.on(s, () => process.exit(0)); process.on('unhandledRejection', e => log('unhandled', e));
