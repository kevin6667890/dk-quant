#!/usr/bin/env python3
"""Can this machine reach every market data source DK Quant uses?
Read-only: opens public connections, prints a table, changes and installs nothing. Standard library only."""
import base64, json, os, socket, ssl, struct, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

J = json.dumps
WS = [  # name, url, subscribe message, True = data must arrive (busy feed), False = a rare feed, connecting is enough
    ("币安 成交", "wss://fstream.binance.com/market/ws/btcusdt@aggTrade", None, True),
    ("币安 订单簿", "wss://fstream.binance.com/public/ws/btcusdt@depth@100ms", None, True),
    ("币安 强平", "wss://fstream.binance.com/market/ws/!forceOrder@arr", None, False),
    ("Aster 强平", "wss://fstream.asterdex.com/ws/!forceOrder@arr", None, False),
    ("Bybit 订单簿", "wss://stream.bybit.com/v5/public/linear", J({"op": "subscribe", "args": ["orderbook.1000.BTCUSDT"]}), True),
    ("OKX 订单簿", "wss://ws.okx.com:8443/ws/v5/public", J({"op": "subscribe", "args": [{"channel": "books", "instId": "BTC-USDT-SWAP"}]}), True),
    ("Bitget 订单簿", "wss://ws.bitget.com/v3/ws/public", J({"op": "subscribe", "args": [{"instType": "usdt-futures", "topic": "books", "symbol": "BTCUSDT"}]}), True),
    ("Gate 成交", "wss://fx-ws.gateio.ws/v4/ws/usdt", J({"time": int(time.time()), "channel": "futures.trades", "event": "subscribe", "payload": ["BTC_USDT"]}), True),
    ("HTX", "wss://api.hbdm.com/linear-swap-notification", J({"op": "sub", "topic": "public.*.liquidation_orders", "business_type": "swap", "cid": "check"}), True),
    ("Bitfinex", "wss://api-pub.bitfinex.com/ws/2", J({"event": "subscribe", "channel": "status", "key": "liq:global"}), True),
    ("BitMEX", "wss://ws.bitmex.com/realtime", J({"op": "subscribe", "args": ["liquidation"]}), True),
]
REST = [
    ("币安 接口", "https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=1"),
    ("Bybit 接口", "https://api.bybit.com/v5/market/time"),
    ("OKX 接口", "https://www.okx.com/api/v5/public/time"),
    ("Gate 接口", "https://api.gateio.ws/api/v4/futures/usdt/contracts/BTC_USDT"),
    ("Paradex 接口", "https://api.prod.paradex.trade/v1/markets?market=BTC-USD-PERP"),
    ("腾讯 A股", "https://qt.gtimg.cn/q=sh600820"),
    ("东方财富", "https://push2.eastmoney.com/api/qt/stock/get?secid=1.000001&fields=f43"),
    ("GitHub", "https://raw.githubusercontent.com/kevin6667890/dk-quant/main/CHANGELOG.md"),
]


def ws_check(name, url, sub, need):
    u = urlsplit(url)
    sock = None
    try:
        t0 = time.time()
        raw = socket.create_connection((u.hostname, u.port or 443), 8)
        ms = (time.time() - t0) * 1000
        sock = ssl.create_default_context().wrap_socket(raw, server_hostname=u.hostname)
        sock.settimeout(8)
        key = base64.b64encode(os.urandom(16)).decode()
        path = u.path + ("?" + u.query if u.query else "")
        sock.sendall((f"GET {path} HTTP/1.1\r\nHost: {u.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Mozilla/5.0\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            part = sock.recv(4096)
            if not part:
                raise OSError("对方断开")
            buf += part
        head, buf = buf.split(b"\r\n\r\n", 1)
        status = head.split(b"\r\n")[0].decode(errors="replace").split(" ", 2)[1]
        if status != "101":
            return name, False, ms, "被拒绝 " + status
        if sub:
            data, mask = sub.encode(), os.urandom(4)
            n = len(data)
            hdr = bytes([0x81, 0x80 | n]) if n < 126 else bytes([0x81, 0xFE]) + struct.pack(">H", n)
            sock.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
        if not need:
            return name, True, ms, "已连上"
        got, end = len(buf), time.time() + 8
        while got < 40 and time.time() < end:
            part = sock.recv(65536)
            if not part:
                raise OSError("对方断开")
            got += len(part)
        return name, got >= 40, ms, "收到数据" if got >= 40 else "没有数据"
    except Exception as e:
        return name, False, None, "连不上 " + str(e)[:50]
    finally:
        if sock:
            sock.close()


def rest_check(name, url):
    try:
        t0 = time.time()
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=10) as r:
            r.read(2000)
            return name, True, (time.time() - t0) * 1000, "正常"
    except Exception as e:
        code = getattr(e, "code", None)
        return name, False, None, f"被拒绝 {code}" if code else "连不上 " + str(e)[:50]


def main():
    print("正在测试，大约 10 秒…\n")
    with ThreadPoolExecutor(8) as pool:
        jobs = [pool.submit(ws_check, *x) for x in WS] + [pool.submit(rest_check, *x) for x in REST]
        rows = [j.result() for j in jobs]
    for name, ok, ms, note in rows:
        print(("✅" if ok else "❌"), name, "·", note, f"· {ms:.0f}ms" if ms is not None else "")
    try:
        mem = {k: int(v.split()[0]) // 1024 for k, v in (l.split(":", 1) for l in open("/proc/meminfo"))if k in ("MemTotal", "MemAvailable")}
        print(f"\n内存：共 {mem['MemTotal']}MB，可用 {mem['MemAvailable']}MB")
    except Exception:
        pass
    print("Python", sys.version.split()[0])
    print(f"结果：{sum(r[1] for r in rows)}/{len(rows)} 通过")


if __name__ == "__main__":
    main()
