'use strict';
// Headlines about single names, which Tree News leaves out or rates low: Google News by name (known outlets only), new proposals in the
// repositories of Bitcoin and Zcash, and what their developers open for discussion. Titles only. news.cjs translates and judges them.
const MIN = 60000, HOUR = 60 * MIN, EVERY = 12 * MIN, MOST = 24;
const CRYPTO = /^(The Block|CoinDesk|Decrypt|Cointelegraph|DL News|Blockworks|The Defiant|Unchained|Bitcoin Magazine|Protos|Crypto Briefing|The Daily Hodl|BeInCrypto|crypto\.news|Crypto News|Bloomberg(\.com| Law News)?|Reuters|CNBC|Forbes|Fortune|WSJ|The Wall Street Journal|Financial Times|Axios|BSCN|BSC News|blockchainreporter|Bitcoinist(\.com)?)$/i;
const STOCKS = /^(Reuters|Bloomberg(\.com)?|CNBC|WSJ|The Wall Street Journal|Financial Times|The Information|The New York Times|The Washington Post|Axios|The Verge|TechCrunch|Nikkei Asia|AP News|AFP\.com|ABC News.*|CNN|BBC|The Guardian|Politico|Semafor|MarketWatch|Barron'?s|Investor's Business Daily|South China Morning Post|Ars Technica|Wired|Business Insider|Tom's Hardware|Yonhap.*|TrendForce.*|财新.*|证券时报.*|界面新闻|华尔街见闻|第一财经|新浪财经|澎湃新闻|东方财富.*|21财经|每日经济新闻|财联社.*)$/i;
const DULL = /price (today|prediction|analysis|forecast|target)|live price|stock price|price, news|prediction:|should you|best (crypto|stocks?)|better buy|here'?s (why|what|how)|motley fool|how to buy|\bif you('d| had)? invested|worth this much|technical analysis|股价|行情中心|^\W*\$?\w+ (stock|shares) (is|are) /i;
// Ticker: what Google is asked, what names it in a headline, which outlets
const NAMES = {
  BTC: ['bitcoin (quantum OR BIP OR "soft fork" OR "Bitcoin Core" OR reserve OR ETF)', /bitcoin|\bBTC\b|\bBIP[- ]?\d/i], ETH: ['ethereum (EIP OR upgrade OR foundation OR Vitalik OR ETF OR quantum)', /ethereum|\bETH\b|vitalik|\bEIP[- ]?\d/i], ZEC: ['zcash', /zcash|\bZEC\b|\bZIP[- ]?\d/i], HYPE: ['hyperliquid', /hyperliquid|\bHYPE\b|\bHIP-\d/i], SOL: ['solana', /solana|\bSOL\b/i], XRP: ['ripple XRP', /ripple|\bXRP\b/i], DOGE: ['dogecoin', /dogecoin|\bDOGE\b/i], BNB: ['binance BNB', /binance|\bBNB\b/i], WLFI: ['"World Liberty Financial"', /world liberty|\bWLFI\b/i],
  NVDA: ['nvidia', /nvidia|jensen huang/i, 1], MU: ['micron technology', /micron/i, 1], SNDK: ['sandisk', /sandisk/i, 1], GOOGL: ['google OR alphabet (gemini OR antitrust OR earnings OR AI)', /google|alphabet|gemini/i, 1], ANT: ['anthropic', /anthropic|claude/i, 1], TSLA: ['tesla', /tesla/i, 1], AAPL: ['"Apple" (iPhone OR antitrust OR earnings OR AI)', /apple/i, 1], AMZN: ['amazon (AWS OR earnings OR antitrust)', /amazon|\bAWS\b/i, 1], MSFT: ['microsoft', /microsoft/i, 1], META: ['"Meta Platforms" OR zuckerberg', /\bmeta\b|zuckerberg/i, 1], AMD: ['"AMD" chips', /\bAMD\b/, 1], TSM: ['TSMC', /tsmc/i, 1], INTC: ['intel chips', /\bintel\b/i, 1], COIN: ['coinbase', /coinbase/i, 1], HOOD: ['robinhood', /robinhood/i, 1], MSTR: ['"Strategy" bitcoin saylor', /microstrategy|saylor|\bstrategy\b/i, 1], CRCL: ['circle USDC', /\bcircle\b/i, 1],
  ZHIPU: ['智谱 OR "Zhipu" OR "Z.ai"', /智谱|zhipu|z\.ai/i, 1, 'zh'], XAU: ['gold (bullion OR "central bank" OR record OR ounce)', /\bgold\b|bullion/i, 1],
};
const HOME = ['BTC', 'ETH', 'ZEC', 'HYPE', 'SNDK', 'NVDA', 'MU', 'ANT', 'XAU', 'GOOGL', 'ZHIPU'];
const text = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// api: { fetch?, now?, want?() -> tickers he has on his list }
module.exports = function createWire(api = {}) {
  const now = api.now || Date.now, go = api.fetch || fetch, stat = {}; let next = 0;
  const load = async u => { const r = await go(u, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Mozilla/5.0 (dk-quant)' } }); if (!r.ok) throw Error('HTTP ' + r.status); return r; };
  const watched = () => { const l = []; for (const x of [...HOME, ...(api.want?.() || [])]) { const k = String(x).replace(/USDT$/, '').replace(/^ANTHROPIC$/, 'ANT'); if (NAMES[k] && !l.includes(k) && l.length < MOST) l.push(k); } return l; };
  async function google(k) {
    const [q, , stock, zh] = NAMES[k], lang = zh ? 'hl=zh-CN&gl=CN&ceid=CN:zh-Hans' : 'hl=en-US&gl=US&ceid=US:en', s = await (await load('https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:3d') + '&' + lang)).text(), out = [];
    for (const x of s.match(/<item>[\s\S]*?<\/item>/g) || []) {
      const get = t => text(x.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>'))?.[1]), from = get('source'); let en = get('title'); if (from && en.endsWith(' - ' + from)) en = en.slice(0, -from.length - 3); const t = Date.parse(get('pubDate'));
      if (!(t > 0) || !(stock ? STOCKS : CRYPTO).test(from) || DULL.test(en) || !NAMES[k][1].test(en)) continue; out.push({ id: 'g:' + get('guid').slice(-40), t, en, from, about: k });
    }
    return out.sort((a, b) => b.t - a.t).slice(0, 25);
  }
  const pulls = (repo, k) => async () => (await (await load('https://api.github.com/repos/' + repo + '/pulls?state=all&sort=created&direction=desc&per_page=20')).json()).filter(x => !/typo|readme|\bci\b|bump|lint|spelling|link/i.test(x.title)).map(x => ({ id: 'p:' + repo + x.number, t: Date.parse(x.created_at), en: `New proposal or change submitted to ${repo}: ${text(x.title)}`, from: 'GitHub', about: k }));
  const forum = (host, k, good) => async () => (await (await load('https://' + host + '/latest.json?order=created')).json()).topic_list.topics.filter(good).map(x => ({ id: 'f:' + host + x.id, t: Date.parse(x.created_at), en: `Discussion opened on the ${k === 'BTC' ? 'Bitcoin' : 'Zcash'} developers' forum: ${text(x.title)}`, from: k === 'BTC' ? 'Delving Bitcoin' : 'Zcash Forum', about: k }));
  const ROUND = 40 * MIN, first = [['bips', pulls('bitcoin/bips', 'BTC')], ['zips', pulls('zcash/zips', 'ZEC')], ['delving', forum('delvingbitcoin.org', 'BTC', x => x.views >= 150 || x.posts_count >= 4)], ['zforum', forum('forum.zcashcommunity.com', 'ZEC', x => /\bZIPs?\b|\bNU\d|quantum|upgrade|\bvote|poll|vulnerab|halving|burn|emergency/i.test(x.title) && !/grant application/i.test(x.title))]];
  const due = new Map();
  // One question each call, the one longest overdue; called once a minute, more often at the start.
  async function pull() {
    const t = now(), l = [...first.map(([k, f]) => [k, f, ROUND]), ...watched().map(k => [k, () => google(k), EVERY])].filter(([k]) => t >= (due.get(k) || 0)).sort((a, b) => (due.get(a[0]) || 0) - (due.get(b[0]) || 0)).slice(0, 3), out = [];
    for (const [k, f, ms] of l) { due.set(k, t + ms); try { const x = await f(); stat[k] = x.length; out.push(...x); } catch (e) { stat[k] = e.message.slice(0, 60); due.set(k, t + 2 * ms); } }
    return out.filter(x => x.t > 0 && x.en.length > 12).map(x => ({ ...x, en: x.en.slice(0, 300) }));
  }
  const named = s => Object.keys(NAMES).filter(k => watched().includes(k) && NAMES[k][1].test(s) && (k !== 'BTC' && k !== 'ETH' && k !== 'XAU' || /quantum|\b[BE]IP[- ]?\d|soft fork|hard fork/i.test(s)));
  return { pull, named, watched, status: () => stat };
};
