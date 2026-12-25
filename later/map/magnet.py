#!/usr/bin/env python3
"""Is the price drawn to where the map has most? Every four hours: more liquidation prices within 0.5 to 2.5% above, or below? And then: which
side is reached first (1.5% away), and where is the price after 4 and 24 hours? If the zones pulled, the fuller side would come first
more often. First 8 months and last 4 apart.   python3 magnet.py -> magnet.json (needs result.json of map.py)"""
import json, os
import numpy as np
from scipy.stats import spearmanr
from map import bars, run, LEV, TEST, COINS, HERE

def study(coin, known):
    f = bars(coin); warm, split = 288 * 30, len(f) - 288 * TEST; at = np.arange(warm, len(f) - 289, 48); _, m, keep = run(f, known['turn'], set(at.tolist())); w = np.array([known['weights'][str(l)] for l in LEV]); h, l, c = (np.log(f[k].to_numpy()) for k in ('h', 'l', 'c')); R = []
    for i in at:
        d = np.tensordot(w, keep[i], axes=(0, 1)); r = m.row(c[i]); up, down = d[1, r + 5:r + 26].sum(), d[0, r - 25:r - 4].sum(); hi, lo = h[i + 1:i + 289] >= c[i] + .015, l[i + 1:i + 289] <= c[i] - .015; a, b = (int(x.argmax()) if x.any() else 999 for x in (hi, lo)); R.append((i, np.log((up + 1e6) / (down + 1e6)), 0 if a == b else 1 if a < b else -1, c[i + 48] - c[i], c[i + 288] - c[i], c[i] - c[i - 288]))
    R = np.array(R); o = {}
    for name, k in (('first 8 months', R[:, 0] < split), ('last 4 months', R[:, 0] >= split)):
        x = R[k]; hit = x[x[:, 2] != 0]; q = np.quantile(np.abs(hit[:, 1]), .67); clear = hit[np.abs(hit[:, 1]) >= q]; days = (clear[:, 0] // 288).astype(int); rng = np.random.default_rng(2); u = np.unique(days); win = (np.sign(clear[:, 1]) == clear[:, 2]).astype(float); idx = {v: np.flatnonzero(days == v) for v in u}; b = [win[np.concatenate([idx[v] for v in rng.choice(u, len(u))])].mean() for _ in range(1000)]
        # the day's own move makes one side fuller (after a fall there is more above); does the map say more than "it will turn round"?
        turn = np.mean(np.sign(-clear[:, 5]) == clear[:, 2]); res = lambda y: y - np.polyval(np.polyfit(x[:, 5], y, 1), x[:, 5])
        o[name] = {'looks': int(len(x)), 'one side much fuller': int(len(clear)), 'the fuller side was reached first %': round(100 * float(win.mean())), 'range': [round(100 * float(v)) for v in np.percentile(b, [2.5, 97.5])], 'by "the day turns round" alone %': round(100 * float(turn)), 'rank correlation with the next 4 hours': round(float(spearmanr(res(x[:, 1]), res(x[:, 3]))[0]), 3), 'with the next 24 hours': round(float(spearmanr(res(x[:, 1]), res(x[:, 4]))[0]), 3)}
    return o
if __name__ == '__main__':
    known = json.load(open(os.path.join(HERE, 'result.json'))); out = {c: study(c, known[c]) for c in COINS if c in known}; json.dump(out, open(os.path.join(HERE, 'magnet.json'), 'w'), indent=1); print(json.dumps(out, indent=1))
