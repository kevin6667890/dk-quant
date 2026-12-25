'use strict';
// Hyperliquid's accounts for the "账户" tab: who made and who lost most, and who was liquidated in the last day. All of it is public.
// The exchange's own leaderboard (a 40 MB file, read in pieces by a child: node traders.cjs read) only names the candidates: its
// profit counts spot, vaults and staking too, 4 of its first 15 had earned next to nothing with contracts. So each candidate's
// portfolio is asked (20 points, one every 12 s out of the budget for orders) and the lists are made of perpDay, perpWeek, perpMonth.
// Everything about a single account is asked by the page itself, straight from the exchange. State: traders.json, big/<UTC hour>.json
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { baseOf } = require('./whales.cjs');
const FILE = process.env.HL_BOARD || 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', MIN = 60000, HOUR = 60 * MIN, EVERY = 3 * HOUR, WINDOWS = ['day', 'week', 'month'], TAKE = { month: 50, week: 40, day: 40 }, SHOW = 30;

async function read(url) { // the candidates, the month first
  const r = await fetch(url, { signal: AbortSignal.timeout(180000) }); if (!r.ok) throw Error('HTTP ' + r.status); const at = Date.parse(r.headers.get('last-modified')) || Date.now(), top = {}; for (const w of WINDOWS) top[w] = [[], []];
  const re = /"ethAddress":\s*"(0x[0-9a-fA-F]{40})",\s*"accountValue":\s*"([\d.]+)",\s*"windowPerformances":\s*\[(.*?)\]\],/g, one = /"(day|week|month)",\s*\{"pnl":\s*"(-?[\d.eE+-]+)",\s*"roi":\s*"[^"]*",\s*"vlm":\s*"([\d.eE+-]+)"/g, text = new TextDecoder(); let rest = '', n = 0, active = 0;
  const keep = (l, x, max) => { if (l.length >= max && x[1] <= l.at(-1)[1]) return; l.push(x); l.sort((a, b) => b[1] - a[1]); if (l.length > max) l.pop(); };
  for await (const part of r.body) {
    rest += text.decode(part, { stream: true }).replace(/\s+/g, ''); let m, end = 0; re.lastIndex = 0;
    while ((m = re.exec(rest))) { end = re.lastIndex; n++; let k; one.lastIndex = 0; while ((k = one.exec(m[3]))) { const pnl = +k[2]; if (!(+k[3] > 0)) continue; if (k[1] === 'month') active++; keep(top[k[1]][pnl > 0 ? 0 : 1], [m[1].toLowerCase(), Math.abs(pnl)], TAKE[k[1]]); } }
    rest = end ? rest.slice(end) : rest.length > 1e6 ? rest.slice(-1e5) : rest;
  }
  if (n < 1000) throw Error('leaderboard unreadable'); const list = new Set(); for (const w of ['month', 'week', 'day']) for (let i = 0; i < TAKE[w]; i++) for (const s of [0, 1]) if (top[w][s][i]) list.add(top[w][s][i][0]);
  return { at, n, active, list: [...list] };
}
// What a portfolio says about contracts: per window [profit, deepest fall from a high as a share, volume, return as a share].
// The curve has a point every few minutes to hours, so the real fall can have been deeper. Null: worth too little to say.
function measure(p) {
  const m = Object.fromEntries(p), o = {}; let value = 0;
  for (const w of WINDOWS) {
    const q = m['perp' + w[0].toUpperCase() + w.slice(1)], all = m[w]; if (!q?.pnlHistory?.length) { o[w] = null; continue; } const l = q.pnlHistory.map(x => +x[1]), v = (all?.accountValueHistory || []).map(x => [x[0], +x[1]]); value = v.at(-1)?.[1] ?? value;
    // Piece by piece, so that money paid in or taken out is neither a gain nor a fall: each step's profit against what worked in it.
    let index = 1, high = 1, fall = 0, known = false, before = null; q.pnlHistory.forEach(([t, x], i) => { x = +x; const worth = v[i]?.[0] === t ? v[i][1] : v.filter(y => y[0] <= t).at(-1)?.[1] ?? v[0]?.[1] ?? 0; if (before) { const d = x - before[0], base = Math.max(before[1], worth - d); if (base >= 100) { known = true; index *= Math.max(0, 1 + d / base); high = Math.max(high, index); fall = Math.max(fall, 1 - index / high); } } before = [x, worth]; });
    o[w] = [Math.round(l.at(-1) - l[0]), known ? +fall.toFixed(4) : null, Math.round(+q.vlm || 0), known ? +(index - 1).toFixed(4) : null];
  }
  return { v: Math.round(value), ...o };
}
module.exports = function createTraders(api) { // api: { dir, log, ask(body) -> answer, when there is room, holding(user), knows live() -> recognised liquidations, url }
  const { dir, log } = api, got = new Map(), big = new Map(), stat = { asked: 0, failed: 0, issue: '' }; let board = null, todo = [], reading = false, readAt = 0, child = null;
  const file = path.join(dir, 'traders.json'), bigDir = path.join(dir, 'big'), hourFile = t => path.join(bigDir, new Date(t).toISOString().slice(0, 13) + '.json');
  const fail = e => { if (stat.issue !== e.message) log('Hyperliquid traders:', e.message); stat.issue = e.message; stat.failed++; };
  function save() { try { fs.writeFileSync(file + '.new', JSON.stringify({ board, got: [...got] })); fs.renameSync(file + '.new', file); } catch (e) { fail(e); } }
  function refresh() {
    if (reading || Date.now() - readAt < EVERY) return; reading = true; let out = '', err = '';
    child = spawn('nice', ['-n', '19', process.execPath, '--max-old-space-size=160', __filename, 'read', api.url || FILE], { stdio: ['ignore', 'pipe', 'pipe'] }); const stop = setTimeout(() => child?.kill('SIGKILL'), 5 * MIN);
    child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err = (err + b).slice(-300); }); child.on('error', fail);
    child.on('close', c => { clearTimeout(stop); child = null; reading = false; try { if (c !== 0) throw Error(err.trim().split('\n').at(-1) || 'reader stopped'); board = JSON.parse(out); readAt = Date.now(); todo = board.list.slice(); for (const u of got.keys()) if (!todo.includes(u)) got.delete(u); stat.issue = ''; } catch (e) { readAt = Date.now() - EVERY + 10 * MIN; fail(e); } });
  }
  let busy = false; async function next() { if (busy || !todo.length) return; busy = true; const u = todo.shift(); try { got.set(u, { at: Date.now(), ...measure(await api.ask({ type: 'portfolio', user: u })) }); stat.asked++; if (!todo.length || stat.asked % 20 === 0) save(); } catch (e) { fail(e); } busy = false; }
  // --- liquidations with their account (hlread.cjs): [time, last fill, coin, side, dollars, quantity, account, fills, dollars of each, money lost] ---
  function hour(t, l) { const s = l.map(x => [x[0], x[2], x[3], x[4], x[5], x[6], x[9] ?? null]); big.set(t, s); try { fs.writeFileSync(hourFile(t), JSON.stringify(s)); } catch (e) { fail(e); } for (const k of big.keys()) if (k < Date.now() - 8 * 24 * HOUR) { big.delete(k); try { fs.unlinkSync(hourFile(k)); } catch { /* gone already */ } } }
  const rows = from => { const l = []; for (const [t, x] of big) if (t + HOUR > from) l.push(...x.filter(y => y[0] >= from)); for (const x of api.live()) if (x.u && x.t >= from && !big.has(Math.floor(x.t / HOUR) * HOUR)) l.push([x.t, x.symbol, x.side, Math.round(x.amount), x.qty, x.u.split('@')[0], x.lost ?? null]); return l.sort((a, b) => a[0] - b[0]); };
  // One account loses a large position in several steps: within half an hour they count as one. The most money lost first: a large
  // position with a high leverage can be a small loss. Not known (null, files read before program 51): last, by size.
  function busts(from) { const open = new Map(), out = []; for (const [t, c, s, usd, , u, lost = null] of rows(from)) { const k = u + c + s, o = open.get(k); if (o && t - o[1] < 30 * MIN) { o[1] = t; o[4] += usd; o[6]++; o[7] = o[7] === null || lost === null ? null : o[7] + lost; } else { const x = [t, t, c, s, usd, u, 1, lost]; open.set(k, x); out.push(x); } } return out.sort((a, b) => (b[7] ?? b[4] / 1e9 - 1e9) - (a[7] ?? a[4] / 1e9 - 1e9)).slice(0, 40); }
  function list(w, lose) {
    const l = []; for (const [u, x] of got) { const q = x[w]; if (!q || !q[2] || (lose ? q[0] >= 0 : q[0] <= 0)) continue; l.push([u, x.v, q[0], q[1], q[2], q[3], ...(api.holding(u) || [])]); }
    return l.sort((a, b) => lose ? a[2] - b[2] : b[2] - a[2]).slice(0, SHOW);
  }
  // Whose liquidation a line of the board is. The lines and these rows come from the same count, so the same time to the millisecond, coin,
  // side and amount is that one. A line taken from the live list has another time than the file that replaced it: then only if one single
  // account fits, within two minutes and 3%. Two accounts that fit equally well: nobody is named (many), rather than the wrong one.
  function near(q) {
    const same = x => !q.c || x[1] === q.c || x[1].split(':').at(-1) === q.c || baseOf(x[1]) === q.c, l = rows(q.t - 2 * MIN).filter(x => x[0] <= q.t + 2 * MIN && same(x) && (!q.s || x[2] === q.s)), off = x => Math.abs(x[3] - q.usd);
    for (const fit of [x => x[0] === q.t && off(x) <= 1, x => off(x) <= q.usd * .03]) { const m = l.filter(fit), who = new Set(m.map(x => x[5])); if (who.size > 1) return { many: true }; if (m.length) return { x: m.sort((a, b) => off(a) - off(b) || Math.abs(a[0] - q.t) - Math.abs(b[0] - q.t))[0] }; }
    return { x: null };
  }
  return {
    refresh, next, hour, want: t => !big.has(t) || t > Date.now() - 26 * HOUR && big.get(t).some(x => x.length < 7),
    prepare() { try { fs.mkdirSync(bigDir, { recursive: true }); for (const f of fs.readdirSync(bigDir)) { const t = Date.parse(f.slice(0, 13) + ':00:00Z'); if (f.endsWith('.json') && t > 0) try { big.set(t, JSON.parse(fs.readFileSync(path.join(bigDir, f), 'utf8'))); } catch { /* read again */ } } } catch (e) { fail(e); } try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); board = d.board; for (const [u, x] of d.got) got.set(u, x); readAt = board?.at ? Math.max(...[...got.values()].map(x => x.at), 0) : 0; todo = (board?.list || []).filter(u => !got.has(u)); if (todo.length) readAt = Date.now(); } catch { /* the first time */ } },
    start() { setTimeout(refresh, 20000); setInterval(refresh, MIN); setInterval(next, 12000); }, stop() { child?.kill('SIGKILL'); save(); },
    message(ws, q) {
      if (q.op !== 'traders') return false; const say = o => { if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(JSON.stringify({ k: 'traders', ...o })); return true; };
      if (q.a === 'list') { const w = WINDOWS.includes(q.w) ? q.w : 'month', lose = !!q.lose; return say({ a: 'list', w, lose, at: Math.min(...[...got.values()].map(x => x.at), Date.now()), done: got.size, all: board?.list.length || 0, active: board?.active || 0, n: board?.n || 0, x: list(w, lose) }); }
      if (q.a === 'busts') return say({ a: 'busts', upto: big.size ? Math.max(...big.keys()) + HOUR : null, x: busts(Date.now() - 24 * HOUR) });
      if (q.a === 'who' && q.t > 0 && q.usd > 0) return say({ a: 'who', i: +q.i || 0, x: null, ...near({ t: +q.t, usd: +q.usd, c: typeof q.c === 'string' ? q.c.slice(0, 30) : '', s: q.long === 1 ? 'SELL' : q.long === 0 ? 'BUY' : '' }) }); return true;
    },
    status: () => ({ ...stat, accounts: got.size, waiting: todo.length, board: board && { at: new Date(board.at).toISOString(), n: board.n, active: board.active }, hours: big.size }),
  };
};
Object.assign(module.exports, { read, measure });
if (require.main === module && process.argv[2] === 'read') { try { fs.writeFileSync('/proc/self/oom_score_adj', '900'); } catch { /* only to be the first to go */ } read(process.argv[3] || FILE).then(x => { process.stdout.write(JSON.stringify(x)); }).catch(e => { console.error(e.message); process.exit(1); }); }
