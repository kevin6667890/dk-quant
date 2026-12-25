#!/usr/bin/env python3
"""Where the liquidation prices of the whole market may be, worked out from public numbers, and whether that is any good.

How: when open interest (Binance, every 5 minutes) grows, somebody opened at about that price, as much long as short. With a leverage L and a
maintenance margin of 0.5% the long goes at p(1 - 1/L + .005), the short at p(1 + 1/L - .005). Kept for each leverage apart: price rows of
0.1% with what would go there. A price that comes by takes its rows away; when open interest falls, every row shrinks alike; and a part of
each day's trading (TURN) counts as positions closed and opened again at the price of the moment.
How much of each leverage there is nobody says. So it is learned: the weights with which the rows swept by the price fit the liquidations
that really happened at Gate (gate.py), on the first 8 months. The last 4 months had no part in it and are the test:
  1. sizes: does the swept amount say how much is liquidated in an hour, beyond what the price move and the trading say alone?
  2. places: of the rows the price reached in the next 24 hours, were more dollars liquidated where the map had more than it usually has at that distance?
  3. against the truth: Hyperliquid's real liquidation prices of this moment, as our own server shows them.

  python3 map.py                 -> result.json
  node now.cjs /tmp/live.json && python3 map.py now /tmp/live.json     the map of this moment -> now.json"""
import json, os, sys
import numpy as np, pandas as pd
from scipy.optimize import nnls
from scipy.stats import spearmanr
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import gate; from data import candles, interest, COINS

HERE = os.path.dirname(os.path.abspath(__file__)); LEV = (5, 10, 20, 33, 50, 100); MM = .005; STEP = .001; TURNS = (0, .1, .2, .4, .7, 1); TEST = 120

def bars(coin, days=365):
    d = candles(coin, 14); f = d.resample('5min').agg({'o': 'first', 'h': 'max', 'l': 'min', 'c': 'last', 'usd': 'sum', 'net': 'sum'}); start = f.index[-1] - pd.Timedelta(days=days + 30)
    oi = interest(coin, start.normalize(), f.index[-1].normalize()); f = f[f.index >= start]; f['oi'] = oi.reindex(f.index, method='ffill', limit=12); f['oi'] = f.oi.interpolate(limit_direction='both'); return f

class Map:
    def __init__(s, lo, hi, turn): s.g = np.arange(np.log(lo), np.log(hi), STEP); s.M = np.zeros((2, len(LEV), len(s.g))); s.turn = turn; s.off = [[np.log(1 - 1 / L + MM) for L in LEV], [np.log(1 + 1 / L - MM) for L in LEV]]
    def row(s, x): return min(len(s.g) - 1, max(0, int(round((x - s.g[0]) / STEP))))
    def step(s, h, l, c, usd, oi, was):
        """Takes away what the bar went through, then opens and closes. Back: dollars swept, by side and leverage."""
        a, b = s.row(np.log(l)), s.row(np.log(h)); out = np.array([s.M[0, :, a:].sum(1), s.M[1, :, :b + 1].sum(1)]); s.M[0, :, a:] = 0; s.M[1, :, :b + 1] = 0
        d = (oi - was) * c; new = max(0, d) + s.turn * usd; gone = (max(0, -d) + s.turn * usd) / max(1, was * c); s.M *= max(0, 1 - gone); x = np.log(c)
        for side in (0, 1):
            for k, o in enumerate(s.off[side]): s.M[side, k, s.row(x + o)] += new
        return out

def run(f, turn, snaps=None):
    m = Map(f.l.min() * .7, f.h.max() * 1.35, turn); h, l, c, u, oi = (f[k].to_numpy() for k in ('h', 'l', 'c', 'usd', 'oi')); S = np.zeros((len(f), 2, len(LEV))); keep = {}
    for i in range(1, len(f)):
        S[i] = m.step(h[i], l[i], c[i], u[i], oi[i], oi[i - 1])
        if snaps is not None and i in snaps: keep[i] = m.M.astype(np.float32).copy()
    return S, m, keep

def hits(coin, f):
    """Real liquidations at Gate in dollars: by 5-minute bar and side, and as a list [bar, side, log price, dollars]."""
    r = np.array([x[:4] for x in gate.load(coin)], float); i = f.index.get_indexer(pd.to_datetime(r[:, 0], unit='s').floor('5min')); ok = i >= 0; r, i = r[ok], i[ok]; k = np.argsort(i, kind='stable'); r, i = r[k], i[k]; side = (r[:, 1] < 0).astype(int)
    y = np.zeros((len(f), 2)); np.add.at(y, (i, side), r[:, 2]); return y, np.column_stack([i, side, np.log(r[:, 3]), r[:, 2]])

def hourly(a): n = len(a) // 12 * 12; return a[:n].reshape(n // 12, 12, *a.shape[1:]).sum(1)

