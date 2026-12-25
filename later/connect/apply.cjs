'use strict';
// Puts the watcher, paper copying and the notifications into a copy of this repository:  node later/connect/apply.cjs FOLDER
// FOLDER is the root of the copy (for the real thing: "." after he has said yes). Every place is looked for by its words; one that is not
// there exactly once stops everything before anything is written. Afterwards: sh tools/server-tests.sh, raise VERSION, HANDOFF, CHANGELOG.
const fs = require('fs'), path = require('path'), to = path.resolve(process.argv[2] || ''), here = path.join(__dirname, '..'); if (!process.argv[2] || !fs.existsSync(path.join(to, 'server/liq.cjs'))) { console.error('which folder?'); process.exit(2); }
const E = {
  'server/liq.cjs': [
    ["const counts = () => ({", "const follow = require('./follow.cjs')({ connect, drop: k => { const r = links.get(k); if (r) drop(r); }, log, dir: path.join(path.dirname(FILE), 'follow'), tell: push.tell, clients: () => wss.clients, sendTo: (c, text) => { if (c.readyState === 1) c.send(text); },\n  ask: async b => { const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J(b), signal: AbortSignal.timeout(10000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); } });\nconst counts = () => ({"],
    ["if (home.message(ws, q) ||", "if (follow.message(ws, q) || home.message(ws, q) ||"],
    ["traders.stop(); whales.stop();", "traders.stop(); follow.stop(); whales.stop();"],
    ["path.join(__dirname, 'traders.cjs')]", "path.join(__dirname, 'traders.cjs'), path.join(__dirname, 'follow.cjs'), path.join(__dirname, 'watch.cjs'), path.join(__dirname, 'live.cjs'), path.join(__dirname, 'engine.cjs')]"],
    ["return { ok: true, version: VERSION,", "return { ok: true, version: VERSION, follow: follow.status(),"],
  ],
  'server/push.cjs': [["  // ---- Settings from the phone ----", "  // What a watched account did (follow.cjs), to every phone that is not in its quiet hours.\n  function note(title, body, tag) { for (const u of S.subs) if (!silent(u.set)) send(u, { title, body, tag }); }\n\n  // ---- Settings from the phone ----"], ["return { trade, liq, message,", "return { trade, liq, message, tell: note,"]],
  'server/update.sh': [["mem lag traders;", "mem lag traders follow watch live engine;"]],
  'tools/server-tests.sh': [['sync room quiet"', 'sync room quiet follow watch live engine"']],
};
// The page: "盯" beside "收藏", what they did, the paper account. Left out with --server. He has not seen it yet: show him pictures first.
if (!process.argv.includes('--server')) Object.assign(E, {
  'index.html': [["else if(q.k==='y')window.dkSync?.(q);", "else if(q.k==='y')window.dkSync?.(q);\n  else if(q.k==='w')window.dkFollow?.(q);"]],
  'accounts.js': [
    ["const paint=()=>{if(view.v==='list')", fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8') + "const paint=()=>{if(view.v==='list')"],
    ["${dkFav.has(d.u)?'★ 已收藏':'☆ 收藏'}</button></div>`;", "${dkFav.has(d.u)?'★ 已收藏':'☆ 收藏'}</button>${FW.mine===false&&!FW.users.length&&FW.taken?'':`<button type=\"button\" class=\"ac-f\" data-follow aria-pressed=\"${!!follows(d.u)}\">${follows(d.u)?'盯着':'盯他'}</button>`}</div>`;"],
    [".join('')}</div>`;if(d.error)h+=", ".join('')}</div>`+followed(d.u);if(d.error)h+="],
    ["${want.part==='fav'?favs():winners()}", "${want.part==='fav'?news()+favs():winners()}"],
    [" listed=Date.now();\n const g=++turn,", " listed=Date.now();if(want.part==='fav')tell({a:'get'});\n const g=++turn,"],
    ["open:new Set(),n:25},on=()=>g===turn&&view===d&&box;one();", "open:new Set(),n:25},on=()=>g===turn&&view===d&&box;tell({a:'get'});one();"],
    ["  if('fav' in s){", "  if('follow' in s){setFollow(view.u);return true;}if(s.least){setFollow(view.u,{least:+s.least});return true;}if('paper' in s){setFollow(view.u,{paper:!follows(view.u)?.paper});return true;}\n  if('fav' in s){"],
  ],
});
const F = { 'server/follow.cjs': 'connect/follow.cjs', 'server/watch.cjs': 'watch/watch.cjs', 'server/live.cjs': 'paper/live.cjs', 'server/engine.cjs': 'paper/engine.cjs', 'tools/follow-test.cjs': 'connect/follow-test.cjs', 'tools/watch-test.cjs': 'watch/watch-test.cjs', 'tools/live-test.cjs': 'paper/live-test.cjs', 'tools/engine-test.cjs': 'paper/engine-test.cjs' };
const out = {}; let bad = 0; for (const [f, l] of Object.entries(E)) { let s = fs.readFileSync(path.join(to, f), 'utf8'); for (const [a, b] of l) { const n = s.split(a).length - 1; if (n !== 1) { bad++; console.error(`${f}: found ${n} times: ${a}`); } s = s.replace(a, () => b); } out[f] = s; }
for (const [f, g] of Object.entries(F)) out[f] = fs.readFileSync(path.join(here, g), 'utf8').replace(/require\('\.\/(watch|live|engine|follow)\.cjs'\)/g, (m, n) => f.startsWith('tools/') ? `require('../server/${n}.cjs')` : m).replace(/^.*(WRITTEN AND TESTED, NOT RUNNING|READY, NOT RUNNING).*$/m, l => f.startsWith('server/') ? l.replace(/(WRITTEN AND TESTED, NOT RUNNING|READY, NOT RUNNING)[^\n]*/, 'On the server.') : l);
if (bad) process.exit(1); for (const [f, s] of Object.entries(out)) fs.writeFileSync(path.join(to, f), s); console.log('changed', Object.keys(E).join(', ')); console.log('new', Object.keys(F).join(', '));
