#!/usr/bin/env python3
"""Is it worth watching spot trades as well? The terminal's CVD counts Binance's perpetuals only. Here: Binance spot (taker bought minus sold)
beside the perpetuals and open interest, one year, BTC and ETH.
  1. how large spot is and how much its net buying goes with that of the perpetuals; what it explains of the price beyond them and OI
  2. can perpetual CVD and OI alone tell whether a move of 1% was driven by spot?
  3. do moves with much spot behind them last longer? Dated at the minute in which the hour's move reaches 1% (known then), two hours apart.
     Cuts are thirds of the first 8 months; the last 4 are the test.   python3 spot.py -> result.json"""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import data as D; from data import candles, interest, COINS
HERE = os.path.dirname(os.path.abspath(__file__)); TEST = 120

def spot(coin, months=13):
    s = coin + 'USDT'; end = pd.Timestamp.now('UTC').tz_localize(None).normalize(); first = end.to_period('M'); base = 'https://data.binance.vision/data/spot/'
    jobs = [(f'{base}monthly/klines/{s}/1m/{s}-1m-{first - i}.zip', f'{D.DATA}/spot/{s}-1m-{first - i}.zip') for i in range(1, months + 1)] + [(f'{base}daily/klines/{s}/1m/{s}-1m-{d:%Y-%m-%d}.zip', f'{D.DATA}/spot/{s}-1m-{d:%Y-%m-%d}.zip') for d in pd.date_range(first.start_time, end - pd.Timedelta(days=1))]
    with D.ThreadPoolExecutor(6) as p: files = [f for f in p.map(lambda j: D.fetch(*j), jobs) if f]
    d = pd.concat([D.read(f, ['t', 'o', 'h', 'l', 'c', 'v', 'end', 'usd', 'n', 'bv', 'busd', 'x'])[['t', 'c', 'usd', 'busd']] for f in files]).astype(float); d['t'] = np.where(d.t > 1e14, d.t // 1000, d.t); d = d.drop_duplicates('t').sort_values('t'); d.index = pd.to_datetime(d.t, unit='ms'); d['net'] = 2 * d.busd - d.usd; return d[['c', 'usd', 'net']].asfreq('min')

def r2(X, y): X = np.column_stack([np.ones(len(y))] + X); b = np.linalg.lstsq(X, y, rcond=None)[0]; return 1 - ((y - X @ b) ** 2).sum() / ((y - y.mean()) ** 2).sum()

def study(coin):
    p, s = candles(coin, 13), spot(coin); start = max(p.index[0], s.index[0], p.index[-1] - pd.Timedelta(days=365)); p = p[p.index >= start]; oi = interest(coin, start.normalize(), p.index[-1].normalize()).reindex(p.index, method='ffill', limit=15).interpolate(limit_direction='both'); s = s.reindex(p.index); d = pd.DataFrame({'c': p.c, 'pn': p.net, 'pu': p.usd, 'sn': s.net, 'su': s.usd, 'oi': oi}).ffill(); cut = d.index[-1] - pd.Timedelta(days=TEST)
    o = {'from': str(start), 'to': str(d.index[-1]), 'spot trading as a share of the perpetuals %': round(100 * d.su.sum() / d.pu.sum(), 1)}
    for w in ('5min', '1h', '4h'):
        g = d.resample(w).agg({'c': 'last', 'pn': 'sum', 'sn': 'sum', 'oi': 'last'}); g['r'] = np.log(g.c).diff(); g['o'] = np.log(g.oi).diff(); g['nx'] = g.r.shift(-1); g = g.dropna(); z = lambda x: np.clip(x / x.std(), -6, 6).to_numpy(); r = z(g.r)
        o[w] = {'net buying spot with perpetuals, correlation': round(float(np.corrcoef(z(g.sn), z(g.pn))[0, 1]), 2), 'opposite sign %': round(100 * float((np.sign(g.sn) != np.sign(g.pn)).mean())), 'price explained by perpetual CVD and OI %': round(100 * r2([z(g.pn), z(g.o), z(g.pn) * z(g.o)], r), 1), 'with spot %': round(100 * r2([z(g.pn), z(g.o), z(g.pn) * z(g.o), z(g.sn)], r), 1), 'by spot alone %': round(100 * r2([z(g.sn)], r), 1), 'next period explained by perpetual CVD and OI %': round(100 * r2([z(g.pn), z(g.o)], z(g.nx)), 2), 'next, with spot %': round(100 * r2([z(g.pn), z(g.o), z(g.sn)], z(g.nx)), 2)}
    c = np.log(d.c.to_numpy()); m = c[60:] - c[:-60]; at, last = [], -999
    for i in np.flatnonzero(np.abs(m) >= .01) + 60:
        if i - last >= 120 and i + 1440 < len(c): at.append(i)
        last = i if i - last >= 120 else last
    at = np.array(at); C = {k: np.concatenate([[0], np.cumsum(d[k].to_numpy())]) for k in ('pn', 'pu', 'sn', 'su')}; over = lambda k: C[k][at + 1] - C[k][at - 59]; up = np.sign(c[at] - c[at - 60]); O = np.log(d.oi.to_numpy())
    # behind: net buying in the move's direction as a share of what was traded there, so that spot and perpetuals can be compared
    e = pd.DataFrame({'t': d.index[at], 'up': up, 'spot': up * over('sn') / over('su'), 'perp': up * over('pn') / over('pu'), 'oi': O[at] - O[at - 60]}); e['more'] = e.spot - e.perp
    for h in (60, 240, 1440): e[h] = 100 * up * (c[at + h] - c[at])
    old, new = e[e.t < cut], e[e.t >= cut]; a, b = old.spot.quantile([1 / 3, 2 / 3]); f = lambda x: np.column_stack([np.ones(len(x)), x.perp, x.oi, x.perp * x.oi]); k = np.linalg.lstsq(f(old), old.spot, rcond=None)[0]; guess = f(new) @ k
    o['moves of 1%'] = {'first 8 months': len(old), 'last 4 months': len(new), 'spot side guessed from perpetual CVD and OI, correlation on the last 4': round(float(np.corrcoef(guess, new.spot)[0, 1]), 2), 'spot went against the move %': round(100 * float((e.spot < 0).mean()))}
    rng = np.random.default_rng(4)
    def say(x):
        days = x.t.dt.normalize().to_numpy(); u = np.unique(days); v = {'moves': len(x)}; ix = {q: np.flatnonzero(days == q) for q in u}
        for h in (60, 240, 1440): y = x[h].to_numpy(); bs = [y[np.concatenate([ix[q] for q in rng.choice(u, len(u))])].mean() for _ in range(600)]; v[f'on after {h // 60} h, mean %'] = [round(float(y.mean()), 2)] + [round(float(q), 2) for q in np.percentile(bs, [2.5, 97.5])]; v[f'went on, {h // 60} h, % of moves'] = round(100 * float((y > 0).mean()))
        return v
    for name, x in (('first 8 months', old), ('last 4 months', new)):
        o[name] = {'little spot behind it': say(x[x.spot <= a]), 'much spot behind it': say(x[x.spot >= b]), 'OI rose': say(x[x.oi > 0]), 'OI fell': say(x[x.oi <= 0]), 'much spot, OI fell': say(x[(x.spot >= b) & (x.oi <= 0)]), 'little spot, OI rose': say(x[(x.spot <= a) & (x.oi > 0)]), 'rank correlation of spot with the next 4 h': round(float(x.spot.rank().corr(x[240].rank())), 3), 'the same, 24 h': round(float(x.spot.rank().corr(x[1440].rank())), 3)}
    return o
if __name__ == '__main__': out = {c: study(c) for c in COINS}; json.dump(out, open(os.path.join(HERE, 'result.json'), 'w'), indent=1); print(json.dumps(out, indent=1))
