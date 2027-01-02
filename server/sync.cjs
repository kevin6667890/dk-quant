'use strict';
// The same settings on every device of one person: coins, card order, thresholds, intervals and chart switches. No positions, cost
// prices, account keys or names; midnight's net worth (zero) comes encrypted and is not read here. The first device makes a random 256-bit key and keeps it; another one gets it by typing a six
// digit code that works once, for five minutes. On disk a group is known only by the hash of its key.
const fs = require('fs'), crypto = require('crypto');
const FIELDS = ['symbols', 'order', 'move', 'period', 'liqw', 'bookoff', 'marks', 'iv', 'fav', 'zero'], MAX_GROUPS = 500, DAY = 86400000, CODE_MS = 5 * 60000;
// api: { file, log, sendTo }
module.exports = function createSync(api) {
  const J = JSON.stringify, groups = new Map(), codes = new Map(), live = new Map(), stat = { saved: 0, joined: 0 }; let dirty = false, tries = [], made = [];
  try { for (const [id, g] of Object.entries(JSON.parse(fs.readFileSync(api.file, 'utf8')))) groups.set(id, g); } catch { }
  // Accounts the owner asked to have kept, added once and only while there is one group, his. Taken out by him, they stay out.
  let given = 0; if (groups.size === 1) for (const g of groups.values()) for (const u of api.keep || []) { if (g.given?.includes(u)) { given++; continue; } const l = Array.isArray(g.set.fav) ? g.set.fav : []; if (!l.includes(u)) { if (l.length >= 30) { api.log('favourites are full'); continue; } g.set.fav = [u, ...l]; } (g.given ||= []).push(u); given++; dirty = true; }
  const idOf = key => crypto.createHash('sha256').update('dk-sync ' + key).digest('hex'), members = id => live.get(id) || live.set(id, new Set()).get(id);
  function save() { if (!dirty) return; dirty = false; try { fs.writeFileSync(api.file + '.tmp', J(Object.fromEntries(groups)), { mode: 0o600 }); fs.renameSync(api.file + '.tmp', api.file); } catch (e) { api.log('sync not saved', e.message); } }
  setInterval(save, 5000).unref();
  function tidy() { const now = Date.now(); for (const [id, g] of groups) if (now - g.at > (g.n > 1 ? 400 : 60) * DAY) { groups.delete(id); dirty = true; } }
  setInterval(tidy, DAY / 4).unref();
  const often = (l, ms, max) => { const now = Date.now(); while (l.length && now - l[0] > ms) l.shift(); if (l.length >= max) return true; l.push(now); return false; };
  function put(g, set) { const done = {}; if (set && typeof set === 'object') for (const k of FIELDS) if (Object.hasOwn(set, k) && J(set[k]) !== undefined && J(set[k]).length <= (k === 'zero' ? 3600 : 1500)) { g.set[k] = set[k]; done[k] = set[k]; } if (Object.keys(done).length) { g.at = Date.now(); stat.saved++; dirty = true; } return done; }
  function leave(ws) { const id = ws.syncId; if (!id) return; ws.syncId = null; const m = live.get(id); if (m) { m.delete(ws); if (!m.size) live.delete(id); } }
  function enter(ws, id) { leave(ws); ws.syncId = id; members(id).add(ws); }
  function tell(id, from, set) { if (Object.keys(set).length) for (const c of members(id)) if (c !== from) api.sendTo(c, J({ k: 'y', set })); }
  function message(ws, q) {
    if (q.op !== 'sync') return false; const say = o => api.sendTo(ws, J({ k: 'y', ...o }));
    if (often(ws.syncLog ||= [], 60000, 120)) { say({ err: '太频繁了，等一分钟' }); return true; }
    if (q.a === 'hello') { // key: this device's group; set: what was changed here meanwhile; make: start the group if it is unknown
      if (typeof q.key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(q.key)) return true; const id = idOf(q.key); let g = groups.get(id);
      if (!g) { if (!q.make) { say({ gone: true }); return true; } if (groups.size >= MAX_GROUPS || often(made, 3600000, 30)) { say({ err: '服务器现在不接受新的同步，稍后再试' }); return true; } groups.set(id, g = { at: Date.now(), n: 1, set: {} }); dirty = true; }
      enter(ws, id); ws.syncKey = q.key; const done = put(g, q.set); tell(id, ws, done); say({ ok: true, n: g.n, set: g.set, got: Object.keys(done) });
    } else if (q.a === 'join') {
      if (often(tries, 60000, 20) || often(ws.syncTries ||= [], 60000, 6)) { say({ err: '试得太多了，等一分钟再输' }); return true; }
      const c = codes.get(String(q.code)); codes.delete(String(q.code)); const g = c && Date.now() < c.end && groups.get(idOf(c.key)); if (!g) { say({ err: '配对码不对，或者已经过期' }); return true; }
      g.n++; g.at = Date.now(); dirty = true; stat.joined++; enter(ws, idOf(c.key)); ws.syncKey = c.key; say({ ok: true, key: c.key, n: g.n, set: g.set }); for (const m of members(ws.syncId)) if (m !== ws) api.sendTo(m, J({ k: 'y', n: g.n, joined: true }));
    } else {
      if (!ws.syncId) { say({ again: true }); return true; } const g = groups.get(ws.syncId); if (!g) { say({ gone: true }); return true; }
      if (q.a === 'set') { const done = put(g, q.set); tell(ws.syncId, ws, done); say({ got: Object.keys(done) }); }
      else if (q.a === 'code') { const now = Date.now(); for (const [k, c] of codes) if (c.end < now || c.key === ws.syncKey) codes.delete(k); let code; do code = String(crypto.randomInt(1e6)).padStart(6, '0'); while (codes.has(code)); codes.set(code, { key: ws.syncKey, end: now + CODE_MS }); say({ code, ms: CODE_MS }); }
      else if (q.a === 'leave') { g.n = Math.max(1, g.n - 1); dirty = true; const id = ws.syncId; leave(ws); ws.syncKey = null; for (const m of members(id)) api.sendTo(m, J({ k: 'y', n: g.n })); if (!members(id).size) live.delete(id); }
    }
    return true;
  }
  return { message, closed: leave, save, coins: () => [...new Set([...groups.values()].sort((a, b) => b.at - a.at).slice(0, 3).flatMap(g => Object.values(g.set.symbols || {}).filter(x => typeof x === 'string')))], status: () => ({ groups: groups.size, given, online: [...live.values()].reduce((a, m) => a + m.size, 0), ...stat }) };
};
