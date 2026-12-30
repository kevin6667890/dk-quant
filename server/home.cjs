'use strict';
// Binance's REST data for the page (its answers can be several MB, so not beside the quotes, which are in quotes.cjs), plus the
// page's own health reports (which view, how long, how much it holds), kept to find out why iPadOS ends the page.
const fs = require('fs'), crypto = require('crypto');
const REST = process.env.BINANCE_REST || 'https://fapi.binance.com';
const J = JSON.stringify;
// Health reports are read with a key; only its SHA-256 is stored here.
const KEY_HASH = 'b4c406eb01195cc79997468dbaf915985908069def0a51dafd54f5bf93a29804';

// api: { log, sendTo, file, gone(run) }
module.exports = function createHome(api) {
  const { log, sendTo } = api;
  setInterval(() => { const now = Date.now(); for (const [k, e] of cache) if (e.at && now - e.at > 600000) cache.delete(k); }, 5000);

  // ---- Binance REST for the page: only the listed public reads; the same question asked at once is fetched once ----
  const ALLOW = { '/fapi/v1/klines': ['symbol', 'interval', 'limit', 'startTime', 'endTime'], '/fapi/v1/ticker/24hr': ['symbol', 'symbols'], '/fapi/v1/exchangeInfo': [], '/fapi/v1/openInterest': ['symbol'], '/futures/data/openInterestHist': ['symbol', 'period', 'limit'] };
  const KEEP = { '/fapi/v1/ticker/24hr': 1500, '/fapi/v1/exchangeInfo': 240000, '/fapi/v1/openInterest': 4000, '/futures/data/openInterestHist': 5000 };
  const cache = new Map(), rest = { n: 0, failed: 0, issue: '', until: 0 }, unlisted = new Map(); // contracts Binance says it doesn't have: asked again after six hours
  function load(url, keep, shape) {
    const old = cache.get(url); if (old && (!old.at || Date.now() - old.at < keep)) return old.p;
    const sym = new URL(url, 'http://x').searchParams.get('symbol'); if (sym && Date.now() - (unlisted.get(sym) || 0) < 21600000) return Promise.reject(Error('HTTP 400'));
    if (Date.now() < rest.until) return Promise.reject(Error('waiting for Binance rate limit'));
    rest.n++; const e = { at: 0 }; cache.set(url, e);
    e.p = fetch(REST + url, { signal: AbortSignal.timeout(8000) }).then(async r => {
      if (r.status === 429 || r.status === 418) rest.until = Date.now() + 1000 * Math.min(600, Math.max(30, +r.headers.get('retry-after') || 60));
      if (r.status === 400 && sym && (await r.json().catch(() => null))?.code === -1121) { if (unlisted.size > 500) unlisted.clear(); unlisted.set(sym, Date.now()); throw Error('HTTP 400'); }
      if (!r.ok) throw Error('HTTP ' + r.status); const d = await r.json(); return shape ? shape(d) : d;
    });
    e.p.then(() => { e.at = Date.now(); if (!keep) cache.delete(url); }, x => { if (!unlisted.has(sym)) { rest.failed++; rest.issue = x.message; } if (cache.get(url) === e) cache.delete(url); });
    return e.p;
  }
  // The contract list is several MB; the page uses five fields of it.
  const thin = d => ({ symbols: d.symbols.filter(q => q.quoteAsset === 'USDT').map(q => ({ symbol: q.symbol, contractType: q.contractType, quoteAsset: q.quoteAsset, status: q.status, filters: (q.filters || []).filter(f => f.filterType === 'PRICE_FILTER').map(f => ({ filterType: f.filterType, tickSize: f.tickSize })) })) });
  async function answer(path) {
    const u = new URL(String(path), 'http://x'), names = ALLOW[u.pathname]; if (!names) throw Error('not served');
    for (const [k, v] of u.searchParams) if (!names.includes(k) || !(k === 'symbols' ? /^[A-Z0-9,]{1,600}$/ : /^[A-Za-z0-9]{1,24}$/).test(v)) throw Error('not served');
    const keep = KEEP[u.pathname] || 0;
    if (u.pathname.endsWith('exchangeInfo')) return load(u.pathname, keep, thin);
    if (u.searchParams.has('symbols')) { const want = new Set(u.searchParams.get('symbols').split(',')); return (await load(u.pathname, keep)).filter(q => want.has(q.symbol)); }
    return load(u.pathname + '?' + u.searchParams, keep);
  }
  async function ask(ws, q) {
    const id = q.i; if (!Number.isInteger(id)) return; const now = Date.now();
    if (now - (ws.restAt || 0) > 60000) { ws.restAt = now; ws.restN = 0; }
    try { if (++ws.restN > 240) throw Error('too many requests'); const d = await answer(q.p); sendTo(ws, J({ k: 'r', i: id, d })); }
    catch (e) { sendTo(ws, J({ k: 'r', i: id, err: e.message })); }
  }

  // ---- Page health reports ----
  let pages = []; try { pages = JSON.parse(fs.readFileSync(api.file, 'utf8')); if (!Array.isArray(pages)) pages = []; } catch { }
  let dirty = false; const text = (v, n) => String(v ?? '').replace(/[^\p{L}\p{N} .|:_/-]/gu, '').slice(0, n);
  function report(ws, q) {
    const now = Date.now(), id = text(q.id, 24); if (!id) return; let p = pages.find(x => x.id === id);
    if (!p) { p = { id, dev: text(q.dev, 12), ver: text(q.ver, 8), first: now, up0: +q.up || 0, trend: [], recent: [] }; pages.push(p); while (pages.length > 60) api.gone?.(pages.shift()); }
    const c = {}; for (const [k, v] of Object.entries(q.c || {}).slice(0, 24)) if (/^\w{1,12}$/.test(k)) c[k] = typeof v === 'number' && Number.isFinite(v) ? v : text(v, 80);
    const s = { t: now, up: Math.round(+q.up || 0), view: text(q.view, 60), ...(q.hid ? { hid: 1 } : {}), ...c };
    // Errors of the page's own code: [time, message, place, how often]; w: of the run before, sent late.
    if (Array.isArray(q.e)) for (const x of q.e.slice(0, 5)) { if (!Array.isArray(x)) continue; const m = text(x[1], 200), at = text(x[2], 80), l = p.errs ||= [], old = l.find(y => y[1] === m && y[2] === at); if (old) { old[0] = +x[0] || now; old[3] = +x[3] || 1; } else if (l.length < 30) l.push([+x[0] || now, m, at, +x[3] || 1, ...(x[4] ? ['before'] : [])]); }
    p.last = now; p.end = q.bye ? 'clean' : ''; delete p.closedAt; ws.page = p; p.recent.push(s); if (p.recent.length > 18) p.recent.shift();
    if (!p.trend.length || now - p.trend.at(-1).t >= 300000) { p.trend.push(s); if (p.trend.length > 150) p.trend.shift(); } dirty = true;
  }
  function closed(ws) { const p = ws.page; if (p && p.end !== 'clean') { p.end = 'cut'; p.closedAt = Date.now(); dirty = true; } }
  function save() { if (!dirty) return; dirty = false; try { fs.writeFileSync(api.file + '.tmp', J(pages)); fs.renameSync(api.file + '.tmp', api.file); } catch (e) { log('pages not saved', e.message); } }
  setInterval(save, 20000);

  return {
    message(ws, q) {
      if (q.op === 'rest') { ask(ws, q); return true; }
      if (q.op === 'me') { report(ws, q); return true; }
      return false;
    },
    closed, save,
    read: url => load(url, 0),
    pages: key => crypto.createHash('sha256').update(String(key)).digest('hex') === KEY_HASH ? pages : null,
    status: () => ({ rest: { asked: rest.n, failed: rest.failed, issue: rest.issue, unlisted: unlisted.size }, pages: pages.length }),
  };
};
