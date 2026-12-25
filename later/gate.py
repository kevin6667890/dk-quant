#!/usr/bin/env python3
"""Every liquidation of BTC and ETH at Gate for a year (its public list goes back that far, no key). Gate is one of the smaller venues; its
liquidations tell when and at which price positions of that kind went, not how much the whole market lost.
One file per coin: gate/BTC.jsonl with [time in s, 1 long / -1 short, dollars, filled at, price of the order]. python3 gate.py [days]"""
import json, os, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from data import DATA, COINS

SIZE = {'BTC': 1e-4, 'ETH': 1e-2}  # coins in one contract

def ask(coin, a, b):
    u = f'https://api.gateio.ws/api/v4/futures/usdt/liq_orders?contract={coin}_USDT&from={a}&to={b}&limit=1000'
    for k in range(6):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'dk-quant', 'Accept': 'application/json'}), timeout=20))
        except (urllib.error.URLError, OSError, ValueError): time.sleep(2 * (k + 1))
    return None

def hour(coin, a, b):
    l = ask(coin, a, b)
    if l is None: return None
    if len(l) >= 1000 and b - a > 10: m = (a + b) // 2; x, y = hour(coin, a, m), hour(coin, m + 1, b); return None if x is None or y is None else x + y
    return [[x['time'], 1 if float(x['size']) > 0 else -1, round(abs(float(x['size'])) * SIZE[coin] * float(x['fill_price']), 2), float(x['fill_price']), float(x['order_price'])] for x in l]

def load(coin, days=365):
    f = os.path.join(DATA, 'gate', coin + '.jsonl'); os.makedirs(os.path.dirname(f), exist_ok=True); have = {}
    if os.path.exists(f):
        for s in open(f):
            q = json.loads(s); have[q['t']] = q['x']
    end = int(time.time()) // 3600 * 3600; todo = [t for t in range(end - days * 86400, end, 3600) if t not in have]
    with open(f, 'a') as o, ThreadPoolExecutor(10) as p:
        for i in range(0, len(todo), 40):
            s = time.time(); part = todo[i:i + 40]
            for t, l in zip(part, p.map(lambda t: hour(coin, t, t + 3599), part)):
                if l is not None: have[t] = l; o.write(json.dumps({'t': t, 'x': l}) + '\n')
            o.flush(); time.sleep(max(0, 3 - (time.time() - s)))  # 13 a second, of the 20 allowed
    return sorted(x for t, l in have.items() if t >= end - days * 86400 for x in l)

if __name__ == '__main__':
    for c in COINS: l = load(c, int(sys.argv[1]) if len(sys.argv) > 1 else 365); print(c, len(l), 'liquidations', round(sum(x[2] for x in l) / 1e6), 'million dollars', flush=True)
