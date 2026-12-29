'use strict';
// Hyperliquid's accounts, photographed now and then instead of watched (since program 68; he wants the data, not the constant asking).
// A program of its own at the lowest rank, 600 of the 1,200 points a minute that the exchange allows, one question after another.
//   snap/2026-12-29-12-large.jsonl.gz   every 4 h (UTC 0, 4, 12, 16, 20; at 8 the daily one begins with them): accounts last seen with 100,000 dollars or more
//   snap/2026-12-29-all.jsonl.gz        once a day from 8:00 UTC: every account with a position, and in turns up to 6,000 others
//   snap/2026-12-29-orders.jsonl.gz     after it: stops and take profits of accounts that had some, or hold 500,000 dollars or more
// First line { t, kind, n }, then { t, px: { coin: mark price }, oi: { coin: open interest in coins } } at the beginning and at the end, then
// [asked, s] [account, worth of the account, [[coin, size, entry, liquidation price or 0, leverage], ...]], or for orders
// [asked, s] [account, [[coin, B or A, trigger price, size (0: all), type, reduces only 0/1, number], ...]]; last { end, done, failed }.
// Stocks and metals: account@xyz. An interrupted one goes on where it was (.part). The list: snap/accounts.jsonl, at first from
// whales/accounts.jsonl, afterwards from the exchange's leaderboard (once a day) and from its hourly files (messages { seen }).
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline'), { pipeline } = require('stream/promises');
const J = JSON.stringify, MIN = 60000, H = 60 * MIN, BIG = 1e5, RATE = 600, MAX = 60000, OTHERS = 6000, MIN_FREE = 3e9, API = process.env.DK_HYPER_API || 'https://api.hyperliquid.xyz/info', BOARD = process.env.HL_BOARD || 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard';
const whose = k => { const [user, dex] = k.split('@'); return dex ? { user, dex } : { user }; }, day = t => new Date(t).toISOString().slice(0, 10), rest = ms => new Promise(r => setTimeout(r, ms));

// What is to be photographed now, or null. have(name): is it there already.
function due(now, have) {
  const d = day(now), h = new Date(now).getUTCHours(), m = now % H / MIN, slot = Math.floor(h / 4) * 4, late = h > slot || m >= 5; // not on the full hour, when everything else runs as well
  const large = `${d}-${String(slot).padStart(2, '0')}-large`; if (late && slot !== 8 && !have(large)) return [large, 'large'];
  if (h > 8 || h === 8 && m >= 5) { if (!have(d + '-all')) return [d + '-all', 'all']; if (!have(d + '-orders')) return [d + '-orders', 'orders']; } return null;
}
// a: [worth on the leaderboard or of the account, dollars held, has orders 0/1, last asked]
function choose(list, kind) {
  if (kind === 'large') return list.filter(([, a]) => a[1] >= BIG).sort((x, y) => y[1][1] - x[1][1]).map(x => x[0]);
  if (kind === 'orders') return list.filter(([, a]) => a[2] || a[1] >= 5e5).sort((x, y) => y[1][1] - x[1][1]).map(x => x[0]);
  const hold = list.filter(([, a]) => a[1] >= 1000).sort((x, y) => y[1][1] - x[1][1]), others = list.filter(([, a]) => a[1] < 1000).sort((x, y) => x[1][3] - y[1][3] || y[1][0] - x[1][0]).slice(0, OTHERS); return [...hold, ...others].map(x => x[0]);
}
const positions = d => (d.assetPositions || []).map(x => x.position).filter(q => +q.szi).map(q => [q.coin, +q.szi, +q.entryPx, +q.liquidationPx || 0, +q.leverage?.value || 0, +q.positionValue || Math.abs(q.szi * q.entryPx)]);
const triggers = l => l.filter(x => x.isTrigger && +x.triggerPx > 0).map(x => [x.coin, x.side, +x.triggerPx, +x.sz, x.orderType, x.reduceOnly ? 1 : 0, x.oid]);

