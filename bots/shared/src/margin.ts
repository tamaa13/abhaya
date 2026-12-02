/**
 * Reference scenario margin, DESIGN.md §4 + §12. The PROGRAM IS THE SOURCE OF TRUTH;
 * this mirror exists so the web ticket can show "without vs with protection" before
 * signing, and so the keeper can pre-filter liquidation candidates. Parameters must be
 * kept in step with the program's constants (see bots/README.md).
 *
 *   E(S)  = C + q·(S − entry) − funding + Σ credit_i(S)
 *   IM    = max(minImFrac·|q|·S,  max(0, −min_s ΔE(s)) + bufferFrac·|q|·S)
 *   MM    = mmFrac · IM            (at current S)
 *   liquidatable iff E(S) < MM(S)
 *
 * Scenarios: 7 evenly spaced moves in [−range, +range]; outcomes are re-valued with the
 * lognormal model in each scenario (never the book). Current outcome credit uses
 * min(best bid, model) × (1 − h) when a book top is given, else model × (1 − h).
 *
 * Defaults reproduce the LOCKED leverage caps (§12):
 *   no protection   IM = range + buffer  → SOL 7.5%+2.5% = 10% (10x), BTC 3.75%+1.25% = 5% (20x)
 *   with protection IM ≥ minImFrac        → SOL 5% (20x), BTC 2.5% (40x)
 */
import type { Asset } from './feeds.ts';
import type { OutcomeSide } from './fairValue.ts';
import { yesFairValue } from './fairValue.ts';
import type { BookTop } from './credit.ts';
import { outcomeCredit } from './credit.ts';

export interface MarginParams {
  /** Scenario half-range as a fraction of spot (SOL 0.075, BTC 0.0375). */
  scenarioRange: number;
  /** Number of scenarios (odd, includes 0). */
  scenarioCount: number;
  /** Buffer added to the worst scenario loss, fraction of notional. */
  bufferFrac: number;
  /** IM floor, fraction of notional = 1 / max protected leverage. */
  minImFrac: number;
  /** MM as a fraction of IM. */
  mmFrac: number;
  /** Outcome haircut h. */
  haircut: number;
  /**
   * 'points': worst ΔE over the scenario points only (DESIGN.md §4 as written).
   * 'interval': worst over each interval between adjacent points of the sum of each
   *   component's worse endpoint. Every component (perp, each outcome side) is monotone
   *   in S, so this is a true lower bound of ΔE on the whole range: an outcome struck just
   *   inside a grid point cannot earn credit the grid would miss. Same 7 evaluations.
   */
  scenarioMode: 'points' | 'interval';
}

export const DEFAULT_MARGIN_PARAMS: Readonly<Record<Asset, MarginParams>> = {
  SOL: { scenarioRange: 0.075, scenarioCount: 7, bufferFrac: 0.025, minImFrac: 1 / 20, mmFrac: 0.5, haircut: 0.1, scenarioMode: 'interval' },
  BTC: { scenarioRange: 0.0375, scenarioCount: 7, bufferFrac: 0.0125, minImFrac: 1 / 40, mmFrac: 0.5, haircut: 0.1, scenarioMode: 'interval' },
};

export interface OutcomeHolding {
  side: OutcomeSide;
  strike: number;
  /** Seconds to expiry. */
  tauSeconds: number;
  sigma: number;
  yes: number;
  no: number;
  /** Book top for the min(bid, model) credit rule; omit to use model only. */
  top?: BookTop;
  /** Optional per-market credit cap, USD. */
  capUsd?: number;
}

export interface Portfolio {
  /** USDC balance. */
  collateral: number;
  /** Signed perp size in base units (SOL, BTC). */
  perpSize: number;
  perpEntry: number;
  /** Accrued funding owed (positive = owed by the user). */
  fundingOwed?: number;
  outcomes: OutcomeHolding[];
}

function modelCredit(o: OutcomeHolding, spot: number, haircut: number): number {
  const v = yesFairValue({ spot, strike: o.strike, sigma: o.sigma, tauSeconds: o.tauSeconds, side: o.side });
  const raw = (o.yes * v + o.no * (1 - v)) * (1 - haircut);
  return o.capUsd === undefined ? raw : Math.min(raw, o.capUsd);
}

function currentCredit(o: OutcomeHolding, spot: number, haircut: number): number {
  if (!o.top) return modelCredit(o, spot, haircut);
  const v = yesFairValue({ spot, strike: o.strike, sigma: o.sigma, tauSeconds: o.tauSeconds, side: o.side });
  const c = { yes: o.yes, no: o.no, modelYes: v, top: o.top, haircut };
  return outcomeCredit(o.capUsd === undefined ? c : { ...c, capUsd: o.capUsd });
}