def ols(X, y, T): b = np.linalg.lstsq(np.column_stack([np.ones(T.sum()), X[T]]), y[T], rcond=None)[0]; return np.column_stack([np.ones(len(X)), X]) @ b
def r2(y, p): return 1 - ((y - p) ** 2).sum() / ((y - y.mean()) ** 2).sum()

def study(coin):
    f = bars(coin); y, L = hits(coin, f); warm = 288 * 30; split = len(f) - 288 * TEST; Y = hourly(y); hrs = np.arange(len(Y)) * 12; tr = (hrs >= warm) & (hrs < split); te = hrs >= split; best = None
    for turn in TURNS:
        S, _, _ = run(f, turn); H = hourly(S); A = np.concatenate([H[tr, 0], H[tr, 1]]); b = np.concatenate([Y[tr, 0], Y[tr, 1]]); sc = np.sqrt(A.sum(1) + 1e6) # large hours must not decide everything
        w, _ = nnls(A / sc[:, None], b / sc); P = H @ w; q = np.mean([spearmanr(P[tr, s], Y[tr, s])[0] for s in (0, 1)])
        if best is None or q > best[0]: best = (q, turn, w, P)
    q, turn, w, P = best; o = {'turn': turn, 'weights': {str(l): round(float(v / w.sum()), 3) for l, v in zip(LEV, w)}, 'upto': str(f.index[-1])[:16]}
    # 1. sizes
    hh = f.iloc[:len(Y) * 12]; low, high, op = (hourly_ext(hh, k) for k in ('l', 'h', 'o')); usd = hourly(hh.usd.to_numpy()); day_lo = pd.Series(low).rolling(24).min().shift(1).to_numpy(); day_hi = pd.Series(high).rolling(24).max().shift(1).to_numpy(); o['sizes'] = {}
    for s, name in ((0, 'longs'), (1, 'shorts')):
        move = np.log(op / low) if s == 0 else np.log(high / op); new = np.clip(np.log(day_lo / low) if s == 0 else np.log(high / day_hi), 0, None); X = np.column_stack([np.log(move + 1e-4), np.log(usd), np.log(new + 1e-4)]); z = np.log(Y[:, s] + 1e3); good = tr & np.isfinite(X).all(1)
        X = np.nan_to_num(X); p0 = ols(X, z, good); p1 = ols(np.column_stack([X, np.log(P[:, s] + 1e3)]), z, good); o['sizes'][name] = {'hours': int(te.sum()), 'explained by move and trading alone %': round(100 * r2(z[te], p0[te]), 1), 'with the map %': round(100 * r2(z[te], p1[te]), 1), 'rank correlation of map and real': round(float(spearmanr(P[te, s], Y[te, s])[0]), 2), 'of the move alone': round(float(spearmanr(move[te], Y[te, s])[0]), 2)}
    # 2. places, for a map that is 4, 8 and 24 hours old at the end
    o['places'] = {}
    for hours in (4, 8, 24):
        n0 = hours * 12; at = list(range(warm, len(f) - n0, n0)); _, m, keep = run(f, turn, set(at)); res = {'before': [], 'test': []}; width = 3 if hours < 24 else 5 # rows of 0.3% or 0.5%
        for i in at:
            dens = np.tensordot(w, keep[i], axes=(0, 1)); x0 = np.log(f.c.iloc[i]); lo, hi = np.log(f.l.iloc[i + 1:i + n0 + 1].min()), np.log(f.h.iloc[i + 1:i + n0 + 1].max()); a0, b0 = np.searchsorted(L[:, 0], [i + 1, i + n0 + 1]); q = L[a0:b0]
            for s, a, b in ((0, x0 - lo, -1), (1, hi - x0, 1)):
                n = int(a / (width * STEP)) # rows that were reached
                if n < 3: continue
                r0 = m.row(x0); map_ = [dens[s, max(0, r0 - (k + 1) * width):r0 - k * width].sum() if s == 0 else dens[s, r0 + k * width + 1:r0 + (k + 1) * width + 1].sum() for k in range(n)]; z = q[q[:, 1] == s]; dist = b * (z[:, 2] - x0); real = [z[(dist >= k * width * STEP) & (dist < (k + 1) * width * STEP), 3].sum() for k in range(n)]
                if sum(real) > 0 and np.std(map_) > 0: res['before' if i < split else 'test'].append((s, np.log(np.array(map_[:12]) + 1e5), np.log(np.array(real[:12]) + 1e3)))
        o['places'][f'{hours} hours'] = {k: places(v, res['before']) for k, v in res.items()}
    o['_'] = (w, turn); return o

