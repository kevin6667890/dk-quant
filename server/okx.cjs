'use strict';
// Passes the page's own signed, read-only OKX account queries on to OKX, because browsers may not read the loan endpoint
// and so that the API key can be tied to this server's address. The secret never comes here: the page signs each request
// itself. Nothing received or returned is stored or logged. Only the GET paths below are possible, so even a key with
// more rights could not trade, borrow, move or withdraw through this file.
const https = require('https');
const PATHS = {
  config: '/api/v5/account/config', loan: '/api/v5/finance/flexible-loan/loan-info', interest: '/api/v5/finance/flexible-loan/interest-accrued',
  funding: '/api/v5/asset/balances', trading: '/api/v5/account/balance', savings: '/api/v5/finance/savings/balance',
  staking: '/api/v5/finance/staking-defi/orders-active', value: '/api/v5/asset/asset-valuation', worth: '/api/v5/asset/asset-valuation?ccy=USDT',
};
const BASE = process.env.OKX_REST || 'https://www.okx.com';
const token = (v, re) => typeof v === 'string' && re.test(v);
module.exports = ({ sendTo }) => {
  const stat = { asked: 0, failed: 0 }; let minute = 0, used = 0;
  // family 4: the address registered with OKX is this server's IPv4 address.
  const get = (path, headers) => new Promise((ok, no) => {
    const u = new URL(BASE + path), r = (u.protocol === 'https:' ? https : require('http')).request(u, { family: 4, headers, timeout: 10000 }, x => {
      const b = []; let n = 0; x.on('data', d => { n += d.length; if (n > 1e6) x.destroy(); else b.push(d); }); x.on('error', no);
      x.on('end', () => { try { ok(JSON.parse(Buffer.concat(b))); } catch { no(Error('HTTP ' + x.statusCode)); } });
    }); r.on('timeout', () => r.destroy(Error('timeout'))); r.on('error', no); r.end();
  });
  async function message(ws, q) {
    if (!Number.isInteger(q.i)) return; const reply = o => sendTo(ws, JSON.stringify({ k: 'x', i: q.i, ...o })), path = Object.hasOwn(PATHS, q.p) ? PATHS[q.p] : null, now = Math.floor(Date.now() / 60000);
    if (!path || !token(q.key, /^[0-9a-fA-F-]{20,64}$/) || !token(q.sign, /^[A-Za-z0-9+/=]{44}$/) || !token(q.ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) || !token(q.pass, /^[\x21-\x7e]{1,64}$/)) return reply({ err: 'bad request' });
    if (now !== minute) { minute = now; used = 0; } if (ws.okxMin !== now) { ws.okxMin = now; ws.okxN = 0; }
    if (++used > 200 || ++ws.okxN > 60) return reply({ err: 'busy' });
    stat.asked++;
    try { const d = await get(path, { 'OK-ACCESS-KEY': q.key, 'OK-ACCESS-SIGN': q.sign, 'OK-ACCESS-TIMESTAMP': q.ts, 'OK-ACCESS-PASSPHRASE': q.pass, 'User-Agent': 'dk-quant', Accept: 'application/json' }); if (d.code !== '0') stat.failed++; reply({ d }); }
    catch (e) { stat.failed++; reply({ err: e.message }); }
  }
  return { message, status: () => ({ ...stat }) };
};
