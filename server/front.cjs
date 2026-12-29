'use strict';
// What systemd starts (liq.cjs hands over to it): the line to the pages, the order book and the trade tape (flow.cjs). All else - the
// liquidations, the accounts, the files - runs in a second process, liq.cjs itself with DK_BACK=1, whose messages are passed on. In the
// fall of 25 December, 22:55, all of it was one program, and the order book stood in line behind the rest for seconds.
// Since program 67 also the home quotes and candles (quotes.cjs).
// To the other process: { d: status } every 2 s, { p: prices of coins with an alert }, { stall }, { l, a } delays, { drop }, { log }. From it: { port }, { x: trades of the venues it
// reads }, { s: [okx, gate] } contract sizes, { v: { venue: connected }, w: coins with an alert }, { l } asks for the delays.
const stall = require('./stall.cjs')('前台', x => say({ stall: x })); // first: it looks at how long everything below takes
const http = require('http'), path = require('path'), WebSocket = require('ws'), { fork } = require('child_process');
const PORT = +process.env.PORT || 8787, text = x => x instanceof Error ? x.stack || x.message : typeof x === 'string' ? x : JSON.stringify(x);
// The board comes first when the two processors are short: this program runs at 0, the other one at 5, simulations and recorders at 15 (side by side in event.cjs, arb.cjs).
const back = fork(path.join(__dirname, 'liq.cjs'), [], { env: { ...process.env, DK_BACK: '1' }, execPath: 'nice', execArgv: ['-n', '5', process.execPath, ...process.execArgv] }), say = q => { if (back.connected) back.send(q, () => { }); };
let port = 0, ending = false;
const { links, connect, drop, getJSON } = require('./link.cjs')({ dropped: (v, issue) => say({ drop: [v, issue] }) }), okx = new Map(), gate = new Map();
const flow = require('./flow.cjs')({ connect, drop, links, okx, gate, getJSON, log: (...a) => say({ log: a.map(text).join(' ') }), sendTo: pass });
const depth = require('./depth.cjs')({ dir: path.join(process.env.STATE_DIRECTORY || __dirname, 'depth'), books: () => flow.books(), log: (...a) => say({ log: a.map(text).join(' ') }) });
let held = new Set(); // coins with a price alert on a phone (push.cjs)
const quotes = require('./quotes.cjs')({ connect, drop, links, sendTo: pass, clients: () => wss.clients, held: () => held, onTrades: p => say({ p }) });
function pass(c, t) { if (c.readyState === 1) { if (c.bufferedAmount > 2e6) c.terminate(); else c.send(t); } }
back.on('message', q => {
  if (q.x) for (const a of q.x) flow.tap(...a);
  else if (q.port) { port = q.port; server.listen(PORT, '127.0.0.1', () => { flow.start(); if (!process.env.DK_NO_KEEP) depth.start(); }); }
  else if (q.s) for (const [m, l] of [[okx, q.s[0]], [gate, q.s[1]]]) for (const [k, v] of l) m.set(k, v);
  else if (q.v) { held = new Set(q.w); for (const v in q.v) links.set('main:' + v, { key: 'main:' + v, venue: v, state: q.v[v] ? '已连接' : '重连中' }); }
  else if (q.l) say({ l: q.l, a: flow.lags() });
  else if (q.prof) require('./profile.cjs')(q.prof[1]).catch(e => ({ error: e.message })).then(a => say({ l: q.prof[0], a }));
});
back.on('exit', code => { depth.flush(); process.exit(code ?? 1); }); // a new version, or a fault: systemd starts both again
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { if (ending) return; ending = true; back.kill('SIGTERM'); setTimeout(() => process.exit(0), 8000); });
process.on('unhandledRejection', e => say({ log: 'unhandled ' + text(e) }));
process.on('uncaughtExceptionMonitor', e => say({ log: 'order book process: ' + text(e) }));

const server = http.createServer((req, res) => {
  const r = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, a => { res.writeHead(a.statusCode, a.headers); a.pipe(res); });
  r.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); }); res.on('close', () => r.destroy()); req.pipe(r);
});
// The other process decides who may come in (origin, places per address): its line is opened first, the page is let in if that works.
const wss = new WebSocket.Server({
  server, path: '/liq', maxPayload: 4096, perMessageDeflate: { threshold: 256 }, // since program 66: everything but the smallest is packed. In a burst the way across the Pacific takes one more round trip (0.15 s) for every doubling of what has to go; trades became four times smaller, the book three times
  verifyClient: ({ req }, done) => {
    const h = {}; for (const k of ['origin', 'x-forwarded-for']) if (req.headers[k]) h[k] = req.headers[k]; let said = false; const say1 = ok => { if (!said) { said = true; done(ok, 401); } };
    const b = req.dkBack = new WebSocket(`ws://127.0.0.1:${port}/liq`, { headers: h, perMessageDeflate: false }); b.held = []; b.on('message', m => { const t = String(m), c = b.page; if (c) pass(c, t); else b.held.push(t); });
    b.on('open', () => say1(true)); b.on('error', () => say1(false)); b.on('close', () => { say1(false); b.page?.terminate(); });
    req.socket.on('close', () => { if (!b.page) b.terminate(); });
  },
});
wss.on('connection', (ws, req) => {
  const b = req.dkBack; if (b.readyState !== 1) return ws.terminate(); b.page = ws; for (const t of b.held) pass(ws, t); b.held = [];
  ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => { });
  ws.on('message', m => {
    const t = String(m); if (t.includes('"flow"')) { let q; try { q = JSON.parse(t); } catch { return; } if (q?.op === 'flow') { ws.want = [q.s, q.n, q.o]; ws.wantTimer ||= setTimeout(() => { ws.wantTimer = 0; if (ws.readyState === 1) flow.watch(ws, ...ws.want); }, 30); return; } }
    if (t.includes('"home"')) { let q; try { q = JSON.parse(t); } catch { return; } if (q?.op === 'home') { quotes.watch(ws, q.s, q.c); return; } }
    if (b.readyState === 1) b.send(t);
  });
  ws.on('close', () => { flow.watch(ws, null); b.close(); });
});
setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 30000);
let late = 0, tick = Date.now(); setInterval(() => { const now = Date.now(); late = Math.max(late, now - tick - 200); tick = now; }, 200);
setInterval(() => { const l = [...links.values()].filter(r => !r.key.startsWith('main:')); say({ d: { home: quotes.status(), coins: quotes.coins(), status: flow.status(), late, depth: depth.status(), mb: Math.round(process.memoryUsage().rss / 1048576), links: [l.filter(r => r.state === '已连接').length, l.length, l.filter(r => r.state !== '已连接').map(r => r.venue)] } }); }, 2000);