def hourly_ext(f, k): v = f[k].to_numpy(); v = v[:len(v) // 12 * 12].reshape(-1, 12); return v.min(1) if k == 'l' else v.max(1) if k == 'h' else v[:, 0]
def places(v, learn):
    """Further away there is always more, on the map and in life. So each row is held against the usual one at that distance (from the days
    before the test), and each day against its own mean: what is left is only WHERE on that day."""
    A, B = [], []; usual = {}
    for s in (0, 1):
        for k in range(12): l = [(m[k], r[k]) for q, m, r in learn if q == s and len(m) > k]; usual[s, k] = np.mean(l, axis=0) if len(l) >= 8 else None
    day = []
    for s, m, r in v:
        k = [i for i in range(len(m)) if usual[s, i] is not None]
        if len(k) < 3: continue
        a = np.array([m[i] - usual[s, i][0] for i in k]); b = np.array([r[i] - usual[s, i][1] for i in k]); a, b = a - a.mean(), b - b.mean(); A += list(a); B += list(b); day.append((a, b))
    if len(day) < 10: return {'days and sides': len(day)}
    rng = np.random.default_rng(5); boot = [spearmanr(*np.concatenate([np.array(day[i]) for i in rng.integers(0, len(day), len(day))], axis=1))[0] for _ in range(400)]; top = np.mean([b[np.argmax(a)] for a, b in day]); low = np.mean([b[np.argmin(a)] for a, b in day])
    return {'days and sides': len(day), 'rows': len(A), 'rank correlation beyond distance': round(float(spearmanr(A, B)[0]), 2), 'range': [round(float(x), 2) for x in np.percentile(boot, [2.5, 97.5])], 'fullest row: real dollars against the usual': f'{np.exp(top):.2f}x', 'emptiest row': f'{np.exp(low):.2f}x'}

def now(live):
    """The map of this moment, and how it compares with the liquidation prices Hyperliquid really has now (about half of its positions)."""
    known_ = json.load(open(os.path.join(HERE, 'result.json'))); q = json.load(open(live)); out = {'at': pd.to_datetime(q['at'], unit='ms').isoformat()[:16]}
    for coin in COINS:
        f = bars(coin, 90); k = pd.DataFrame(q['k'][coin]).iloc[:, :8].astype(float); k.index = pd.to_datetime(k[0], unit='ms'); oi = pd.Series({pd.to_datetime(x['timestamp'], unit='ms'): float(x['sumOpenInterest']) for x in q['oi'][coin]}); k = k[k.index > f.index[-1]]
        g = pd.DataFrame({'o': k[1], 'h': k[2], 'l': k[3], 'c': k[4], 'usd': k[7], 'net': 0.}); g['oi'] = oi.reindex(g.index, method='ffill'); f = pd.concat([f, g]); f['oi'] = f.oi.ffill(); _, m, _ = run(f, known_[coin]['turn']); w = np.array([known_[coin]['weights'][str(l)] for l in LEV]); dens = np.tensordot(w, m.M, axes=(0, 1)); x0 = np.log(f.c.iloc[-1]); r0 = m.row(x0); hl = q['hl'][coin]['liq']; o = {}; A, B, D = [], [], []
        for s, name in ((0, 'longs, below'), (1, 'shorts, above')):
            rows = []
            for j in range(24): # half percents up to 12%
                a, b = (r0 - (j + 1) * 5, r0 - j * 5) if s == 0 else (r0 + j * 5 + 1, r0 + (j + 1) * 5 + 1); real = sum(x[1 + s] for x in hl if m.g[a] - STEP / 2 <= x[0] / 2000 < m.g[b] - STEP / 2) * 1e3; rows.append((float(np.exp(m.g[a if s == 0 else b])), float(dens[s, a:b].sum()), real))
            o[name] = [{'to': round(p), 'map, million': round(v / 1e6, 1), 'Hyperliquid, million': round(t / 1e6, 1)} for p, v, t in rows]; A += [v for _, v, _ in rows]; B += [t for *_, t in rows]; D += list(range(24))
        rest_ = lambda v: np.log(np.array(v) + 1e5) - np.polyval(np.polyfit(D, np.log(np.array(v) + 1e5), 2), D); o['rank correlation with Hyperliquid, distance taken out'] = round(float(spearmanr(rest_(A), rest_(B))[0]), 2); o['with distance left in'] = round(float(spearmanr(A, B)[0]), 2); out[coin] = o
    json.dump(out, open(os.path.join(HERE, 'now.json'), 'w'), indent=1); return out

if __name__ == '__main__' and len(sys.argv) == 3 and sys.argv[1] == 'now': print(json.dumps(now(sys.argv[2]), indent=1))
elif __name__ == '__main__':
    out = {}
    for c in COINS: o = study(c); o.pop('_'); out[c] = o; print(c, json.dumps(o, indent=1), flush=True)
    json.dump(out, open(os.path.join(HERE, 'result.json'), 'w'), indent=1)
