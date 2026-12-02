/**
 * Pure quoting for the market maker. No I/O.
 *
 * Perps: ladder around the Pyth price, spread widened by Pyth confidence, skewed against
 * inventory, one side switched off at the inventory limit.
 * Outcomes: ladder around the lognormal fair value ± a spread that widens with the
 * contract's sensitivity to spot (near the strike, near expiry), clamped to [min, max],
 * pulled entirely shortly before expiry.
 */
import { yesDelta, yesFairValue } from '@abhaya/shared';
import type { OutcomeSide } from '@abhaya/shared';
import type { QuoteOrder } from '../chain/engine.ts';

const EPS = 1e-9;

function decimals(tick: number): number {
  const s = tick.toString();
  return s.includes('.') ? s.split('.')[1]!.length : 0;
}
export function floorTo(x: number, tick: number): number {
  return Number((Math.floor(x / tick + EPS) * tick).toFixed(decimals(tick)));
}
export function ceilTo(x: number, tick: number): number {
  return Number((Math.ceil(x / tick - EPS) * tick).toFixed(decimals(tick)));
}

export interface PerpQuoteConfig {
  /** Size of each level, base units, best level first (levels = sizes.length, ≤ 4 so 8 orders fit one place_orders). */
  sizes: number[];
  /** Half-spread at level 0, in bps of the oracle price. */
  halfSpreadBps: number;
  /** Extra distance per level, bps. */
  levelSpacingBps: number;
  /** |inventory| at which the inventory-increasing side is switched off, base units. */
  maxInventory: number;
  /** Mid shift at max inventory, bps (long inventory shifts quotes down). */
  skewBps: number;
  /** Half-spread is at least confMult × Pyth confidence. */
  confMult: number;
  tick: number;
  lot: number;
}

/**
 * Ticks and lots per program INTERFACE §1: SOL $0.001 / 0.001 SOL, BTC $0.10 / 0.0001 BTC.
 * Depth (PM, 2 Dec 2026): a single ~$10k order per side fills within the 4 levels.
 *   SOL 25+35+40+50 = 150 SOL ≈ $10.8k @ $72, worst level 5 + 3×5 = 20 bps from the oracle
 *   BTC 0.03+0.04+0.05+0.06 = 0.18 BTC ≈ $10.7k @ $59.6k, half-spread ≥ 1.5 × Pyth conf (~11 bps) + 3×4 bps
 */
export const DEFAULT_PERP_QUOTES: Readonly<Record<'SOL' | 'BTC', PerpQuoteConfig>> = {
  SOL: { sizes: [25, 35, 40, 50], halfSpreadBps: 5, levelSpacingBps: 5, maxInventory: 1500, skewBps: 20, confMult: 1.5, tick: 0.001, lot: 0.001 },
  BTC: { sizes: [0.03, 0.04, 0.05, 0.06], halfSpreadBps: 3, levelSpacingBps: 4, maxInventory: 2, skewBps: 12, confMult: 1.5, tick: 0.1, lot: 0.0001 },
};

export function perpQuotes(oracle: number, conf: number, inventory: number, cfg: PerpQuoteConfig): QuoteOrder[] {
  const u = Math.max(-1, Math.min(1, inventory / cfg.maxInventory));
  const mid = oracle * (1 - (u * cfg.skewBps) / 1e4);
  const half = Math.max((oracle * cfg.halfSpreadBps) / 1e4, cfg.confMult * conf);
  const spacing = (oracle * cfg.levelSpacingBps) / 1e4;
  // Shrink the side that grows |inventory| linearly to zero at the limit.
  const out: QuoteOrder[] = [];
  for (let i = 0; i < cfg.sizes.length; i++) {
    const size = cfg.sizes[i]!;
    const bidSize = floorTo(size * (u > 0 ? 1 - u : 1), cfg.lot);
    const askSize = floorTo(size * (u < 0 ? 1 + u : 1), cfg.lot);
    const bid = floorTo(mid - half - i * spacing, cfg.tick);
    const ask = ceilTo(mid + half + i * spacing, cfg.tick);
    if (bidSize > 0 && bid > 0) out.push({ side: 'bid', price: bid, size: bidSize, clientId: 100 + i });
    if (askSize > 0) out.push({ side: 'ask', price: ask, size: askSize, clientId: 200 + i });
  }
  return out;
}

