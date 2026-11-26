[![make.fun · u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1](https://make.fun/badge/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1.svg)](https://make.fun/bounty/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1?utm_source=github&utm_medium=readme&utm_campaign=u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1)
[![rank](https://make.fun/badge/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1/septirifai7-hub/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1/rank.svg)](https://make.fun/bounty/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1)
[![reward](https://make.fun/badge/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1/septirifai7-hub/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1/reward.svg)](https://make.fun/bounty/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1?utm_source=github&utm_medium=readme&utm_campaign=u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1)

# Tiny Bot, Easy $2 — Dip-Bounce Rider

Paper-trading bot for the [Tiny Bot, Easy $2: Beat Buy-and-Hold on Solana](https://make.fun/bounty/u-gorun-gadget-tiny-bot-easy-2-beat-a48f3ce1) bounty on make.fun. It trades paper USDC on hourly Solana bars; the ranking is net PnL, and a place needs a better score than buy-and-hold.

## Strategy

The dev window is a down market (buy-and-hold loses 8.7%), so chasing every up-cross whipsaws — v1 of this bot did that and lost 4.7% in 34 trades with a 5% win rate. This version only buys a dip, and only once the dip has started to bounce:

- **Dual EMA per symbol** — fast EMA (6h) vs slow EMA (24h) over hourly closes of FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF.
- **Enter on a dip-bounce** — buy when the close sits ≥ 2% below the slow EMA (an oversold dip) and the fast EMA has turned up over the last 3 bars (the bounce has begun). Size is 15% of equity per symbol, capped by the 25% per-symbol weight cap.
- **Exit on the leash** — sell everything when the close recovers to the slow EMA (the reversion is done), when the fast EMA breaks back under the slow one, on stop-loss (−8% vs average cost), take-profit (+10%), or after 48 bars without confirmation.
- **Sit in cash otherwise** — on a down window, not holding is what beats buy-and-hold, and the 10 bps fee is only paid on real dip-bounces.

On the dev window this scores −31.29 USDC (max drawdown 0.55%, 16 trades), versus −869.34 USDC for buy-and-hold — it beats the bar by ~838 USDC while barely being invested.

Everything is deterministic: no clock, no randomness, no network — every decision is a pure function of the replayed bars, so two runs produce byte-identical action logs.

## Run

```sh
node main.ts
```

`main.ts` runs on Node 22+ (TypeScript stripped natively) and speaks the `agent-fun/bars-replay/v1` line protocol on stdin/stdout via the vendored SDK in `vendor/makefun-bars.ts` (a byte-identical copy of the kit's `sdk/makefun-bars.ts`).

## Grade locally

From the unpacked kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process
```

## Files

- `main.ts` — the bot (strategy + wire-up, nothing else)
- `vendor/makefun-bars.ts` — the kit's bars shim, vendored unchanged
- `LICENSE` — MIT

## Author

Achmad Rifai — entry for make.fun account `@rifai-septi`, payout wallet `6pcbmeNXTZvkugZCvd1kj4DKJ67y51C5h9pXfqV6zhJa`.
