'use strict';
// Accounts he wants to be told about: puts watch.cjs (what they do), live.cjs (paper copying) and the phones together and answers the
// page (accounts.js, "盯他"). Read-only: addresses, no keys, no orders. The list belongs to one group of synced
// devices: the first that sets one. To begin anew: stop the server, delete the folder follow/ in the state directory.
// A phone does not buzz for every piece: adding to or taking off the same position is told once in ten minutes, or if it is twice as large.
// api: { connect, drop(key), dir, log, tell(title, body, tag) to the phones, sendTo(ws, text), ask(body), clients() for tests: now }
// From the page: { op: 'follow', a: 'get' } or { op: 'follow', a: 'set', users: [{ u, name, least, paper }] } -> { k: 'w', ... }
const fs = require('fs'), path = require('path'), KEEP = 500;
module.exports = function createFollow(api) {
  fs.mkdirSync(api.dir, { recursive: true }); const now = api.now || Date.now, J = JSON.stringify, file = n => path.join(api.dir, n), read = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } }, write = (n, d) => { try { fs.writeFileSync(file(n) + '.new', J(d)); fs.renameSync(file(n) + '.new', file(n)); } catch (e) { stat.issue = e.message; } };
  const stat = { told: 0, held: 0, issue: '' }, own = read('own.json', { id: null, paper: [] }); let steps = read('steps.json', []), dirty = false; const last = new Map();
  const paper = require('./live.cjs')({ ask: api.ask, file: file('paper.json'), log: api.log, now }), watch = require('./watch.cjs')({ connect: api.connect, drop: api.drop, log: api.log, file: file('watch.json'), now, fill: (u, f) => paper.fill(u, f), event });
  function event(e, text) {
    if (e.busy) return; const row = [e.t, e.u, e.coin, e.act, e.long ? 1 : 0, Math.round(e.usd), +e.px.toPrecision(7), Math.round(Math.abs(e.after) * e.px), Math.round(e.pnl), e.liq ? 1 : 0]; steps.push(row); if (steps.length > KEEP) steps = steps.slice(-KEEP); dirty = true;
    const k = e.u + e.coin + e.act + e.long, l = last.get(k); if (text && !e.liq && (e.act === '加' || e.act === '减') && l && now() - l[0] < 600000 && e.usd < 2 * l[1]) { stat.held++; text = null; } else if (text) { last.set(k, [now(), e.usd]); if (last.size > 500) last.delete(last.keys().next().value); }
    if (text) { stat.told++; const i = text.indexOf('，'); api.tell(i > 0 ? text.slice(0, i) : text, (i > 0 ? text.slice(i + 1) : '') + (now() - e.t > 120000 ? `（${Math.round((now() - e.t) / 60000)} 分钟前）` : ''), 'f' + e.u.slice(2, 8) + e.coin); }
    for (const c of api.clients?.() || []) if (c.follow && c.syncId === own.id) api.sendTo(c, J({ k: 'w', step: row }));
  }
  const say = (ws, more) => api.sendTo(ws, J({ k: 'w', users: watch.users().map(x => ({ ...x, paper: own.paper.includes(x.u) })), steps: steps.slice(-200), books: paper.all(), ...more }));
  async function message(ws, q) {
    ws.follow = true; const mine = own.id && ws.syncId === own.id; if (q.a === 'get') { if (!own.id || mine) say(ws, { mine: !!mine }); else api.sendTo(ws, J({ k: 'w', mine: false, taken: true, users: [] })); return; }
    if (q.a !== 'set') return; if (!ws.syncId) return api.sendTo(ws, J({ k: 'w', err: '先在设置里打开多设备同步' })); if (own.id && !mine) return api.sendTo(ws, J({ k: 'w', err: '这份名单是另一组设备的' }));
    if (now() - (ws.followAt || 0) < 1000) return api.sendTo(ws, J({ k: 'w', err: '太快了，等一秒' })); ws.followAt = now();
    own.id = ws.syncId; const l = watch.set(q.users), want = new Set((Array.isArray(q.users) ? q.users : []).filter(x => x?.paper).map(x => String(x.u).toLowerCase())); own.paper = l.filter(x => want.has(x.u)).map(x => x.u); write('own.json', own); let err; if (own.paper.some(u => !paper.of(u))) say(ws, { mine: true }); // the exchange may take a few seconds for the paper account
    for (const b of paper.all()) if (!own.paper.includes(b.u)) paper.stop(b.u); for (const u of own.paper) if (!paper.of(u)) try { await paper.start(u); } catch (e) { stat.issue = e.message; err = '模拟跟单没开成，交易所没回，再点一次'; own.paper = own.paper.filter(x => x !== u); write('own.json', own); }
    say(ws, { mine: true, ...(err ? { err } : {}) }); for (const c of api.clients?.() || []) if (c !== ws && c.follow && c.syncId === own.id) say(c, { mine: true }); // his other screens
  }
  const save = () => { if (dirty) { dirty = false; write('steps.json', steps); } }, t = [setInterval(save, 10000), setInterval(() => paper.tick(), 60000)]; t.forEach(x => x.unref?.());
  return { message(ws, q) { if (q.op !== 'follow') return false; message(ws, q).catch(e => { stat.issue = e.message; api.log('follow:', e.message); }); return true; }, stop() { t.forEach(clearInterval); watch.close(); save(); paper.save(); }, tick: () => { watch.tick(); return paper.tick(); }, take: q => watch.take(q), status: () => ({ ...stat, watch: watch.status(), paper: paper.status() }) };
};
