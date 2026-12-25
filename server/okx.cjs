'use strict';
// Passes the page's own signed, read-only account queries on to OKX and Bybit, because browsers may not read the loan endpoint
// and so that the API key can be tied to this server's address. The secret never comes here: the page signs each request
// itself. Nothing received or returned is stored or logged. Only the GET paths below are possible, so even a key with
// more rights could not trade, borrow, move or withdraw through this file.
const https = require('https');
const PATHS = {
  config: '/api/v5/account/config', loan: '/api/v5/finance/flexible-loan/loan-info', interest: '/api/v5/finance/flexible-loan/interest-accrued',
  funding: '/api/v5/asset/balances', trading: '/api/v5/account/balance', savings: '/api/v5/finance/savings/balance',
  staking: '/api/v5/finance/staking-defi/orders-active', fills: '/api/v5/trade/fills?instType=SPOT&limit=100', older: '/api/v5/trade/fills-history?instType=SPOT&limit=100', convert: '/api/v5/asset/convert/history?limit=100', value: '/api/v5/asset/asset-valuation', worth: '/api/v5/asset/asset-valuation?ccy=USDT',
  dep: '/api/v5/asset/deposit-history?limit=100', wd: '/api/v5/asset/withdrawal-history?limit=100', bills: '/api/v5/account/bills?instType=SWAP&limit=100', gifts: '/api/v5/asset/bills?limit=100', // lists only: nothing here can pay out
};
const BASE = process.env.OKX_REST || 'https://www.okx.com';
const BYBIT = process.env.BYBIT_REST || 'https://api.bybit.com', WINDOW = '10000';
const BYBIT_PATHS = {
  info: '/v5/user/query-api', wallet: '/v5/account/wallet-balance?accountType=UNIFIED', fund: '/v5/asset/transfer/query-account-coins-balance?accountType=FUND',
  usdt: '/v5/position/list?category=linear&settleCoin=USDT&limit=200', usdc: '/v5/position/list?category=linear&settleCoin=USDC&limit=200',
  dep: '/v5/asset/deposit/query-record?limit=50', inner: '/v5/asset/deposit/query-internal-record?limit=50', wd: '/v5/asset/withdraw/query-record?limit=50&withdrawType=2',
};
const token = (v, re) => typeof v === 'string' && re.test(v);
module.exports = ({ sendTo }) => {
  const stat = { asked: 0, failed: 0 }; let minute = 0, used = 0;
  // family 4: the address registered with OKX is this server's IPv4 address.
  const get = (path, headers) => new Promise((ok, no) => {
    const u = new URL(path), r = (u.protocol === 'https:' ? https : require('http')).request(u, { family: 4, headers, timeout: 10000 }, x => {
      const b = []; let n = 0; x.on('data', d => { n += d.length; if (n > 1e6) x.destroy(); else b.push(d); }); x.on('error', no);
      x.on('end', () => { try { ok(JSON.parse(Buffer.concat(b))); } catch { no(Error('HTTP ' + x.statusCode)); } });
    }); r.on('timeout', () => r.destroy(Error('timeout'))); r.on('error', no); r.end();
  });
  async function message(ws, q) {
    if (!Number.isInteger(q.i)) return; const reply = o => sendTo(ws, JSON.stringify({ k: 'x', i: q.i, ...o })), by = q.op === 'bybit', list = by ? BYBIT_PATHS : PATHS, known = Object.hasOwn(list, q.p) ? list[q.p] : null, path = q.after == null ? known : q.p === 'older' && token(q.after, /^\d{1,24}$/) ? known + '&after=' + q.after : null, now = Math.floor(Date.now() / 60000);
    if (!path || by ? !path || !token(q.key, /^[A-Za-z0-9]{10,64}$/) || !token(q.sign, /^[0-9a-f]{64}$/) || !token(q.ts, /^\d{13}$/) : !token(q.key, /^[0-9a-fA-F-]{20,64}$/) || !token(q.sign, /^[A-Za-z0-9+/=]{44}$/) || !token(q.ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) || !token(q.pass, /^[\x21-\x7e]{1,64}$/)) return reply({ err: 'bad request' });
    if (now !== minute) { minute = now; used = 0; } if (ws.okxMin !== now) { ws.okxMin = now; ws.okxN = 0; }
    if (++used > 200 || ++ws.okxN > 60) return reply({ err: 'busy' });
    stat.asked++;
    try {
      const d = by ? await get(BYBIT + path, { 'X-BAPI-API-KEY': q.key, 'X-BAPI-TIMESTAMP': q.ts, 'X-BAPI-SIGN': q.sign, 'X-BAPI-RECV-WINDOW': WINDOW, 'User-Agent': 'dk-quant', Accept: 'application/json' }) : await get(BASE + path, { 'OK-ACCESS-KEY': q.key, 'OK-ACCESS-SIGN': q.sign, 'OK-ACCESS-TIMESTAMP': q.ts, 'OK-ACCESS-PASSPHRASE': q.pass, 'User-Agent': 'dk-quant', Accept: 'application/json' }); if (by ? d.retCode !== 0 : d.code !== '0') stat.failed++; reply({ d });
    }
    catch (e) { stat.failed++; reply({ err: e.message }); }
  }
  return { message, status: () => ({ ...stat }) };
};
