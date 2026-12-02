// What the Trade ticket shows before you sign: the same order priced twice, without and with protection.

import { COVER, DAY_MS, MARKETS, SPREAD, YEAR_MS, type Asset } from "./params";
import { outcomeValue, type OutcomeKind } from "./model";
import { initialMargin, liquidationPrice, type Book, type Cover, type Side } from "./margin";

export type TicketInput = {
  asset: Asset;
  side: Side;
  /** position value in USDC */
  notional: number;
  leverage: number;
  price: number;
  now: number;
  /** the protection to price (always priced, so the ticket can show the comparison before it is switched on) */
  strike: number;
  expiry: number;
};

export type Leg = {
  /** the least margin the engine accepts for this order */
  minMargin: number;
  maxLeverage: number;
  /** the chosen leverage is within this leg's limit */
  allowed: boolean;
  /** margin posted: notional / leverage (when allowed), else the minimum */
  margin: number;
  liquidation: number | null;
  /** distance from the current price to liquidation, as a share of price (positive) */
  distance: number | null;
};

export type Quote = {
  size: number;
  without: Leg;
  with: Leg & {
    kind: OutcomeKind;
    strike: number;
    expiry: number;
    contracts: number;
    /** USDC paid now for the protection */
    cost: number;
    /** cost per day, as a share of the position's value */
    costPerDay: number;
  };
};

export const protectionKind = (side: Side): OutcomeKind => (side === "long" ? "below" : "above");

/** the price of one contract when buying from the book: model value plus the maker's spread, capped below 1 */
export const askPrice = (asset: Asset, kind: OutcomeKind, price: number, strike: number, expiry: number, now: number) =>
  Math.min(0.99, outcomeValue(kind, price, strike, MARKETS[asset].sigma, Math.max(0, expiry - now) / YEAR_MS) + SPREAD);

function leg(book: (margin: number) => Book, t: TicketInput, cap: number): Leg {
  const m = MARKETS[t.asset];
  const minMargin = initialMargin(book(0), t.price, m, t.now);
  const maxLeverage = Math.min(cap, t.notional / minMargin);
  const allowed = t.leverage <= maxLeverage + 1e-9;
  const margin = allowed ? t.notional / t.leverage : t.notional / maxLeverage;
  const liquidation = liquidationPrice(book(margin), t.price, m, t.now);
  return { minMargin: t.notional / maxLeverage, maxLeverage, allowed, margin, liquidation, distance: liquidation === null ? null : Math.abs(liquidation - t.price) / t.price };
}

export function quote(t: TicketInput): Quote {
  const m = MARKETS[t.asset];
  const size = t.notional / t.price;
  const perp = { side: t.side, size, entry: t.price };
  const kind = protectionKind(t.side);
  const contracts = Math.round(t.notional * m.range * COVER);
  const cover: Cover = { kind, strike: t.strike, expiry: t.expiry, contracts };
  const cost = contracts * askPrice(t.asset, kind, t.price, t.strike, t.expiry, t.now);
  const days = Math.max(t.expiry - t.now, 60_000) / DAY_MS;
  return {
    size,
    without: leg((collateral) => ({ collateral, perp, covers: [] }), t, m.maxLeverage),
    with: {
      ...leg((collateral) => ({ collateral, perp, covers: [cover] }), t, m.maxLeverageProtected),
      kind,
      strike: t.strike,
      expiry: t.expiry,
      contracts,
      cost,
      costPerDay: cost / t.notional / days,
    },
  };
}

/** protection strikes on the side that hurts: 5 levels away from the price, rounded to a readable step */
export function strikeLadder(asset: Asset, side: Side, price: number): number[] {
  const m = MARKETS[asset];
  const step = niceStep(price * m.strikeStep);
  const dir = side === "long" ? -1 : 1;
  const first = dir < 0 ? Math.floor((price * (1 - m.strikeStep * 0.6)) / step) * step : Math.ceil((price * (1 + m.strikeStep * 0.6)) / step) * step;
  return Array.from({ length: 5 }, (_, i) => +(first + dir * i * step).toFixed(6));
}

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * pow;
}

/** the ladder strike closest to where the unprotected position would be liquidated */
export function defaultStrike(ladder: number[], liquidation: number | null): number {
  if (liquidation === null) return ladder[1] ?? ladder[0];
  return ladder.reduce((a, b) => (Math.abs(b - liquidation) < Math.abs(a - liquidation) ? b : a));
}

export type PayoffPoint = { price: number; without: number; with: number };

/** profit or loss at expiry across prices: the perp alone, and the perp plus protection (its cost included) */
export function payoff(t: TicketInput, q: Quote, points = 81): PayoffPoint[] {
  const m = MARKETS[t.asset];
  const span = m.range * 2;
  const dir = t.side === "long" ? 1 : -1;
  const out: PayoffPoint[] = [];
  for (let i = 0; i < points; i++) {
    const price = t.price * (1 - span + (2 * span * i) / (points - 1));
    const perp = dir * q.size * (price - t.price);
    const hit = q.with.kind === "below" ? price < q.with.strike : price > q.with.strike;
    out.push({ price, without: perp, with: perp + (hit ? q.with.contracts : 0) - q.with.cost });
  }
  return out;
}
