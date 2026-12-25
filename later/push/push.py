#!/usr/bin/env python3
"""How much net buying (selling) came with a move of 0.5, 1 or 2%? Binance's perpetuals, 1m candles of two years.

From a start every 15 minutes, the first time the price is x% higher (lower) within four hours; what the takers had bought minus sold by
then. Not the order book: standing orders are pulled or moved when the price moves; how much too high the book is, is measured too.
Every number is what came WITH such moves; that the buying caused all of them is not shown (news moves the price too).

  python3 push.py            the study: tables, the rule and its test on months it has not seen -> result.json
  python3 push.py BTC 49687  what a move from the last price to there would take, by the last day's trading (rule out of result.json)"""
import glob, json, os, sys, urllib.request
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from data import candles, read, fetch, BASE, DATA, COINS

HERE = os.path.dirname(os.path.abspath(__file__)); H = 240; Q = (.1, .25, .5, .75, .9); SIZES = (.3, .5, .75, 1, 1.5, 2, 3); POWER = 1.2; TEST = 150

def moves(d, x, every=15):
    """One row for each start: was it reached within H minutes, after how many, with how much net and gross; and what the market was like:
    vol = dollars a minute over the last day, day = usual size of an hourly move in that day, in %."""
    h, l, c, net, usd = (d[k].to_numpy() for k in ('h', 'l', 'c', 'net', 'usd')); n = len(d); cn, cu = np.insert(np.cumsum(net), 0, 0), np.insert(np.cumsum(usd), 0, 0)
    vol = pd.Series(usd).rolling(1440).mean().to_numpy(); r = pd.Series(np.log(c)).diff(60).abs().rolling(1440).mean().to_numpy() * 100; rows = []
    for up in (1, -1):
        for i in range(1500, n - H - 1, every):
            p = c[i]; w = h[i + 1:i + 1 + H] >= p * (1 + x / 100) if up > 0 else l[i + 1:i + 1 + H] <= p * (1 - x / 100); k = int(w.argmax())
            rows.append((i, up, 1, k + 1, up * (cn[i + 2 + k] - cn[i + 1]), cu[i + 2 + k] - cu[i + 1], vol[i], r[i]) if w[k] else (i, up, 0, 0, 0, 0, vol[i], r[i]))
    m = pd.DataFrame(rows, columns=['i', 'up', 'hit', 'min', 'net', 'usd', 'vol', 'day']); m['t'] = d.index[m.i]; m['x'] = x; return m

unit = lambda m: m.vol * (m.x / m.day) ** POWER  # the rule: grows with the day's trading and with the move measured in usual hourly moves

def summary(g): return dict(n=len(g), minutes=int(g['min'].median()), against=round(100 * (g.net < 0).mean(), 1), **{f'q{int(q * 100)}': round(g.net.quantile(q) / 1e6, 1) for q in Q})

def study():
    out = {}
    for coin in COINS:
        d = candles(coin); end = d.index[-1]; m = pd.concat([moves(d, x) for x in SIZES]); recent = m.t >= end - pd.Timedelta(days=90); o = out[coin] = {'upto': str(end)[:16], 'reached %': {str(x): round(100 * g.hit.mean()) for x, g in m[recent].groupby('x')}}
        m = m[m.hit == 1]; recent = m.t >= end - pd.Timedelta(days=90)
        o['last 90 days, million dollars net'] = {f'{"up" if u > 0 else "down"} {x}%': summary(g) for (u, x), g in m[recent].groupby(['up', 'x'])}
        r = m[recent & (m.x == 1)]; hour = r.t.dt.hour; ny = hour.between(13, 20) & (r.t.dt.dayofweek < 5)
        o['1%, last 90 days, by'] = {'within 5 minutes': summary(r[r['min'] <= 5]), '5 to 30 minutes': summary(r[r['min'].between(6, 30)]), 'slower': summary(r[r['min'] > 30]), 'New York hours, weekdays': summary(r[ny]), 'weekend': summary(r[r.t.dt.dayofweek >= 5]), 'the rest': summary(r[~ny & (r.t.dt.dayofweek < 5)])}
        tr, te = m[m.t < end - pd.Timedelta(days=TEST)], m[m.t >= end - pd.Timedelta(days=TEST)]; rule = {str(x): [round(float(v), 3) for v in (g.net / unit(g)).quantile(list(Q))] for x, g in tr.groupby('x')}; o['rule'] = rule; test = {}
        for x, g in te.groupby('x'):
            q, k = rule[str(x)], unit(g); test[str(x)] = {'n': len(g), 'in the middle half %': round(100 * ((g.net > q[1] * k) & (g.net < q[3] * k)).mean()), 'in 10-90 %': round(100 * ((g.net > q[0] * k) & (g.net < q[4] * k)).mean()), 'median real': round(g.net.median() / 1e6, 1), 'median said': round((q[2] * k).median() / 1e6, 1)}
        o[f'test on the last {TEST} days'] = test; o['book'] = book(coin, m, d)
    json.dump(out, open(os.path.join(HERE, 'result.json'), 'w'), indent=1); return out

