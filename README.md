# DK Quant

**A real-time market terminal that merges live data from 13 exchanges into one screen.**

[Open the live terminal](https://kevin6667890.github.io/dk-quant/) · [Changelog](CHANGELOG.md) · [Technical notes](HANDOFF.md)

![DK Quant home screen: twelve live quote cards beside a market-wide liquidation feed](docs/screenshot.jpg)

DK Quant shows crypto, stocks, gold, and global indices side by side, with candlestick charts, a merged order book, a live trade tape, and a feed of liquidations across the market. It is built to stay open all day on a tablet and has its own layout for phones. The interface is in Chinese.

## What it does

- **Quotes and charts:** twelve live cards, candlesticks from one minute to one week, trading sessions, and volume by price.
- **Order book and tape:** one order book built from Binance, OKX, Bybit, and Bitget, and one trade tape from 13 venues.
- **Liquidations:** a market-wide feed with totals by coin, exchange, and day. Gaps in OKX's live feed are filled from its history, and HTX's double reports are merged.
- **Push alerts:** fast price moves, large liquidations, and price targets, delivered to the phone through Web Push.
- **Portfolio view:** balances and profit from OKX and Bybit through read-only keys. The signing secret never leaves the device.
- **Paper trading:** a simulator that scans more than 4,000 perpetual contracts on five exchanges and models order-book depth, fees, funding, and order delay. It places no real orders.

## How it works

```mermaid
flowchart LR
  E[13 exchanges] -->|WebSocket| F[Front process<br/>quotes, order book, tape]
  E -->|WebSocket and REST| B[Back process<br/>liquidations, alerts, storage]
  B --> F
  J[Background jobs<br/>paper trading, recorders] --> B
  F -->|one WebSocket| P[Web page<br/>tablet, phone, desktop]
  B -->|Web Push| N[Phone alerts]
```

- **One connection per screen.** The Node.js server in Tokyo talks to the exchanges and sends each screen one compact stream. If the server is slow or down, the page connects to the exchanges directly and switches back when it recovers.
- **Low latency.** Trades from Binance, OKX, and Bybit typically reach the server within about 5 ms.
- **Work is kept apart.** Quotes and the order book run in their own process, and heavier jobs run at lower priority, so storage or simulation does not hold up prices.
- **Small footprint.** The whole system runs on a 2 GB server. The server's only runtime package is `ws`, and the page uses no framework.

## Testing and releases

- More than 30 server test suites run against simulated exchanges, covering dropped connections, missing data, and restarts.
- The page is tested with Playwright and WebKit, the engine used on iPad and iPhone.
- The server pulls a new version only after its tests pass on GitHub Actions. A version that fails is not deployed; if GitHub gives no result, the server falls back to a syntax check.
- A scheduled check watches the live server and opens an issue when something is wrong.

Run the server tests with Node.js 18 and `lz4`:

```bash
npm install ws
NODE_PATH=$PWD/node_modules sh tools/server-tests.sh
```

## Layout

| Path | Contents |
|---|---|
| `index.html`, `accounts.js`, `arb.js` | The web page |
| `server/` | Node.js server and background jobs |
| `tools/` | Tests and diagnostic tools |
| `later/` | Research notes and backtests |

---

Created and maintained by [Dehou Kong](https://github.com/kevin6667890). For research and personal use only; nothing here is financial advice.
