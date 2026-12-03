// The evidence the landing quotes: the app's own ticket, asked at 20:00 UTC on 10 Oct 2025, and then that night's
// real one-minute prices run past the two accounts it would have opened (the long alone, and the long with the
// protection the ticket picks by default). Nothing is tuned to the outcome:
//   prices      Coinbase 1-minute candles, cut from ab-bots' fixture (src/content/oct10-2025.json)
//   σ           the fixture's 30-day realized volatility up to the event (what the keeper would have posted)
//   markets     the Protect ladder the keeper's rules list at that price and σ (lib/venue/sim)
//   prices paid the market maker's quote function at that price (lib/venue/sim)
//   margin      the shared engine (lib/engine/margin = @abhaya/shared), through the same quote() the ticket uses
// It is an engine preview of that night, not a record of on-chain transactions.

import tape from "@/content/oct10-2025.json";
import { EMPTY_ACCOUNT, type AccountState, type Venue } from "@/lib/client/types";
import { summarize } from "@/lib/client/view";
import { plainCap, type Asset } from "@/lib/engine/params";
import { quote, type Protection, type Quote } from "@/lib/engine/quote";
import { mockVenue } from "@/lib/venue/mock";

export type Bar = { t: number; open: number; high: number; low: number; close: number };
export const SOURCE: string = tape.source;
export const SIGMA_NOTE: string = `${tape.sigma.method}; ${tape.sigma.window}`;
/** 20:00 UTC: about fifty minutes before the fall starts */
export const START = Date.UTC(2025, 9, 10, 20, 0);
export const NOTIONAL = 500;

const barsOf = (asset: Asset): Bar[] => (tape[asset] as number[][]).map(([t, open, high, low, close]) => ({ t: t * 1000, open, high, low, close }));

export type Fate = {
  /** index of the bar in which it was liquidated, and the price the keeper would have closed it at */
  liquidated: { i: number; price: number } | null;
  /** the least maintenance equity above maintenance margin seen over the night (negative: liquidated) */
  minHealth: number;
};

export type Night = {
  asset: Asset;
  bars: Bar[];
  /** index of the bar the position opens on */
  open: number;
  /** oracle price at the open, leverage, and the volatility in force */
  price: number;
  leverage: number;
  sigma: number;
  /** the ticket's own answer at 20:00 UTC */
  quote: Quote;
  /** the protection run through the night: the ticket's default, or (when none is cheap enough to be pre-selected) the cheapest that reaches the target */
  protection: Protection;
  /** it costs more per day than the ticket pre-selects: it would have had to be picked by hand */
  overCap: boolean;
  bare: Fate;
  covered: Fate;
  /** every strike listed that evening, priced by the same rule, and how each would have fared */
  alternatives: { protection: Protection; fate: Fate }[];
  low: { i: number; price: number };
};

export function night(asset: Asset = "SOL"): Night {
  const bars = barsOf(asset);
  const open = bars.findIndex((b) => b.t >= START);
  const price = bars[open].close;
  const sigma = { SOL: tape.sigma.SOL, BTC: tape.sigma.BTC };
  const venueAt = (px: number, ms: number): Venue => mockVenue({ SOL: asset === "SOL" ? px : null, BTC: asset === "BTC" ? px : null }, sigma, Math.floor(ms / 1000), false);
  const v0 = venueAt(price, bars[open].t);
  const leverage = plainCap(v0.params[asset]);
  const q = quote({ asset, side: "long", notional: NOTIONAL, leverage, expiry: null, strike: null }, EMPTY_ACCOUNT, v0);
  const protection = q?.with ?? q?.best;
  if (!q || !protection) throw new Error("no protection listed for the 10 Oct 2025 open");

  // the two accounts as they stand right after the order: the fee and the protection's cost have left the deposit
  const perp = { asset, size: q.size, entry: q.entry, openedAt: bars[open].t, bareLiquidation: q.without.liquidation };
  const bareAccount: AccountState = { ...EMPTY_ACCOUNT, collateral: q.posted + q.buffer + q.spread, perps: { [asset]: perp } };
  const withLegs = (p: Protection): AccountState => ({ ...bareAccount, legs: [{ market: p.market, qty: p.contracts, cost: p.cost, openedAt: bars[open].t }] });

  const run = (account: AccountState, levelAtOpen: number | null): Fate => {
    const fate: Fate = { liquidated: null, minHealth: Infinity };
    for (let i = open + 1; i < bars.length; i += 1) {
      const b = bars[i];
      // the worst moment of the minute for a long is its low
      const s = summarize(account, venueAt(b.low, b.t));
      const health = s.maintenanceEquity - s.maintenance;
      if (health < fate.minHealth) fate.minHealth = health;
      if (health < 0 && !fate.liquidated) {
        // the keeper closes it where maintenance margin was crossed, or at the open of the minute if that is already past it
        const at = levelAtOpen === null ? b.low : Math.min(b.open, levelAtOpen);
        fate.liquidated = { i, price: Math.max(b.low, Math.min(at, b.high)) };
      }
    }
    return fate;
  };

  let low = { i: open, price: bars[open].low };
  for (let i = open; i < bars.length; i += 1) if (bars[i].low < low.price) low = { i, price: bars[i].low };

  return {
    asset,
    bars,
    open,
    price,
    leverage,
    sigma: sigma[asset],
    quote: q,
    protection,
    overCap: !q.with,
    bare: run(bareAccount, q.without.liquidation),
    covered: run(withLegs(protection), protection.liquidation),
    alternatives: q.options.map((p) => ({ protection: p, fate: run(withLegs(p), p.liquidation) })),
    low,
  };
}
