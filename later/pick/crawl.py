#!/usr/bin/env python3
"""A sample of Hyperliquid's accounts with their profit curves (portfolio), for choose.py. Everything is public.

Taken by chance out of the exchange's leaderboard: worth 20,000 dollars or more today and trading in the last month. Not by profit, or the
test would only see winners. What it cannot see: accounts that lost everything are gone from the list. So the numbers of all groups are
better than life; only the difference between groups counts.

  python3 crawl.py OUT [how many, 3000] [questions a minute, 45]     45 x 20 points = 900 of the 1,200 a minute one address may use.
Can be stopped and started again: it goes on where it was."""
import json, os, random, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

BOARD, API = 'https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', 'https://api.hyperliquid.xyz/info'
KEEP = ('perpMonth', 'perpAllTime', 'month', 'allTime')

def board(path):
    if not os.path.exists(path) or time.time() - os.path.getmtime(path) > 86400:
        urllib.request.urlretrieve(BOARD, path + '.new'); os.replace(path + '.new', path)
    return json.load(open(path))['leaderboardRows']

def ask(body, tries=6):
    for k in range(tries):
        try:
            r = urllib.request.Request(API, json.dumps(body).encode(), {'Content-Type': 'application/json'})
            return json.load(urllib.request.urlopen(r, timeout=20))
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
            time.sleep(15 * (k + 1) if getattr(e, 'code', 0) == 429 else 2 * (k + 1))
    return None

def main(out, n=3000, rate=45):
    os.makedirs(out, exist_ok=True); rows = board(os.path.join(out, 'board.json'))
    pool = sorted(r['ethAddress'].lower() for r in rows if float(r['accountValue']) >= 2e4 and float(dict(r['windowPerformances'])['month']['vlm']) > 0)
    random.Random(25122026).shuffle(pool); file = os.path.join(out, 'curves.jsonl'); done = set()
    if os.path.exists(file): done = {json.loads(l)['u'] for l in open(file)}
    todo = [u for u in pool[:n] if u not in done]; print(len(rows), 'on the board,', len(pool), 'fit,', len(done), 'done,', len(todo), 'to ask', flush=True)
    with open(file, 'a') as f, ThreadPoolExecutor(4) as pool: # answers take a second or two: four on their way, the pace is kept here
        def one(u):
            d = ask({'type': 'portfolio', 'user': u}); return u, int(time.time() * 1000), d and dict(d)
        def put(r):
            u, at, d = r.result()
            if d: f.write(json.dumps({'u': u, 'at': at, **{k: {'v': [[a, float(b)] for a, b in d[k]['accountValueHistory']], 'p': [[a, float(b)] for a, b in d[k]['pnlHistory']], 'vlm': float(d[k]['vlm'])} for k in KEEP if k in d}}) + '\n'); f.flush()
        way = []
        for i, u in enumerate(todo):
            way.append(pool.submit(one, u)); time.sleep(60 / rate)
            while way and (way[0].done() or len(way) > 8): put(way.pop(0))
            if i % 200 == 199: print(i + 1, time.strftime('%H:%M'), flush=True)
        for r in way: put(r)
    print('finished', flush=True)

if __name__ == '__main__': main(sys.argv[1], *(int(x) for x in sys.argv[2:4]))
