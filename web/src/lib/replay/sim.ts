// The replay: the same 10x long, opened at 20:00 UTC on 10 Oct 2025, run twice through the real one-minute tape with
// the engine mirror: once bare, once with one day of protection bought in the same order. Nothing here is live.

import tape from "@/content/replay-2025-10-10.json";
import { DAY_MS, MARKETS, type Asset } from "@/lib/engine/params";
import { equity, health, type Book } from "@/lib/engine/margin";
import { defaultStrike, quote, strikeLadder } from "@/lib/engine/quote";

export type Bar = { t: number; open: number; high: number; low: number; close: number };
export const SOURCE: string = tape.source;
export const START = Date.UTC(2025, 9, 10, 20, 0);
export const NOTIONAL = 1000;

const bars = (asset: Asset): Bar[] => (tape[asset] as number[][]).map(([t, open, high, low, close]) => ({ t: t * 1000, open, high, low, close }));

export type Leg = {
  margin: number;
  /** where it is liquidated as the order is placed */
  liquidation: number | null;
  /** index of the bar in which it was liquidated, and the price */
  liquidated: { i: number; price: number } | null;
  /** equity at each bar's close (after liquidation: what was left) */
  equity: number[];
};

export type Run = {
  asset: Asset;
  bars: Bar[];
  /** index of the bar the position opens on */
  open: number;
  entry: number;
  leverage: number;
  strike: number;
  contracts: number;
  cost: number;
  /** the least margin the engine asks for this order: without / with protection */
  minMargin: { bare: number; covered: number };
  bare: Leg;
  covered: Leg;
  low: { i: number; price: number };
};

export function run(asset: Asset): Run {
  const m = MARKETS[asset];
  const all = bars(asset);
  const open = all.findIndex((b) => b.t >= START);
  const entry = all[open].close;
  const now = all[open].t;
  const leverage = m.maxLeverage;
  const base = { asset, side: "long" as const, notional: NOTIONAL, leverage, price: entry, now, expiry: now + DAY_MS };
  const ladder = strikeLadder(asset, "long", entry);
  const strike = defaultStrike(ladder, quote({ ...base, strike: ladder[0] }).without.liquidation);
  const q = quote({ ...base, strike });
  const perp = { side: "long" as const, size: NOTIONAL / entry, entry };
  const margin = NOTIONAL / leverage;

  const play = (book: Book, liquidation: number | null): Leg => {
    const leg: Leg = { margin, liquidation, liquidated: null, equity: [] };
    let left = 0;
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      if (i < open) {
        leg.equity.push(margin);
        continue;
      }
      if (!leg.liquidated && i > open && health(book, b.low, m, b.t) < 0) {
        // the keeper closes the perp where maintenance margin was crossed; protection, if any, stays with the account
        const at = Math.min(b.open, liquidation ?? b.low);
        const price = Math.max(b.low, Math.min(at, b.high));
        leg.liquidated = { i, price };
        left = Math.max(0, equity(book, price, m, b.t));
      }
      leg.equity.push(leg.liquidated ? left : equity(book, b.close, m, b.t));
    }
    return leg;
  };

  let low = { i: open, price: all[open].low };
  for (let i = open; i < all.length; i++) if (all[i].low < low.price) low = { i, price: all[i].low };

  return {
    asset,
    bars: all,
    open,
    entry,
    leverage,
    strike,
    contracts: q.with.contracts,
    cost: q.with.cost,
    minMargin: { bare: q.without.minMargin, covered: q.with.minMargin },
    bare: play({ collateral: margin, perp, covers: [] }, q.without.liquidation),
    covered: play({ collateral: margin, perp, covers: [{ kind: "below", strike, expiry: now + DAY_MS, contracts: q.with.contracts }] }, q.with.liquidation),
    low,
  };
}