function create(dir, { say = () => { }, rate = RATE, now = Date.now } = {}) {
  const at = f => path.join(dir, 'snap', f), accounts = new Map(), stat = { doing: null, done: 0, n: 0, failed: 0, last: null, issue: '' }; let stopped = false, next = 0, boardAt = 0;
  const log = (...a) => say({ log: ['snap:', ...a].join(' ') });
  async function lines(f, take) { if (!fs.existsSync(f)) return false; for await (const s of readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity })) { let x; try { x = JSON.parse(s); } catch { continue; } take(x); } return true; }
  async function load() {
    fs.mkdirSync(path.join(dir, 'snap'), { recursive: true }); if (await lines(at('accounts.jsonl'), ([u, ...a]) => accounts.set(u, a))) return;
    await lines(path.join(dir, 'whales', 'accounts.jsonl'), ([u, v, t, , , p, o]) => { let s = 0; for (const c in p) s += Math.abs(p[c][0] * p[c][1]); accounts.set(u, [v || 0, Math.round(s), o ? 1 : 0, t || 0]); }); save();
  }
  function save() { try { let s = ''; const f = fs.openSync(at('accounts.new'), 'w'); for (const [u, a] of accounts) { s += J([u, ...a]) + '\n'; if (s.length > 65536) { fs.writeSync(f, s); s = ''; } } fs.writeSync(f, s); fs.closeSync(f); fs.renameSync(at('accounts.new'), at('accounts.jsonl')); } catch (e) { stat.issue = 'save ' + e.message; } }
  function add(u, v, usd) { u = u.toLowerCase(); const a = accounts.get(u); if (a) { if (v) a[0] = v; if (usd > a[1]) a[1] = usd; } else if (accounts.size < MAX || usd >= BIG) accounts.set(u, [v, usd, 0, 0]); }
  async function ask(body, cost) {
    for (let k = 0; ; k++) {
      const t = Math.max(Date.now(), next); next = t + cost / rate * MIN; if (t > Date.now()) await rest(t - Date.now()); if (stopped) throw Error('stopped');
      try { const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(body), signal: AbortSignal.timeout(12000) }); if (r.status === 429) next = Date.now() + MIN; if (!r.ok) { await r.body?.cancel(); throw Error('HTTP ' + r.status); } return await r.json(); }
      catch (e) { if (stopped || k > 1 || e.message === 'HTTP 422') throw e; await rest(1000 * (k + 1)); }
    }
  }
  async function market() { const px = {}, oi = {}; for (const dex of [undefined, 'xyz']) { const [m, x] = await ask({ type: 'metaAndAssetCtxs', ...(dex ? { dex } : {}) }, 20); m.universe.forEach((a, i) => { if (+x[i]?.markPx > 0) { px[a.name] = +x[i].markPx; oi[a.name] = +x[i].openInterest; } }); } return { t: now(), px, oi }; }
  async function leaderboard() { // 40 MB, read in pieces
    const r = await fetch(BOARD, { signal: AbortSignal.timeout(180000) }); if (!r.ok) throw Error('HTTP ' + r.status); const re = /"ethAddress":\s*"(0x[0-9a-fA-F]{40})",\s*"accountValue":\s*"([\d.]+)"/g, text = new TextDecoder(); let s = '', n = 0;
    for await (const part of r.body) { s += text.decode(part, { stream: true }); let m, end = 0; re.lastIndex = 0; while ((m = re.exec(s))) { end = re.lastIndex; if (+m[2] >= 3000) { add(m[1], +m[2], 0); n++; if (+m[2] >= BIG) add(m[1] + '@xyz', 0, 0); } } s = s.slice(Math.max(end, s.length - 200)); }
    if (!n) throw Error('leaderboard unreadable'); boardAt = Date.now();
  }
  async function photograph(name, kind) {
    const s = await fs.promises.statfs(dir); if (s.bavail * s.bsize < MIN_FREE) throw Error('disk nearly full'); if (kind === 'all' && Date.now() - boardAt > 20 * H) await leaderboard().catch(e => log('leaderboard', e.message));
    const part = at(name + '.part'), had = new Set(); let begun = false; await lines(part, x => { begun = true; if (Array.isArray(x)) had.add(x[1]); }); const list = choose([...accounts], kind).filter(u => !had.has(u)); let out = begun ? '' : J({ t: now(), kind, n: list.length }) + '\n';
    Object.assign(stat, { doing: name, done: had.size, n: list.length + had.size, failed: 0 }); const put = async () => { const x = out; out = ''; if (x) await fs.promises.appendFile(part, x); };
    out += J(await market()) + '\n'; await put(); let i = 0, row = 0;
    const work = async () => { while (i < list.length && !stopped) { const u = list[i++], a = accounts.get(u); try {
      if (kind === 'orders') { const l = triggers(await ask({ type: 'frontendOpenOrders', ...whose(u) }, 20)); if (a) a[2] = l.length ? 1 : 0; out += J([Math.round(now() / 1000), u, l]) + '\n'; }
      else { const d = await ask({ type: 'clearinghouseState', ...whose(u) }, 2), p = positions(d), v = Math.round(+d.marginSummary?.accountValue || 0); if (a) { a[0] = v || a[0]; a[1] = Math.round(p.reduce((n, x) => n + x[5], 0)); a[3] = Date.now(); if (!p.length) a[2] = 0; } out += J([Math.round(now() / 1000), u, v, p.filter(x => x[5] >= 1000).map(x => x.slice(0, 5))]) + '\n'; }
      stat.done++; row = 0; } catch (e) { if (stopped) return; stat.failed++; stat.issue = e.message; if (++row > 30) throw Error('no answers: ' + e.message); } if (out.length > 32768) await put(); } };
    try { await Promise.all([work(), work(), work()]); } finally { await put(); save(); } if (stopped) return;
    await fs.promises.appendFile(part, J(await market()) + '\n' + J({ end: now(), done: stat.done, failed: stat.failed }) + '\n'); await pipeline(fs.createReadStream(part), zlib.createGzip({ level: 9 }), fs.createWriteStream(at(name + '.new'))); await fs.promises.rename(at(name + '.new'), at(name + '.jsonl.gz')); await fs.promises.unlink(part);
    stat.last = { name, done: stat.done, failed: stat.failed, kb: Math.round((await fs.promises.stat(at(name + '.jsonl.gz'))).size / 1024), at: new Date(now()).toISOString() }; stat.doing = null; stat.issue = ''; log(name, stat.done, 'accounts,', stat.failed, 'without an answer,', stat.last.kb, 'KB');
  }
  async function run() {
    await load(); for (const f of fs.readdirSync(path.join(dir, 'snap'))) if (/\.part$/.test(f) && Date.now() - fs.statSync(at(f)).mtimeMs > 6 * H) await finish(f); // the moment has passed: kept as it is
    while (!stopped) { const x = due(now(), n => fs.existsSync(at(n + '.jsonl.gz'))); if (x) try { await photograph(...x); } catch (e) { stat.issue = e.message; if (!stopped) { log(x[0], e.message); await rest(5 * MIN); } } await rest(20000); }
  }
  async function finish(f) { const n = f.slice(0, -5); await pipeline(fs.createReadStream(at(f)), zlib.createGzip({ level: 9 }), fs.createWriteStream(at(n + '.new'))); fs.renameSync(at(n + '.new'), at(n + '.jsonl.gz')); fs.unlinkSync(at(f)); log(n, 'was not finished, kept as it is'); }
  return { run, load, photograph, accounts, seen(l) { for (const [u, dex, v] of l) add(u + (dex ? '@' + dex : ''), 0, Math.round(v)); }, status: () => ({ ...stat, accounts: accounts.size, mb: Math.round(process.memoryUsage().rss / 1048576) }), stop() { stopped = true; save(); } };
}
module.exports = { create, due, choose, positions, triggers };
if (require.main === module) {
  const say = q => { if (process.connected) process.send(q, () => { }); }, s = create(process.env.DK_SNAP, { say }), end = () => { s.stop(); process.exit(0); };
  process.on('message', q => { if (q.seen) s.seen(q.seen); }); process.on('SIGTERM', end); process.on('disconnect', end); process.on('unhandledRejection', e => say({ log: 'snap: ' + (e?.stack || e) })); setInterval(() => say({ status: s.status() }), 10000);
  s.run().catch(e => { say({ log: 'snap: ' + e.stack }); setTimeout(() => process.exit(1), 500); });
}
