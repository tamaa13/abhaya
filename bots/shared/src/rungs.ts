/**
 * Protection ladder rungs (PM decisions, 2 Dec 2026). Shared by the keeper (listing, closing),
 * the MM (which books to quote) and the web ticket (which rungs to offer), so all three agree.
 *
 *   PROTECT_OFFSETS  fixed distances from spot, both sides (SOL ±5/7.5/10/15%, BTC ±2.5/3.75/5/7.5%)
 *   RECENTER_TOL     half a step: the keeper re-lays the ladder when spot drifts this far
 *   RUNG_BANDS       a protect rung is only useful between min and max distance from spot
 *
 * isActiveRung(m, spot): offer / quote this rung. Unsettled, and for protect series: inside the
 *   band AND within RECENTER_TOL of a current ladder target (the same tolerance the keeper re-lays
 *   at), so a re-laid ladder replaces old rungs instead of piling up rent.
 * superseded(m, spot): a protect rung with no open position (openPairs == 0) that is no longer
 *   active. The MM pulls its quotes; the keeper closes it once both books are empty (program
 *   refuses inside T − 5 min). Note: the program's `holders` also counts accounts that only have
 *   resting orders (the MM's own quotes), and cancel_all frees them, so `holders` is not the
 *   right test here; any YES/NO position implies openPairs > 0.
 */
import type { Asset } from './feeds.ts';
import type { OutcomeSide } from './fairValue.ts';
import { niceStep } from './ladder.ts';

export const PROTECT_OFFSETS: Readonly<Record<Asset, readonly number[]>> = {
  SOL: [0.05, 0.075, 0.1, 0.15],
  BTC: [0.025, 0.0375, 0.05, 0.075],
};
/** Half of the smallest step between rungs (SOL 2.5% → 1.25%, BTC 1.25% → 0.625%). */
export const RECENTER_TOL: Readonly<Record<Asset, number>> = { SOL: 0.0125, BTC: 0.00625 };
export const RUNG_BANDS: Readonly<Record<Asset, { min: number; max: number }>> = {
  SOL: { min: 0.025, max: 0.2 },
  BTC: { min: 0.0125, max: 0.1 },
};
/** Active if within this multiple of RECENTER_TOL of a current target. 1 = the same tolerance the re-lay uses, so every target has exactly one rung and stale rungs close (keeps the rent float ≤ ~1.5 SOL). */
export const ACTIVE_TOL_MULT = 1;

/** Strike rounding unit for fixed-distance ladders: a "nice" number near 0.25% of spot (SOL $0.2, BTC $200). */
export function pctStrikeUnit(spot: number): number {
  return niceStep(spot * 0.0025);
}

/** (side, strike) targets of the fixed-distance ladder around `spot`. */
export function pctLadder(spot: number, offsets: readonly number[]): Array<{ side: OutcomeSide; strike: number }> {
  const unit = pctStrikeUnit(spot);
  const r = (x: number) => Number((Math.round(x / unit) * unit).toPrecision(12));
  return [...offsets.map((o) => ({ side: 'below' as const, strike: r(spot * (1 - o)) })), ...offsets.map((o) => ({ side: 'above' as const, strike: r(spot * (1 + o)) }))];
}

export function isProtectSeries(series: string): boolean {
  return series === 'protect-daily' || series === 'protect-weekly';
}

/** Distance of a rung from spot on its protective side: "below K" → (S − K)/S, "above K" → (K − S)/S. */
export function rungDistance(side: OutcomeSide, strike: number, spot: number): number {
  return side === 'below' ? (spot - strike) / spot : (strike - spot) / spot;
}

export interface RungMarket {
  asset: Asset;
  side: OutcomeSide;
  strike: number;
  series: string;
  settled?: boolean;
  /** Outstanding YES/NO pairs (the market's open interest). */
  openPairs?: number;
}

export function isActiveRung(m: RungMarket, spot: number): boolean {
  if (m.settled) return false;
  if (!isProtectSeries(m.series)) return true;
  const d = rungDistance(m.side, m.strike, spot);
  const band = RUNG_BANDS[m.asset];
  if (d < band.min || d > band.max) return false;
  const tol = RECENTER_TOL[m.asset] * ACTIVE_TOL_MULT;
  return pctLadder(spot, PROTECT_OFFSETS[m.asset]).some((t) => t.side === m.side && Math.abs(m.strike / t.strike - 1) <= tol);
}

export function superseded(m: RungMarket, spot: number): boolean {
  return isProtectSeries(m.series) && !m.settled && (m.openPairs ?? 0) === 0 && !isActiveRung(m, spot);
}
