'use strict';
// Connections to the venues, for liq.cjs and for front.cjs; each has its own.
// api: { dropped(venue, issue) }
const { timed } = require('./stall.cjs'), WebSocket = require('ws'), zlib = require('zlib');
module.exports = function createLinks(api) {
  const links = new Map();
  async function getJSON(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'dk-quant' } });
    if (!r.ok) throw Error('HTTP ' + r.status); return r.json();
  }
  // o: url, subs() -> messages to send on open, handle(message, ws), ping() -> text heartbeat, open(ws), text(raw) -> raw, headers,
  // stale: reconnect after this many ms without data (calm: some coins trade seldom, so twice as long after every time in vain, up to ten
  // minutes, until data comes often again), alive(message) -> is this data, pace: ms between subscribe messages, deflate: offer compression,
  // most: the longest wait before the next try (60 s). Reconnects forever.
  function connect(key, venue, o, attempt = 0) {
    const old = links.get(key); if (old) drop(old);
    const rec = { key, venue, state: '连接中', last: Date.now(), dead: false }; links.set(key, rec);
    const ws = rec.ws = new WebSocket(o.url, { handshakeTimeout: 15000, perMessageDeflate: !!o.deflate, skipUTF8Validation: true, headers: o.headers });
    let opened = 0;
    const beat = setInterval(() => {
      if (ws.readyState !== 1) return;
      if (Date.now() - rec.last > 75000) { rec.issue = '超过 75 秒没有回应'; ws.terminate(); return; }
      if (o.stale && Date.now() - rec.data > (o.patience || o.stale)) { rec.issue = '长时间没有数据'; if (o.calm) o.patience = Math.min(600000, (o.patience || o.stale) * 2); ws.terminate(); return; }
      ws.ping(); if (o.ping) ws.send(o.ping());
    }, 20000);
    ws.on('open', () => { opened = rec.last = rec.data = Date.now(); rec.state = '已连接'; o.open?.(ws); (o.subs ? o.subs() : []).forEach((m, i) => { if (!o.pace) ws.send(m); else setTimeout(() => { if (ws.readyState === 1) ws.send(m); }, i * o.pace); }); });
    ws.on('pong', () => { rec.last = Date.now(); }); ws.on('ping', () => { rec.last = Date.now(); });
    ws.on('message', (data, binary) => timed(() => `message of ${venue}, ${Math.round(data.length / 1024)} KB`, take, null, [data, binary], key));
    function take(data, binary) {
      if (rec.dead) return; rec.last = Date.now();
      let q; try { q = JSON.parse(binary && data[0] === 0x1f ? zlib.gunzipSync(data, { maxOutputLength: 5e6 }) : o.text ? o.text(String(data)) : data); } catch { return; }
      if (q.error || q.event === 'error' || q.success === false) { rec.issue = String(q.error?.message || q.error || q.msg || q.message || q.ret_msg || '订阅被拒绝').slice(0, 160); return; }
      if (o.alive ? o.alive(q) : q.op !== 'pong' && q.ret_msg !== 'pong') { if (o.patience) { rec.quick = rec.last - rec.data < o.stale / 4 ? (rec.quick || 0) + 1 : 0; if (rec.quick > 20) o.patience = 0; } rec.data = rec.last; }
      try { o.handle(q, ws); } catch (e) { rec.issue = 'parse: ' + e.message; }
    }
    ws.on('error', e => { rec.issue = String(e.message).slice(0, 160); });
    ws.on('close', () => {
      clearInterval(beat); if (rec.dead) return; api.dropped(rec.venue, rec.issue); rec.state = '重连中'; rec.drops = (rec.drops || 0) + 1;
      const next = opened && Date.now() - opened > 60000 ? 0 : attempt + 1;
      rec.timer = setTimeout(() => { if (rec.dead) return; connect(key, venue, o, next); const n = links.get(key); n.drops = rec.drops; n.issue = rec.issue; }, Math.min(o.most || 60000, 1000 * 2 ** Math.min(attempt, 6)));
    });
  }
  function drop(rec) { rec.dead = true; clearTimeout(rec.timer); if (rec.ws && rec.ws.readyState !== 3) rec.ws.terminate(); links.delete(rec.key); }
  return { links, connect, drop, getJSON };
};