def book(coin, m, d):
    """Binance keeps what stood in its own book within 1% and 2% twice a minute: that against the net buying that was needed."""
    l = []
    for day in pd.date_range(d.index[-1].normalize() - pd.Timedelta(days=149), d.index[-1].normalize()):
        s = coin + 'USDT'; f = fetch(f'{BASE}daily/bookDepth/{s}/{s}-bookDepth-{day:%Y-%m-%d}.zip', f'{DATA}/depth/{s}-bookDepth-{day:%Y-%m-%d}.zip')
        if f: l.append(read(f, ['t', 'pct', 'depth', 'usd']))
    b = pd.concat(l); b['t'] = pd.to_datetime(b.t).dt.floor('min'); b = b.groupby(['t', 'pct']).usd.mean().unstack(); o = {}
    for x in (1, 2):
        for u in (1, -1): g = m[(m.x == x) & (m.up == u)]; s = b[float(u * x)].reindex(g.t).to_numpy(); ok = s > 0; o[f'{"up" if u > 0 else "down"} {x}%'] = {'n': int(ok.sum()), 'stood there, median': round(float(np.median(s[ok])) / 1e6, 1), 'net needed, median': round(float(g.net[ok].median()) / 1e6, 1), 'needed as a share of the book, median': round(float(np.median(g.net.to_numpy()[ok] / s[ok])), 2)}
    return o

def now(coin, to):
    """By the last 24 hours of trading, from Binance or, where it is closed to you, from OKX's candles for the price and the archive's last day for the volume."""
    rule = json.load(open(os.path.join(HERE, 'result.json')))[coin]['rule']
    try: k = np.array(json.load(urllib.request.urlopen(f'https://fapi.binance.com/fapi/v1/klines?symbol={coin}USDT&interval=1m&limit=1500', timeout=10)), float); price, vol, c = k[-1, 4], k[-1440:, 7].mean(), k[:, 4]; src = 'now'
    except Exception:
        d = candles(coin, 1); vol, c = d.usd[-1440:].mean(), d.c.to_numpy()[-1500:]; src = 'volume of ' + str(d.index[-1])[:10]
        ask = urllib.request.Request(f'https://www.okx.com/api/v5/market/ticker?instId={coin}-USDT-SWAP', headers={'User-Agent': 'Mozilla/5.0'})
        price = float(json.load(urllib.request.urlopen(ask, timeout=10))['data'][0]['last'])
    day = np.abs(np.log(c[60:] / c[:-60]))[-1440:].mean() * 100; x = abs(to / price - 1) * 100; k = vol * (x / day) ** POWER; xs = [float(s) for s in rule]
    q = [np.interp(x, xs, [rule[s][i] for s in rule]) * k / 1e6 for i in range(5)]
    print(f'{coin} {price:g} -> {to:g}: {"+" if to > price else "-"}{x:.2f}%  ({src}; usual hourly move {day:.2f}%, {vol * 1440 / 1e9:.1f} billion a day)'); print(f'net {"buying" if to > price else "selling"} on Binance: about {q[2]:.0f} million dollars; half of the time {max(0, q[1]):.0f} to {q[3]:.0f}, nine out of ten below {q[4]:.0f}' + ('' if .2 <= x <= 3.5 else '  (outside of what was studied)'))

if __name__ == '__main__':
    if len(sys.argv) == 3: now(sys.argv[1].upper(), float(sys.argv[2]))
    else: print(json.dumps(study(), indent=1))