/** Model-valued equity at spot S (used for scenarios and liquidation-price search). */
export function modelEquity(p: Portfolio, spot: number, params: MarginParams): number {
  let e = p.collateral + p.perpSize * (spot - p.perpEntry) - (p.fundingOwed ?? 0);
  for (const o of p.outcomes) e += modelCredit(o, spot, params.haircut);
  return e;
}

/** Equity at spot S with the min(bid, model) credit rule. */
export function equity(p: Portfolio, spot: number, params: MarginParams): number {
  let e = p.collateral + p.perpSize * (spot - p.perpEntry) - (p.fundingOwed ?? 0);
  for (const o of p.outcomes) e += currentCredit(o, spot, params.haircut);
  return e;
}

export function scenarioMoves(params: MarginParams): number[] {
  const n = params.scenarioCount;
  if (n < 1 || n % 2 === 0) throw new RangeError('scenarioCount must be odd and ≥ 1');
  if (n === 1) return [0];
  const half = (n - 1) / 2;
  return Array.from({ length: n }, (_, i) => ((i - half) / half) * params.scenarioRange);
}

export interface MarginResult {
  equity: number;
  initialMargin: number;
  maintenanceMargin: number;
  /** Worst scenario ΔE (≤ 0) and the move that produced it. */
  worstLoss: number;
  worstMove: number;
  notional: number;
  /** notional / IM, or Infinity with no perp. */
  effectiveLeverage: number;
  liquidatable: boolean;
  freeCollateral: number;
}

/** ΔE of each component (perp first, then each outcome) at each scenario move. */
function componentDeltas(p: Portfolio, spot: number, params: MarginParams, moves: number[]): number[][] {
  const perp = moves.map((m) => p.perpSize * spot * m);
  const outs = p.outcomes.map((o) => {
    const now = modelCredit(o, spot, params.haircut);
    return moves.map((m) => modelCredit(o, spot * (1 + m), params.haircut) - now);
  });
  return [perp, ...outs];
}

export function margin(p: Portfolio, spot: number, params: MarginParams): MarginResult {
  const notional = Math.abs(p.perpSize) * spot;
  const moves = scenarioMoves(params);
  const comps = componentDeltas(p, spot, params, moves);
  let worstLoss = 0;
  let worstMove = 0;
  if (params.scenarioMode === 'points' || moves.length === 1) {
    moves.forEach((m, i) => {
      const d = comps.reduce((s, c) => s + c[i]!, 0);
      if (d < worstLoss) {
        worstLoss = d;
        worstMove = m;
      }
    });
  } else {
    for (let i = 0; i + 1 < moves.length; i++) {
      const d = comps.reduce((s, c) => s + Math.min(c[i]!, c[i + 1]!), 0);
      if (d < worstLoss) {
        worstLoss = d;
        // report the outer end of the interval
        worstMove = Math.abs(moves[i]!) > Math.abs(moves[i + 1]!) ? moves[i]! : moves[i + 1]!;
      }
    }
  }
  const im = notional === 0 && worstLoss === 0 ? 0 : Math.max(params.minImFrac * notional, -worstLoss + params.bufferFrac * notional);
  const mm = params.mmFrac * im;
  const e = equity(p, spot, params);
  return {
    equity: e,
    initialMargin: im,
    maintenanceMargin: mm,
    worstLoss,
    worstMove,
    notional,
    effectiveLeverage: im > 0 ? notional / im : Number.POSITIVE_INFINITY,
    liquidatable: e < mm,
    freeCollateral: e - im,
  };
}

/** Liquidation condition evaluated with model credit (the book at a future price is unknown). */
function healthAt(p: Portfolio, s: number, params: MarginParams): number {
  const r = margin({ ...p, outcomes: p.outcomes.map((o) => ({ ...o, top: undefined })) }, s, params);
  return r.equity - r.maintenanceMargin;
}

/**
 * Spot at which the account first becomes liquidatable, moving against the perp from
 * `spot` (down for longs, up for shorts), holding time-to-expiry fixed. null = no perp, or
 * not liquidatable within [spot/20, spot·20]. Model-valued (see healthAt).
 */
export function liquidationPrice(p: Portfolio, spot: number, params: MarginParams): number | null {
  if (p.perpSize === 0) return null;
  const dir = p.perpSize > 0 ? -1 : 1;
  if (healthAt(p, spot, params) < 0) return spot;
  // Walk in 0.25% steps to bracket the first crossing, then bisect.
  let prev = spot;
  for (let i = 1; i <= 4000; i++) {
    const s = spot * (1 + dir * 0.0025 * i);
    if (s <= spot / 20 || s >= spot * 20) return null;
    if (healthAt(p, s, params) < 0) {
      let lo = prev;
      let hi = s;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (healthAt(p, mid, params) < 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    prev = s;
  }
  return null;
}
