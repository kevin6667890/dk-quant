#!/usr/bin/env python3
"""Does it help to pick accounts by what they have done? Picked with what was known on a day, looked at 30 days later.

Out of crawl.py's sample. Four days to pick on: 30, 60, 90 and 120 days before the sample was taken. Known then: the profit curve of the
account's perpetuals up to that day (its points are days to two weeks apart; between them a straight line). Afterwards: profit of the next
30 days as a share of what the account was worth (money paid in counts as worth, not as profit).
The rule is chosen on the three older days only. The newest one decides. Accounts that lost everything are missing from the exchange's
list, so all numbers are too good: only the DIFFERENCE to 'everybody' says anything.   python3 choose.py SAMPLE  -> result.json, picked.json"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); from data import candles

HERE = os.path.dirname(os.path.abspath(__file__)); DAY = 86400000; FOLDS = (30, 60, 90, 120)

def market():
    c = candles('BTC', 14).c.resample('4h').last(); T, C = c.index.astype('datetime64[ms]').astype('int64').to_numpy(), c.to_numpy(); return lambda t: float(np.interp(t, T, C))

def known(x, t0, btc):
    """What the curve says on the day t0: None if the account is too young, too small or did not trade."""
    k = x.get('perpAllTime'); m = x.get('perpMonth'); a = x.get('allTime')
    if not k or not a or len(k['p']) < 6: return None
    pts = {t: p for t, p in k['p']}
    if m: # the last 30 days are known more closely; both curves meet at the end
        off = k['p'][-1][1] - m['p'][-1][1]; pts.update({t: p + off for t, p in m['p']})
    P = np.array(sorted(pts.items())); V = np.array(sorted({**dict(map(tuple, a['v'])), **(dict(map(tuple, x['month']['v'])) if 'month' in x else {})}.items()))
    if P[0, 0] > t0 - 60 * DAY or P[-1, 0] < t0 + 29 * DAY: return None
    p = lambda t: float(np.interp(t, P[:, 0], P[:, 1])); v = lambda t: float(np.interp(t, V[:, 0], V[:, 1])); near = lambda t: np.min(np.abs(P[:, 0] - t)) / DAY
    if near(t0) > 7 or near(t0 - 30 * DAY) > 12: return None
    # worth: what worked in it, the largest of now and the mean, so that a withdrawal does not make a small base
    base = lambda a_, b_: max(5e3, v(a_), np.mean([v(t) for t in np.linspace(a_, b_, 8)])); w0 = v(t0)
    if base(t0 - 30 * DAY, t0) < 1e4 or w0 < 5e3: return None
    past = [(p(t0 - i * 15 * DAY) - p(t0 - (i + 1) * 15 * DAY)) / base(t0 - (i + 1) * 15 * DAY, t0 - i * 15 * DAY) for i in range(4)] if P[0, 0] <= t0 - 60 * DAY else []
    if all(abs(r) < 1e-4 for r in past): return None # perpetuals not used
    g = np.arange(max(P[0, 0], t0 - 120 * DAY), t0 + 1, 3 * DAY); eq = np.array([p(t) for t in g]); cap = np.maximum.accumulate(eq); fall = float(np.max((cap - eq) / np.array([max(1e4, base(max(P[0, 0], t - 30 * DAY), t)) for t in g])))
    # with the market or whatever it does? Its profit while bitcoin rose and while it fell, over all pieces of the curve of the last 180 days
    pc = [t for t in P[:, 0] if t0 - 180 * DAY <= t <= t0]; rise = fell = 0.; nr = nf = 0
    for a_, b_ in zip(pc, pc[1:]):
        if b_ - a_ < .4 * DAY: continue
        if btc(b_) >= btc(a_): rise += p(b_) - p(a_); nr += 1
        else: fell += p(b_) - p(a_); nf += 1
    nxt = (p(t0 + 30 * DAY) - p(t0)) / base(t0, t0 + 30 * DAY); swing = float(np.std(past)) or 1e-6
    return dict(m1=past[0] + past[1], m2=past[2] + past[3], up=sum(r > 0 for r in past), fall=fall, both=min(rise, fell) / base(t0 - 60 * DAY, t0) if min(nr, nf) >= 5 else None, even=float(np.mean(past)) / (swing + .01), worth=w0, next=nxt, dollars=p(t0 + 30 * DAY) - p(t0))

RULES = {
    'everybody': lambda d: True, 'last 30 days: gain': lambda d: d['m1'] > 0, 'last 30 days: more than 20%': lambda d: d['m1'] > .2, 'last 30 days: loss': lambda d: d['m1'] < 0,
    'both months: gain': lambda d: d['m1'] > 0 and d['m2'] > 0, 'all four half months: gain': lambda d: d['up'] == 4,
    'both months gain, fall under 10%': lambda d: d['m1'] > 0 and d['m2'] > 0 and d['fall'] < .1, 'both months gain, fall under 20%': lambda d: d['m1'] > 0 and d['m2'] > 0 and d['fall'] < .2,
    'even gains (mean over swing above 1)': lambda d: d['even'] > 1, 'even gains, 5% a month or more': lambda d: d['even'] > 1 and d['m1'] + d['m2'] > .1, 'gained while bitcoin rose AND while it fell': lambda d: d['both'] is not None and d['both'] > 0, 'the same, and fall under 20%': lambda d: d['both'] is not None and d['both'] > 0 and d['fall'] < .2, 'the same, 5% or more each way, fall under 20%': lambda d: d['both'] is not None and d['both'] > .05 and d['fall'] < .2,
    'large (1 million) and both months gain': lambda d: d['worth'] > 1e6 and d['m1'] > 0 and d['m2'] > 0,
    'large fall (50%) and gain': lambda d: d['fall'] > .5 and d['m1'] > 0 }

def say(l, rng):
    n = np.array([d['next'] for d in l]); o = {'accounts': len(n)}
    if len(n) < 10: return o
    b = [rng.choice(n, len(n)) for _ in range(800)]; clip = np.clip(n, -1, 1)
    return {**o, 'gained %': round(100 * float((n > 0).mean())), 'range': [round(100 * float(v)) for v in np.percentile([(x > 0).mean() for x in b], [2.5, 97.5])], 'median %': round(100 * float(np.median(n)), 1), 'mean, cut at 100%': round(100 * float(clip.mean()), 1), 'mean range': [round(100 * float(v), 1) for v in np.percentile([np.clip(x, -1, 1).mean() for x in b], [2.5, 97.5])], 'worst tenth %': round(100 * float(np.percentile(n, 10)), 1), 'still trading %': round(100 * float((np.abs(n) > 1e-4).mean())), 'of those gained %': round(100 * float((n[np.abs(n) > 1e-4] > 0).mean()))}

def main(sample):
    rows = [json.loads(l) for l in open(os.path.join(sample, 'curves.jsonl'))]; now = max(r['at'] for r in rows); rng = np.random.default_rng(3); btc = market(); F = {}; change = lambda a, b: round(100 * (btc(b) / btc(a) - 1), 1)
    for f in FOLDS: F[f] = [dict(u=r['u'], **k) for r in rows if (k := known(r, now - f * DAY, btc))]
    out = {'sample': len(rows), 'bitcoin, 30 days before and after each day %': {f'{f} days before': [change(now - (f + 30) * DAY, now - f * DAY), change(now - f * DAY, now - (f - 30) * DAY)] for f in FOLDS}, 'picked on': {f'{f} days before': {n: say([d for d in F[f] if g(d)], rng) for n, g in RULES.items()} for f in FOLDS}}
    old = [d for f in FOLDS[1:] for d in F[f]]; out['three older days together'] = {n: say([d for d in old if g(d)], rng) for n, g in RULES.items()}
    def rank(a, b): a, b = np.argsort(np.argsort(a)), np.argsort(np.argsort(b)); return round(float(np.corrcoef(a, b)[0, 1]), 3)
    out['rank correlation, before with after'] = {f'{f} days before': {'last 30 days': rank([d['m1'] for d in F[f]], [d['next'] for d in F[f]]), 'evenness': rank([d['even'] for d in F[f]], [d['next'] for d in F[f]])} for f in FOLDS if len(F[f]) > 20}
    # Chosen: the rule whose WORST older month was still the most above everybody (share of the still trading ones that gained). Not the best
    # on average: that is 'more than 20% last month', which won twice with the market's trend and lost badly when it turned.
    K = 'of those gained %'; edge = lambda n: min(out['picked on'][f'{f} days before'][n].get(K, 0) - out['picked on'][f'{f} days before']['everybody'][K] for f in FOLDS[1:]); fit = {n: edge(n) for n, v in out['three older days together'].items() if v['accounts'] >= 100 and n != 'everybody'}; out['worst older month, points above everybody'] = fit; best = max(fit, key=fit.get); out['chosen on the older days'] = best; out['its test on the newest day'] = {best: out['picked on']['30 days before'][best], 'everybody': out['picked on']['30 days before']['everybody']}
    json.dump(out, open(os.path.join(HERE, 'result.json'), 'w'), indent=1); json.dump({'at': now - 30 * DAY, 'rule': best, 'u': [d['u'] for d in sorted(F[30], key=lambda d: -d['even']) if RULES[best](d)], 'others': [d['u'] for d in F[30] if not RULES[best](d)]}, open(os.path.join(sample, 'picked.json'), 'w')); return out

if __name__ == '__main__':
    o = main(sys.argv[1]); print(o['sample'], 'accounts', o['bitcoin, 30 days before and after each day %'])
    for k in ('picked on',): 
        for f, r in o[k].items():
            print('\n', f); [print(f'  {n:42s}', v) for n, v in r.items()]
    print('\n older together'); [print(f'  {n:42s}', v) for n, v in o['three older days together'].items()]; print(o['rank correlation, before with after']); print(o['worst older month, points above everybody']); print(o['chosen on the older days'], json.dumps(o['its test on the newest day'], indent=1))
