#!/usr/bin/env python3
"""What does it cost to be late? Leaders' fills in BTC and ETH (out of replay.cjs's cache) against Binance's single trades: how far the
price had gone on in their direction after 1, 3, 10 and 30 seconds, beyond where it stood at the moment of the fill. Taken as the cost of
copying: the drift of 3 seconds plus half a spread and a little depth (0.01%).   python3 drift.py SAMPLE -> drift.json"""
import glob, json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from data import trades, COINS
HERE = os.path.dirname(os.path.abspath(__file__)); LATE = (1, 3, 10, 30); out = {'slip': {}}
F = [f for p in glob.glob(os.path.join(sys.argv[1], 'cache', 'f-*.json')) for f in json.load(open(p))]
for coin in COINS:
    d = pd.DataFrame([(f['time'], 1 if f['side'] == 'B' else -1, float(f['px']) * float(f['sz'])) for f in F if f['coin'] == coin], columns=['t', 'side', 'usd']); d['day'] = pd.to_datetime(d.t, unit='ms').dt.strftime('%Y-%m-%d'); r = []
    for day, g in d.groupby('day'):
        if not os.path.exists(f"{os.environ.get('DK_DATA', os.path.expanduser('~/data'))}/agg/{coin}USDT-aggTrades-{day}.zip"): continue
        a = trades(coin, day); t, p = a.t.to_numpy(), a.p.to_numpy(); i0 = np.searchsorted(t, g.t.to_numpy()) - 1; ok = i0 >= 0; g = g[ok]; p0 = p[i0[ok]]
        r.append(np.column_stack([g.usd] + [g.side * (p[np.minimum(len(p) - 1, np.searchsorted(t, g.t.to_numpy() + s * 1000))] / p0 - 1) for s in LATE]))
    if not r: continue
    r = np.concatenate(r); usd = np.minimum(r[:, 0], 1e6); m = [(r[:, k + 1] * usd).sum() / usd.sum() for k in range(len(LATE))]; out[coin] = {'fills': len(r), **{f'after {s} s, %': round(100 * float(v), 4) for s, v in zip(LATE, m)}, 'after 3 s, plain mean, %': round(100 * float(r[:, 2].mean()), 4)}; out['slip'][coin] = round(max(0, float(m[1])) + .0001, 6)
json.dump(out, open(os.path.join(HERE, 'drift.json'), 'w'), indent=1); print(json.dumps(out, indent=1))
