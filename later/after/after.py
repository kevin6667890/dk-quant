#!/usr/bin/env python3
"""After a large liquidation: how much further does the price go, and how much of it comes back in 1, 5, 15 and 60 minutes?

Events: liquidations at Gate (a year, gate.py): the first minute in which one side lost a certain sum within five minutes.
Prices: Binance's 1m candles. Each event is held against TWINS: minutes of the same coin and quarter of the year without such an event,
with about the same move in the 5 minutes before, about the same volume and a day that moves about as much. A price that has just
fallen hard often bounces anyway; only what goes beyond the twins has to do with the liquidations. Found on the first 8 months, looked
at again on the last 4, which had no part in choosing anything.

A second list starts when the wave is over instead (its "twins" are zeros: only the plain result).

  python3 after.py              -> result.json
  python3 after.py events.csv   the same for events of your own: lines of ms,coin,long or short,dollars (stops that were hit, for example)"""
import json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import gate; from data import candles, COINS

HERE = os.path.dirname(os.path.abspath(__file__)); AFTER = (1, 5, 15, 60); COST = .1  # % for in and out, taker fees and the spread
LEVELS = {'BTC': (1e5, 5e5, 2e6), 'ETH': (1e5, 5e5, 2e6)}; SPLIT = 120  # days kept apart at the end

def events(rows, least, quiet=False):
    """[minute, side, dollars so far]: the first minute in which one side has lost `least` within five minutes; then half an hour must pass
    with less before the next one. Dated when it could be known, not at its largest minute: that one is known only afterwards.
    quiet: dated at the end of the wave instead, the first minute in which the five minutes hold less than a tenth of the most they held."""
    d = pd.DataFrame(rows, columns=['t', 'side', 'usd']); d['m'] = pd.to_datetime(d.t, unit='s').dt.floor('min'); out = []
    for s, x in d.groupby('side'):
        v = x.groupby('m').usd.sum().asfreq('min', fill_value=0.).rolling(5).sum(); last = None
        for m in v.index[v >= least]:
            if last is None or m - last > pd.Timedelta(minutes=30):
                if not quiet: out.append((m, s, v[m]))
                else:
                    w = v[m:m + pd.Timedelta(hours=6)]; e = w.index[(w < w.cummax() * .1).to_numpy()]
                    if len(e): out.append((e[0], s, w[:e[0]].max()))
            last = m
    return pd.DataFrame(out, columns=['m', 'side', 'usd']).sort_values('m').reset_index(drop=True)

def frame(d):
    c = np.log(d.c); f = pd.DataFrame({'c': d.c, 'h': d.h, 'l': d.l, 'before': (c - c.shift(6)) * 100, 'usual': c.diff(5).abs().rolling(1440).mean() * 100, 'busy': d.usd.rolling(5).sum() / d.usd.rolling(1440).mean() / 5}, index=d.index)
    f['z'] = f.before / f.usual; f['lb'] = np.log(f.busy.clip(lower=.01)); return f

def path(d, i, side):
    """What followed minute i, in %, + is back up after longs went (back down after shorts): (after 1, 5, 15, 60 minutes; furthest further
    move against it within 5 and 60 minutes; the fall of the 5 minutes before it, as a positive number)."""
    c, h, l = d; p = c[i]; r = [side * (c[i + k] / p - 1) * 100 for k in AFTER]; far = [(1 - l[i + 1:i + 1 + k].min() / p) * 100 if side > 0 else (h[i + 1:i + 1 + k].max() / p - 1) * 100 for k in (5, 60)]
    return r + [max(0, x) for x in far] + [-side * (p / c[i - 6] - 1) * 100]

NAMES = [f'back after {k} min' for k in AFTER] + ['further within 5 min', 'further within 60 min', 'move before']

