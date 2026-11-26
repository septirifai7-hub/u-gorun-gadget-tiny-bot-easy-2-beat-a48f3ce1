// Tiny Bot, Easy $2 — "Dip-bounce rider" paper bot.
//
// Idea: the dev window (and Solana alts in general) spends most of its time
// chopping down, so chasing every up-cross whipsaws: the first version of
// this bot did exactly that and lost 4.7% in 34 trades with a 5% win rate.
// This version flips the logic: it only buys a dip, and only once the dip
// has started to bounce.
//
// - Each symbol gets a fast EMA (6h) and a slow EMA (24h) over hourly closes.
// - Entry: the close sits >= 2% BELOW the slow EMA (an oversold dip) AND
//   the fast EMA has turned up over the last 3 bars (the bounce has begun).
//   Size is 15% of equity per symbol, capped by the 25% weight cap.
// - Exit: the close recovers to the slow EMA (the mean reversion is done),
//   or the fast EMA breaks back under the slow one, or stop-loss (-8% vs
//   average cost), take-profit (+10%), or the position goes stale (48 bars).
// - Otherwise it sits in cash: on a down window, not holding is what beats
//   buy-and-hold, and the 10 bps fee is only paid on real dip-bounces.
//
// Paper trading only: no real funds, no network, no clock, no randomness —
// every decision is a pure function of the replayed bars, so two runs
// produce byte-identical action logs.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

// --- tunables ---------------------------------------------------------------
const FAST_SPAN = 6; // hours
const SLOW_SPAN = 24; // hours
const DIP_BPS = 200; // close must sit >= 2% below the slow EMA to count as a dip
const BOUNCE_LOOKBACK = 3; // fast EMA must be up vs this many bars ago
const BUY_EQUITY_BPS = 1_500; // 15% of equity per new position
const STOP_LOSS_BPS = 800; // -8% vs average cost
const TAKE_PROFIT_BPS = 1_000; // +10% vs average cost
const MAX_HOLD_BARS = 48; // stale-position exit
const SLIPPAGE_BPS = 300;

const BPS = 10_000n;

// --- per-symbol memory ------------------------------------------------------
interface SymTrack {
  emaFast: number | null;
  emaSlow: number | null;
  /** Fast EMA values, oldest first, up to BOUNCE_LOOKBACK + 1 entries. */
  fastHist: number[];
  /** Average cost per unit, in raw price units (close scale). */
  cost: number;
  /** Bars since this position was opened. */
  heldBars: number;
}

const tracks = new Map<string, SymTrack>();

function trackOf(symbol: string): SymTrack {
  let t = tracks.get(symbol);
  if (t === undefined) {
    t = { emaFast: null, emaSlow: null, fastHist: [], cost: 0, heldBars: 0 };
    tracks.set(symbol, t);
  }
  return t;
}

function ema(prev: number | null, price: number, span: number): number {
  const k = 2 / (span + 1);
  return prev === null ? price : price * k + prev * (1 - k);
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const orders: OrderInput[] = [];
    if (state.warmingUp) {
      // Still learn from warm-up bars so the EMAs are warm when trading opens.
      for (const bar of batch.bars) {
        const t = trackOf(bar.symbol);
        const price = Number(bar.c);
        t.emaFast = ema(t.emaFast, price, FAST_SPAN);
        t.emaSlow = ema(t.emaSlow, price, SLOW_SPAN);
        t.fastHist.push(t.emaFast);
        if (t.fastHist.length > BOUNCE_LOOKBACK + 1) t.fastHist.shift();
      }
      return [];
    }

    // 1. Update indicators and position costs from this bar's closes.
    for (const bar of batch.bars) {
      const t = trackOf(bar.symbol);
      const price = Number(bar.c);
      t.emaFast = ema(t.emaFast, price, FAST_SPAN);
      t.emaSlow = ema(t.emaSlow, price, SLOW_SPAN);
      t.fastHist.push(t.emaFast);
      if (t.fastHist.length > BOUNCE_LOOKBACK + 1) t.fastHist.shift();
      const pos = state.positions.get(bar.symbol);
      if (pos !== undefined) {
        t.heldBars += 1;
        // Average cost per unit, in raw price units: cost_quote / qty, rescaled.
        const sym = state.symbols.get(bar.symbol)!;
        const qty = Number(pos.qty);
        if (qty > 0) {
          t.cost = (Number(pos.cost) / qty) * 10 ** (sym.qty_scale + sym.price_scale - state.hello.capital.quote_scale);
        }
      } else {
        t.heldBars = 0;
        t.cost = 0;
      }
    }

    // 2. Decide per symbol, in universe order (deterministic).
    for (const sym of state.hello.symbols) {
      const symbol = sym.symbol;
      const t = tracks.get(symbol)!;
      const close = state.close(symbol);
      if (close === null || t.emaFast === null || t.emaSlow === null) continue;
      const price = Number(close);
      const pos = state.positions.get(symbol);
      // Dip: close >= 2% under the slow EMA. Bounce: the fast EMA is above
      // where it was BOUNCE_LOOKBACK bars ago. Recovered: close back at the
      // slow EMA (the reversion is done). Broken: fast EMA under slow EMA.
      const dipped = price * 10_000 <= t.emaSlow * (10_000 - DIP_BPS);
      const bouncing =
        t.fastHist.length > BOUNCE_LOOKBACK && t.emaFast > t.fastHist[0]!;
      const recovered = price >= t.emaSlow;
      const broken = t.emaFast < t.emaSlow;

      if (pos === undefined) {
        // Entry: a dip that has started to bounce, and a free position slot.
        if (dipped && bouncing && state.positions.size < state.hello.caps.max_open_positions) {
          const room = state.weightRoom(symbol);
          let size = (state.equity * BigInt(BUY_EQUITY_BPS)) / BPS;
          if (size > room) size = room;
          if (size < BigInt(state.hello.fees.min_notional_quote_units)) continue;
          if (size > state.cash) size = state.cash;
          if (size < BigInt(state.hello.fees.min_notional_quote_units)) continue;
          orders.push({ side: 'buy', symbol, notional_quote_units: size, max_slippage_bps: SLIPPAGE_BPS });
        }
      } else {
        // Exits: reversion complete, trend broke down again, stop-loss,
        // take-profit, or stale.
        const stop = t.cost > 0 && price * 10_000 <= t.cost * (10_000 - STOP_LOSS_BPS);
        const take = t.cost > 0 && price * 10_000 >= t.cost * (10_000 + TAKE_PROFIT_BPS);
        const stale = t.heldBars >= MAX_HOLD_BARS;
        if (recovered || broken || stop || take || stale) {
          orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: SLIPPAGE_BPS });
        }
      }
    }

    return orders;
  },

  onDone(state: BarsState): void {
    const start = BigInt(state.hello.capital.quote_units);
    const net = state.equity - start;
    console.error(
      `done: equity=${state.equity} start=${start} net=${net} quote units ` +
        `(${Number(net) / 1e6} USDC), cash=${state.cash}, positions=${state.positions.size}`,
    );
  },
});