export interface OutcomeQuoteConfig {
  /** Contracts per level, best level first (levels = sizes.length; ≤ 4 per side). */
  sizes: number[];
  /** Half-spread at level 0, probability units (0.02 = 2 cents). */
  halfSpread: number;
  levelSpacing: number;
  /** |net YES| at which the inventory-increasing side is switched off, contracts. */
  maxInventory: number;
  /** Mid shift at max inventory, probability units. */
  skew: number;
  /** Spot move (fraction) the quote must survive between requotes; widens by |Δ|·S·move. */
  requoteMove: number;
  tick: number;
  minPrice: number;
  maxPrice: number;
  /** Pull all quotes this many seconds before expiry. */
  stopBeforeExpiry: number;
}

/** Depth (PM, 2 Dec 2026): 150 + 250 + 400 = 800 contracts per side covers a ~$5k protected ticket. */
export const DEFAULT_OUTCOME_QUOTES: OutcomeQuoteConfig = {
  sizes: [150, 250, 400],
  halfSpread: 0.02,
  levelSpacing: 0.01,
  maxInventory: 5000,
  skew: 0.02,
  requoteMove: 0.002,
  tick: 0.01,
  minPrice: 0.01,
  maxPrice: 0.99,
  stopBeforeExpiry: 30,
};

export interface OutcomeQuoteInput {
  spot: number;
  /** Pyth confidence, USD. */
  conf: number;
  strike: number;
  side: OutcomeSide;
  sigma: number;
  tauSeconds: number;
  /** Net YES held (yes − no). */
  inventory: number;
}

export function outcomeQuotes(q: OutcomeQuoteInput, cfg: OutcomeQuoteConfig): { fair: number; orders: QuoteOrder[] } {
  const fv = { spot: q.spot, strike: q.strike, sigma: q.sigma, tauSeconds: q.tauSeconds, side: q.side };
  const fair = yesFairValue(fv);
  if (q.tauSeconds <= cfg.stopBeforeExpiry) return { fair, orders: [] };
  const delta = Math.abs(yesDelta(fv));
  const half = cfg.halfSpread + delta * (q.spot * cfg.requoteMove + q.conf);
  const u = Math.max(-1, Math.min(1, q.inventory / cfg.maxInventory));
  const mid = fair - u * cfg.skew;
  const orders: QuoteOrder[] = [];
  for (let i = 0; i < cfg.sizes.length; i++) {
    const bidSize = Math.floor(cfg.sizes[i]! * (u > 0 ? 1 - u : 1));
    const askSize = Math.floor(cfg.sizes[i]! * (u < 0 ? 1 + u : 1));
    const bid = floorTo(mid - half - i * cfg.levelSpacing, cfg.tick);
    const ask = ceilTo(mid + half + i * cfg.levelSpacing, cfg.tick);
    if (bidSize > 0 && bid >= cfg.minPrice && bid <= cfg.maxPrice) orders.push({ side: 'bid', price: bid, size: bidSize, clientId: 100 + i });
    if (askSize > 0 && ask <= cfg.maxPrice && ask >= cfg.minPrice) orders.push({ side: 'ask', price: ask, size: askSize, clientId: 200 + i });
  }
  return { fair, orders };
}

/** Same set of (side, price, size)? Used to skip requotes that would change nothing. */
export function sameQuotes(a: readonly QuoteOrder[], b: readonly QuoteOrder[]): boolean {
  if (a.length !== b.length) return false;
  const key = (o: QuoteOrder) => `${o.side}:${o.price}:${o.size}`;
  const sa = a.map(key).sort();
  const sb = b.map(key).sort();
  return sa.every((x, i) => x === sb[i]);
}