def study(coin, e, d, rng, alone=False):
    f = frame(d); a = tuple(f[k].to_numpy() for k in ('c', 'h', 'l')); pos = f.index.get_indexer(e.m); ok = (pos > 1500) & (pos < len(f) - 61); e, pos = e[ok], pos[ok]
    z, lb, lu = f.z.to_numpy(), f.lb.to_numpy(), np.log(f.usual.to_numpy()); near = np.zeros(len(f), bool)
    for i in pos: near[i:i + 31] = True  # a twin may well be followed by such an event: whoever stands there does not know it either
    q = (f.index.year * 4 + f.index.quarter).to_numpy(); free = {k: np.flatnonzero((q == k) & ~near & (np.arange(len(f)) > 1500) & (np.arange(len(f)) < len(f) - 61)) for k in np.unique(q[pos])}; ev, tw = [], []
    for i, s in zip(pos, e.side):
        if alone: ev.append([f.index[i], s] + path(a, i, s)); tw.append([0.] * len(NAMES)); continue
        if s * z[i] > -.5: continue  # the price did not go against them just before: nothing to compare
        k = free[q[i]]; w = k[(np.abs(z[k] - z[i]) < .15 * abs(z[i])) & (np.abs(lb[k] - lb[i]) < .35) & (np.abs(lu[k] - lu[i]) < .25)]
        if len(w) < 5: w = k[(np.abs(z[k] - z[i]) < .3 * abs(z[i])) & (np.abs(lb[k] - lb[i]) < .7) & (np.abs(lu[k] - lu[i]) < .4)]
        if len(w) < 5: continue
        ev.append([f.index[i], s] + path(a, i, s)); tw.append(np.mean([path(a, j, s) for j in rng.choice(w, min(20, len(w)), replace=False)], axis=0))
    return pd.DataFrame(ev, columns=['t', 'side'] + NAMES), pd.DataFrame(tw, columns=NAMES)

def say(ev, tw, rng):
    """Means and medians of the events, the twins' mean, and the difference with a 95% range (drawn again by days, since events of one day go together)."""
    o = {'events': len(ev), 'days': int(ev.t.dt.date.nunique())}
    if len(ev) < 15: return o
    day = ev.t.dt.date.to_numpy(); days = np.unique(day); at = {k: np.flatnonzero(day == k) for k in days}
    for n in NAMES:
        x, y = ev[n].to_numpy(), tw[n].to_numpy(); diff = x - y; b = [diff[np.concatenate([at[k] for k in rng.choice(days, len(days))])].mean() for _ in range(1000)]
        o[n] = {'median': round(float(np.median(x)), 3), 'mean': round(float(x.mean()), 3), 'twins': round(float(y.mean()), 3), 'more than twins': round(float(diff.mean()), 3), 'range': [round(float(v), 3) for v in np.percentile(b, [2.5, 97.5])]}
    drop = ev['move before'].to_numpy(); o['half of the move is back within an hour, % of events'] = round(100 * float((ev['back after 60 min'] >= drop / 2).mean())); r = ev['back after 5 min'] - COST; o['bought at the minute\'s close, sold 5 min later, after costs'] = {'mean %': round(float(r.mean()), 3), 'wins %': round(100 * float((r > 0).mean()))}
    r = ev['back after 60 min'] - COST; o['the same, sold after 60 min'] = {'mean %': round(float(r.mean()), 3), 'wins %': round(100 * float((r > 0).mean()))}; return o

def main(own=None):
    out = {}
    for coin in COINS:
        d = candles(coin, 13); cut = d.index[-1] - pd.Timedelta(days=SPLIT); out[coin] = {'upto': str(d.index[-1])[:16]}
        rows = [r[:3] for r in gate.load(coin)] if own is None else [(int(t) // 1000, 1 if s.strip() == 'long' else -1, float(u)) for t, c, s, u in (l.split(',') for l in open(own) if l[0].isdigit()) if c == coin]
        for least in LEVELS[coin] if own is None else (0,):
            rng = np.random.default_rng(1); ev, tw = study(coin, events(rows, least), d, rng); o = out[coin][f'from {least / 1e4:g} wan dollars'] = {}; qe, qt = study(coin, events(rows, least, True), d, rng, True)
            for name, m in (('first 8 months', ev.t < cut), ('last 4 months', ev.t >= cut)):
                for s, w in ((1, 'longs liquidated'), (-1, 'shorts liquidated')): k = (m & (ev.side == s)).to_numpy(); o[f'{name}, {w}'] = say(ev[k].reset_index(drop=True), tw[k].reset_index(drop=True), rng)
            for name, late in (('first 8 months', False), ('last 4 months', True)):
                for s, w in ((1, 'longs liquidated'), (-1, 'shorts liquidated')): k = (((qe.t >= cut) == late) & (qe.side == s)).to_numpy(); o[f'after the wave is over, {name}, {w}'] = say(qe[k].reset_index(drop=True), qt[k].reset_index(drop=True), rng)
    if own is None: json.dump(out, open(os.path.join(HERE, 'result.json'), 'w'), indent=1)
    return out

if __name__ == '__main__': print(json.dumps(main(sys.argv[1] if len(sys.argv) > 1 else None), indent=1))
