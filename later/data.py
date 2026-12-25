"""Binance's public archive (data.binance.vision) for the studies in this folder: 1m candles, open interest every 5 minutes, single trades.
No key is needed. Files are kept in $DK_DATA (default ~/data), about 4 GB with everything. python3 data.py fetches what is missing."""
import io, os, sys, zipfile, datetime as dt, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd

DATA = os.environ.get('DK_DATA', os.path.expanduser('~/data')); BASE = 'https://data.binance.vision/data/futures/um/'
COINS = ('BTC', 'ETH')

def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path): return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for _ in range(3):
        try: urllib.request.urlretrieve(url, path + '.new'); os.replace(path + '.new', path); return path
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
        except OSError: pass
    return None

def candles(coin, months=24):
    """1m candles as a frame by UTC minute: o h l c, usd (all that was traded), net (bought minus sold by those who took the price)."""
    out, s = [], coin + 'USDT'; end = pd.Timestamp.now('UTC').tz_localize(None).normalize()
    first = end.to_period('M'); jobs = [(f'monthly/klines/{s}/1m/{s}-1m-{first - i}.zip', f'k/{s}-1m-{first - i}.zip') for i in range(1, months + 1)]
    jobs += [(f'daily/klines/{s}/1m/{s}-1m-{d:%Y-%m-%d}.zip', f'k/{s}-1m-{d:%Y-%m-%d}.zip') for d in pd.date_range(first.start_time, end - pd.Timedelta(days=1))]
    with ThreadPoolExecutor(6) as p: files = list(p.map(lambda j: fetch(BASE + j[0], os.path.join(DATA, j[1])), jobs))
    for f in files:
        if f: out.append(read(f, ['t', 'o', 'h', 'l', 'c', 'v', 'end', 'usd', 'n', 'bv', 'busd', 'x'])[['t', 'o', 'h', 'l', 'c', 'usd', 'busd']])
    d = pd.concat(out).astype(float).drop_duplicates('t').sort_values('t'); d['net'] = 2 * d.busd - d.usd
    d.index = pd.to_datetime(d.t, unit='ms'); return d.drop(columns=['t', 'busd']).asfreq('min')

def read(path, names):
    z = zipfile.ZipFile(path); raw = z.read(z.namelist()[0]); head = raw[:1].isalpha()
    return pd.read_csv(io.BytesIO(raw), names=names, header=0 if head else None)

def interest(coin, start, end):
    """Open interest in coins, every five minutes."""
    s = coin + 'USDT'; days = pd.date_range(start, end)
    with ThreadPoolExecutor(6) as p: files = list(p.map(lambda d: fetch(f'{BASE}daily/metrics/{s}/{s}-metrics-{d:%Y-%m-%d}.zip', f'{DATA}/met/{s}-metrics-{d:%Y-%m-%d}.zip'), days))
    l = [read(f, ['t', 's', 'oi', 'usd', 'a', 'b', 'c', 'd'])[['t', 'oi']] for f in files if f]
    d = pd.concat(l); d.index = pd.to_datetime(d.t); return d.oi.astype(float).sort_index().loc[lambda x: ~x.index.duplicated()]

def trades(coin, day):
    """Single trades of a day: time in ms, price, dollars, bought (1) or sold (-1) by the one who took the price."""
    s = coin + 'USDT'; f = fetch(f'{BASE}daily/aggTrades/{s}/{s}-aggTrades-{day}.zip', f'{DATA}/agg/{s}-aggTrades-{day}.zip')
    if not f: return None
    d = read(f, ['id', 'p', 'q', 'a', 'b', 't', 'maker']); side = np.where(d.maker.astype(str).str.lower() == 'true', -1, 1)
    return pd.DataFrame({'t': d.t.to_numpy('int64'), 'p': d.p.to_numpy(float), 'usd': d.p.to_numpy(float) * d.q.to_numpy(float), 'side': side}).sort_values('t', kind='stable').reset_index(drop=True)

if __name__ == '__main__':
    for c in COINS: print(c, len(candles(c)), 'minutes')
