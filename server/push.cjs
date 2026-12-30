'use strict';
// Notifications to phones (Web Push: RFC 8030, 8291, 8292). The signing key is made here on first start and stays in the
// state directory. Each phone has its own rules: moves within 5 minutes, large or clustered liquidations, price levels.
const fs = require('fs'), crypto = require('crypto');
const HOSTS = [/^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const TEST = process.env.PUSH_TEST_HOST || '';
const WINDOW = 300000, HOLD = 30 * 60000, MAX_SUBS = 20, SITE = 'https://kevin6667890.github.io/dk-quant/';
// Thresholds from 28 days of candles (Nov 25 - Dec 23, 2026): gold hardly moves, Zhipu and SanDisk move most.
const SCALE = { XAUUSDT: 1 / 3, ZHIPUUSDT: 4 / 3, SNDKUSDT: 4 / 3 };
const DEFAULTS = { move: 1, main: 2, other: 3, one: 1, oneM: 1, burst: 1, burstM: 20, quiet: 0, from: 1, to: 9, tz: 'America/Toronto', own: 0, syms: [], levels: [] };
const b64 = b => Buffer.from(b).toString('base64url'), un = s => Buffer.from(String(s), 'base64url'), hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const isSym = s => typeof s === 'string' && /^[A-Z0-9]{2,20}USDT$/.test(s);
const num = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
const wan = v => v >= 1e8 ? (v / 1e8).toFixed(2) + ' 亿' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString('en-US') + ' 万' : Math.round(v).toLocaleString('en-US');
const price = p => p.toLocaleString('en-US', { maximumFractionDigits: p >= 1000 ? 0 : p >= 10 ? 2 : p >= 1 ? 3 : 5 });
const nameOf = s => ({ ZHIPU: '智谱永续', XAU: '黄金', SNDK: '闪迪永续', MU: '美光永续', NVDA: '英伟达永续' })[s.replace(/USDT$/, '')] || s.replace(/USDT$/, '');

function encrypt(sub, text) {
  const ua = un(sub.p), e = crypto.createECDH('prime256v1'), as = e.generateKeys(), salt = crypto.randomBytes(16);
  const ikm = hmac(hmac(un(sub.a), e.computeSecret(ua)), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])])), prk = hmac(salt, ikm);
  const c = crypto.createCipheriv('aes-128-gcm', hmac(prk, 'Content-Encoding: aes128gcm\0\x01').subarray(0, 16), hmac(prk, 'Content-Encoding: nonce\0\x01').subarray(0, 12));
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = as.length;
  return Buffer.concat([head, as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

// api: { file, log, sendTo }
module.exports = function createPush(api) {
  const { log } = api; let S; const stat = { sent: 0, failed: 0, issue: '' };
  try { S = JSON.parse(fs.readFileSync(api.file, 'utf8')); } catch { }
  if (!S?.key) { const k = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); S = { key: k.privateKey.export({ format: 'jwk' }), subs: [] }; save(); }
  const priv = crypto.createPrivateKey({ key: S.key, format: 'jwk' }), pub = b64(Buffer.concat([Buffer.from([4]), un(S.key.x), un(S.key.y)]));
  function save() { try { fs.writeFileSync(api.file + '.tmp', JSON.stringify(S), { mode: 0o600 }); fs.renameSync(api.file + '.tmp', api.file); } catch (e) { log('push not saved', e.message); } }

  async function send(sub, msg, ttl = 1800) {
    const u = new URL(sub.ep), h = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: SITE }));
    const sig = b64(crypto.sign('sha256', Buffer.from(h), { key: priv, dsaEncoding: 'ieee-p1363' }));
    try {
      const r = await fetch(sub.ep, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { TTL: String(ttl), Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${h}.${sig}, k=${pub}` }, body: encrypt(sub, JSON.stringify(msg)) });
      if (r.ok) { stat.sent++; sub.ok = Date.now(); return true; }
      stat.failed++; stat.issue = r.status + ' ' + (await r.text()).slice(0, 80);
      if (r.status === 404 || r.status === 410) { S.subs = S.subs.filter(x => x !== sub); index(); save(); }
    } catch (e) { stat.failed++; stat.issue = e.message; }
    return false;
  }
  function silent(s) {
    if (!s.quiet) return false; let h; try { h = +new Intl.DateTimeFormat('en-US', { timeZone: s.tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()); } catch { return false; }
    return s.from <= s.to ? h >= s.from && h < s.to : h >= s.from || h < s.to;
  }
  // Same kind of news again within the hold time only if it is twice as large.
  function once(sub, key, size, hold) { const now = Date.now(), l = sub.sent[key]; if (l && now - l.t < hold && size < 2 * l.m) return false; sub.sent[key] = { t: now, m: size }; return true; }

  // In a crash dozens of coins go at once. Ten messages a minute to a phone, the rest in one: after 15 s, then at most once a minute. Price levels and the sum of all are never held back.
  const RATE = 10, crowd = new Map();
  function single(u, msg, rest) {
    const now = Date.now(); let q = crowd.get(u.ep); if (!q) crowd.set(u.ep, q = { at: [], liq: [], move: [], due: 0, last: 0 });
    q.at = q.at.filter(t => now - t < 60000); if (q.at.length < RATE && !q.due) { q.at.push(now); return send(u, msg); }
    q[rest.k].push(rest); if (!q.due) q.due = Math.max(now + 15000, q.last + 60000);
  }
  function crowded(now = Date.now()) {
    for (const [ep, q] of crowd) {
      if (!q.due) { if (now - (q.at.at(-1) || 0) > 60000 && now - q.last > 60000) crowd.delete(ep); continue; } if (now < q.due) continue;
      const u = S.subs.find(x => x.ep === ep), { liq, move } = q; q.liq = []; q.move = []; q.due = 0; q.last = now; if (!u || silent(u.set)) continue;
      liq.sort((a, b) => b.v - a.v); move.sort((a, b) => Math.abs(b.v) - Math.abs(a.v)); const sum = liq.reduce((n, x) => n + x.v, 0), long = liq.reduce((n, x) => n + (x.long ? x.v : 0), 0);
      const a = liq.length ? `另有 ${liq.length} 笔大额爆仓，共 ${wan(sum)}美元` : '', b = move.length ? `另有 ${move.length} 个币异动` : '';
      const la = liq.length ? `${long * 2 >= sum ? '多单占 ' + Math.round(100 * long / sum) : '空单占 ' + Math.round(100 - 100 * long / sum)}% · 最大：` + liq.slice(0, 3).map(x => `${nameOf(x.c)} ${wan(x.v)}`).join('，') : '', lb = move.slice(0, 4).map(x => `${nameOf(x.c)} ${x.v > 0 ? '+' : '−'}${Math.abs(x.v).toFixed(1)}%`).join('，');
      send(u, { title: a || b, body: a && b ? la + '\n' + b + '：' + lb : la || lb, tag: 'rest' + now, c: (liq[0] || move[0]).c });
    }
  }
  setInterval(crowded, 1000);

  // ---- What is watched ----
  let watched = new Set(), levels = new Map();
  function index() {
    watched = new Set(); levels = new Map();
    for (const u of S.subs) { if (u.set.move) for (const s of u.set.syms) watched.add(s); for (const l of u.set.levels) if (!l.hit) { watched.add(l.s); if (!levels.has(l.s)) levels.set(l.s, []); levels.get(l.s).push([u, l]); } }
  }
  const px = new Map(); let liqs = [];
  function trade(s, p) {
    if (!watched.has(s)) return; const sec = Math.floor(Date.now() / 1000); let a = px.get(s); if (!a) px.set(s, a = { b: [], last: p });
    a.last = p; const t = a.b.at(-1); if (t?.sec === sec) { if (p > t.hi) t.hi = p; if (p < t.lo) t.lo = p; } else a.b.push({ sec, hi: p, lo: p });
    for (const [u, l] of levels.get(s) || []) if (!l.hit && (l.up ? p >= l.p : p <= l.p)) {
      l.hit = { t: Date.now(), p, n: 0, next: 0 }; setImmediate(() => { index(); save(); deliver(); });
    }
  }
  // A price level that was reached stays on file until the phone's push service has taken it: again after 20 s, 40 s ... 5 min, for six hours.
  let delivering = false;
  async function deliver() {
    if (delivering) return; delivering = true;
    try {
      for (const u of [...S.subs]) for (const l of [...u.set.levels]) {
        const h = l.hit; if (!h || h.next > Date.now()) continue; const age = Date.now() - h.t;
        const ok = age > 21600000 || await send(u, { title: `${nameOf(l.s)} 到价 ${price(l.p)}`, body: `${l.up ? '涨到' : '跌到'}你设的价位，` + (age > 60000 ? `${Math.round(age / 60000)} 分钟前到的，当时 ${price(h.p)}` : `现价 ${price(h.p)}`), tag: 'lv' + l.s + l.p, c: l.s }, 43200);
        if (ok) u.set.levels = u.set.levels.filter(x => x !== l); else h.next = Date.now() + Math.min(300000, 20000 * 2 ** h.n++); save();
      }
    } catch (e) { log('push levels', e.message); }
    delivering = false;
  }
  setInterval(deliver, 10000);
  const since = (now, base) => { let long = 0, all = 0; for (const x of liqs) if (now - x.t < WINDOW && (!base || x.base === base)) { all += x.v; if (x.long) long += x.v; } return [all, long]; };
  setInterval(() => {
    const now = Date.now(), cut = Math.floor((now - WINDOW) / 1000);
    for (const [s, a] of px) {
      if (!watched.has(s)) { px.delete(s); continue; } while (a.b.length && a.b[0].sec < cut) a.b.shift(); if (a.b.length < 2 || a.b.at(-1).sec < now / 1000 - 3) continue;
      let lo = Infinity, hi = 0; for (const x of a.b) { if (x.lo < lo) lo = x.lo; if (x.hi > hi) hi = x.hi; }
      const up = (a.last / lo - 1) * 100, down = (1 - a.last / hi) * 100, dir = up >= down ? 1 : -1, m = Math.max(up, down);
      for (const u of S.subs) {
        const c = u.set; if (!c.move || !c.syms.includes(s) || m < (s === 'BTCUSDT' || s === 'ETHUSDT' ? c.main : c.other * (SCALE[s] || 1)) || silent(c) || !once(u, 'm' + s + dir, m, HOLD)) continue;
        const [all, long] = since(now, s.replace(/USDT$/, ''));
        single(u, { title: `${nameOf(s)} 5分钟 ${dir > 0 ? '+' : '−'}${m.toFixed(2)}%`, body: `现价 ${price(a.last)}` + (all >= 1e5 ? ` · 同期爆仓 ${wan(all)}美元，${long * 2 >= all ? '多单占 ' + Math.round(100 * long / all) : '空单占 ' + Math.round(100 - 100 * long / all)}%` : ''), tag: 'm' + s, c: s }, { k: 'move', c: s, v: dir * m }); save();
      }
    }
  }, 1000);
  function liq(x) {
    // part: one of Hyperliquid, known only once its fills were looked up, so it may be some minutes old: for the single ones only.
    if (x.orderOnly || !(x.amount > 0)) return; const now = Date.now(), age = now - x.t; if (age > (x.part ? 600000 : 60000)) return;
    if (!x.part) liqs.push({ t: now, base: x.base, long: x.side === 'SELL', v: x.amount }); if (liqs[0]?.t < now - WINDOW) liqs = liqs.filter(y => now - y.t < WINDOW);
    if (!S.subs.length) return; const [all, long] = since(now), side = x.side === 'SELL' ? '多单' : '空单', c = x.base + 'USDT';
    for (const u of S.subs) {
      if (silent(u.set)) continue;
      if (u.set.one && x.amount >= u.set.oneM * 1e6 && once(u, 'o' + x.base + side, x.amount, 600000)) { single(u, { title: `${nameOf(c)} ${side}爆仓 ${wan(x.amount)}美元`, body: `成交价 ${price(x.price)} · ${x.venue}` + (age > 60000 ? ` · ${Math.round(age / 60000)} 分钟前` : ''), tag: 'o' + x.base, c }, { k: 'liq', c, v: x.amount, long: x.side === 'SELL' }); save(); }
      if (!x.part && u.set.burst && all >= u.set.burstM * 1e6 && once(u, 'burst', all, HOLD)) {
        const by = {}; for (const y of liqs) by[y.base] = (by[y.base] || 0) + y.v; const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3);
        send(u, { title: `连环爆仓 5分钟 ${wan(all)}美元`, body: `${long * 2 >= all ? '多单占 ' + Math.round(100 * long / all) : '空单占 ' + Math.round(100 - 100 * long / all)}% · ` + top.map(([b, v]) => `${nameOf(b + 'USDT')} ${wan(v)}`).join('，'), tag: 'burst', c: top[0][0] + 'USDT' }); save();
      }
    }
  }

  // What a watched account did (follow.cjs), to every phone that is not in its quiet hours.
  function note(title, body, tag) { for (const u of S.subs) if (!silent(u.set)) send(u, { title, body, tag }); }

  // ---- Settings from the phone ----
  function clean(q, old) {
    const o = { ...DEFAULTS, syms: [], levels: [] }; for (const k of ['move', 'one', 'burst', 'quiet', 'own']) o[k] = q[k] ? 1 : 0;
    o.main = num(q.main, .2, 50, 2); o.other = num(q.other, .2, 50, 3); o.oneM = num(q.oneM, .05, 1000, 1); o.burstM = num(q.burstM, .5, 5000, 20); o.from = Math.floor(num(q.from, 0, 23, 1)); o.to = Math.floor(num(q.to, 0, 23, 9));
    try { new Intl.DateTimeFormat('en-US', { timeZone: String(q.tz) }); o.tz = String(q.tz); } catch { }
    o.syms = [...new Set((Array.isArray(q.syms) ? q.syms : []).filter(isSym))].slice(0, 16);
    for (const l of (Array.isArray(q.levels) ? q.levels : []).slice(0, 20)) if (isSym(l?.s) && num(l.p, 1e-9, 1e9, 0) && !o.levels.some(x => x.s === l.s && x.p === +l.p)) o.levels.push(old?.levels.find(x => !x.hit && x.s === l.s && x.p === +l.p) || { s: l.s, p: +l.p, up: !!l.up });
    if (old) o.levels.push(...old.levels.filter(l => l.hit)); // still to be delivered
    return o;
  }
  const find = ep => S.subs.find(x => x.ep === ep), tell = (ws, u, more) => api.sendTo(ws, JSON.stringify({ k: 'p', key: pub, on: !!u, set: u ? { ...u.set, levels: u.set.levels.filter(l => !l.hit).map(({ s, p, up }) => ({ s, p, up })) } : null, ...more }));
  async function message(ws, q) {
    if (Date.now() - (ws.pushAt || 0) < 100) await new Promise(r => setTimeout(r, 100)); ws.pushAt = Date.now();
    if (q.a === 'key') return tell(ws, find(q.ep));
    if (q.a === 'off') { S.subs = S.subs.filter(x => x.ep !== q.ep); index(); save(); return tell(ws, null); }
    if (q.a === 'test') { const u = find(q.ep); if (!u || Date.now() - (u.testAt || 0) < 3000) return; u.testAt = Date.now(); const ok = await send(u, { title: 'DK Quant 推送正常', body: '以后异动、大额爆仓和到价提醒都会这样弹出来', tag: 'test' }, 60); save(); return tell(ws, find(q.ep), { test: ok, why: ok ? '' : stat.issue }); }
    if (q.a !== 'set') return; let u = find(q.ep);
    if (!u) {
      let h; try { const x = new URL(q.ep); if (x.protocol === 'https:' && !x.port && !x.username) h = x.hostname; else if (TEST && x.host === TEST) h = 'ok'; } catch { }
      if (!h || h !== 'ok' && !HOSTS.some(r => r.test(h)) || String(q.ep).length > 1000 || un(q.p).length !== 65 || un(q.au).length !== 16) return tell(ws, null, { err: '这个浏览器的推送地址不支持' });
      // A working phone is never pushed out by a newcomer; only registrations that never took a message within a day make room.
      if (S.subs.length >= MAX_SUBS) S.subs = S.subs.filter(x => x.ok || Date.now() - x.at < 86400000);
      if (S.subs.length >= MAX_SUBS || (ws.pushNew = (ws.pushNew || 0) + 1) > 5) return tell(ws, null, { err: '登记的设备太多了，明天再试' });
      S.subs.push(u = { ep: q.ep, p: q.p, a: q.au, at: Date.now(), sent: {}, set: clean(q.set || {}) });
    } else u.set = clean(q.set || {}, u.set);
    index(); save(); tell(ws, u);
  }
  index();
  // For the owner, with the key: whose list has what. No address, only which push service.
  const lists = () => S.subs.map(u => ({ to: new URL(u.ep).hostname, since: new Date(u.at).toISOString(), lastSent: u.ok ? new Date(u.ok).toISOString() : null, changed: u.set.at || null, ...u.set, lately: Object.entries(u.sent).filter(([, x]) => Date.now() - x.t < 86400000).map(([k, x]) => [k, new Date(x.t).toISOString().slice(11, 19), +x.m.toFixed(2)]) }));
  return { lists, trade, liq, message, tell: note, watched: () => watched, crowded, status: () => ({ phones: S.subs.length, coins: watched.size, levels: [...levels.values()].flat().length, ...stat }), encrypt };
};
module.exports.encrypt = encrypt;
