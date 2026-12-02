// Protection-aware margin (DESIGN.md §4): equity counts protection at its model value less a haircut, and initial
// margin is the worst loss across 7 price scenarios plus a buffer. A mock mirror of the program: same formulas, in f64.

import { HAIRCUT, MM_RATIO, SCENARIOS, YEAR_MS, type MarketParams } from "./params";
import { outcomeValue, type OutcomeKind } from "./model";

export type Side = "long" | "short";

export type Perp = {
  side: Side;
  /** position size in the asset, always positive */
  size: number;
  entry: number;
};

export type Cover = {
  kind: OutcomeKind;
  strike: number;
  /** ms since epoch */
  expiry: number;
  /** contracts held; each pays 1 USDC if the outcome happens */
  contracts: number;
};

export type Book = {
  /** USDC backing the position */
  collateral: number;
  perp: Perp | null;
  covers: Cover[];
};

const signed = (p: Perp | null) => (p ? (p.side === "long" ? p.size : -p.size) : 0);
const tau = (c: Cover, now: number) => Math.max(0, c.expiry - now) / YEAR_MS;

/** what the protection counts for as collateral at `price` */
export function coverCredit(covers: Cover[], price: number, m: MarketParams, now: number): number {
  let v = 0;
  for (const c of covers) v += c.contracts * outcomeValue(c.kind, price, c.strike, m.sigma, tau(c, now));
  return v * (1 - HAIRCUT);
}

export function equity(b: Book, price: number, m: MarketParams, now: number): number {
  const pnl = b.perp ? signed(b.perp) * (price - b.perp.entry) : 0;
  return b.collateral + pnl + coverCredit(b.covers, price, m, now);
}

/** initial margin at `price`: max(floor, worst scenario loss + buffer), all on the perp's notional */
export function initialMargin(b: Book, price: number, m: MarketParams, now: number): number {
  const q = signed(b.perp);
  if (q === 0) return 0;
  const notional = Math.abs(q) * price;
  const base = coverCredit(b.covers, price, m, now);
  let worst = 0;
  for (const k of SCENARIOS) {
    const p = price * (1 + k * m.range);
    const d = q * (p - price) + coverCredit(b.covers, p, m, now) - base;
    if (d < worst) worst = d;
  }
  return Math.max(m.floor * notional, -worst + m.buffer * notional);
}

export const maintenanceMargin = (b: Book, price: number, m: MarketParams, now: number) => MM_RATIO * initialMargin(b, price, m, now);

/** health > 0: safe. The keeper liquidates the perp when equity falls below maintenance margin. */
export const health = (b: Book, price: number, m: MarketParams, now: number) => equity(b, price, m, now) - maintenanceMargin(b, price, m, now);

/**
 * The first price, moving against the position from `from`, at which the perp is liquidated. null: not within ±80%.
 * Scans in 0.1% steps, then bisects to a cent.
 */
export function liquidationPrice(b: Book, from: number, m: MarketParams, now: number): number | null {
  if (!b.perp) return null;
  const dir = b.perp.side === "long" ? -1 : 1;
  if (health(b, from, m, now) < 0) return from;
  let safe = from;
  for (let i = 1; i <= 800; i++) {
    const p = from * (1 + dir * i * 0.001);
    if (p <= 0) break;
    if (health(b, p, m, now) < 0) {
      let lo = safe;
      let hi = p;
      for (let j = 0; j < 40; j++) {
        const mid = (lo + hi) / 2;
        if (health(b, mid, m, now) < 0) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    safe = p;
  }
  return null;
}
