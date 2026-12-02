/**
 * Pure planning for the keeper: which outcome markets should exist, which are due for
 * settlement, which can be closed. No I/O, so it is unit-tested directly.
 */
import { nextExpiries, niceStep, seriesPeriodSeconds, strikeLadder } from '@abhaya/shared';
import type { Asset, ExpirySeries, LadderOptions, OutcomeSide } from '@abhaya/shared';
import type { Market, NewOutcomeMarket, OutcomeMarket } from '../chain/engine.ts';

/**
 * Which side to list per strike (ONE market per strike: in the merged YES/NO book,
 * "above K" YES is "below K" NO, except at S_T == K, so listing both would split liquidity):
 *   'above'   every strike is "ASSET above K at T" (Predict: "SOL > X at 21:00?")
 *   'protect' strikes below spot are "below K" (protects longs), strikes above are "above K"
 *             (protects shorts).
 */
export type SidePolicy = 'above' | 'protect';

/**
 * How strikes are laid out for a series:
 *   'sigma'  near-the-money ladder, step scaled to σ√τ (Predict: "SOL > X at 21:00?")
 *   'pct'    fixed distances from spot on BOTH sides (Protect): "below" strikes protect longs,
 *            "above" strikes protect shorts. Re-laid when spot drifts by `recenter` (fraction).
 */
export type LadderSpec =
  | { kind: 'sigma'; opts: LadderOptions }
  | { kind: 'pct'; offsets: Readonly<Record<Asset, readonly number[]>>; recenter?: Readonly<Record<Asset, number>> };

export interface SeriesConfig {
  series: ExpirySeries;
  enabled: boolean;
  /** How many upcoming expiries to keep listed. */
  lookahead: number;
  sides: SidePolicy;
  ladder: LadderSpec;
}

/**
 * Protect ladder (PM, 2 Dec 2026): a protection strike only 2–3% from spot cost ~10% of the
 * position per day. Protection now sits at fixed distances on both sides:
 *   SOL ±5 / 7.5 / 10 / 15 %   BTC ±2.5 / 3.75 / 5 / 7.5 %
 * Re-centring is OFF by default: the program only closes SETTLED markets, so every re-laid
 * ladder holds ~0.18 SOL of rent until expiry. Simulated week (20 paths, σ SOL 0.737 / BTC 0.58):
 * peak rent float 1.53 SOL with no re-centre vs 2.9 (1–2 steps) and 5.6 (half a step).
 * PROTECT_RECENTER=1 enables it (daily: 1 step, weekly: 2 steps). Each new daily expiry is
 * listed fresh at the current spot anyway.
 */
export const PROTECT_OFFSETS: Readonly<Record<Asset, readonly number[]>> = {
  SOL: [0.05, 0.075, 0.1, 0.15],
  BTC: [0.025, 0.0375, 0.05, 0.075],
};

/**
 * Predict hourly: 5 near-the-money strikes per asset. Protect daily + weekly: 8 strikes per
 * asset (4 each side). Lean lookahead (next 2 hourly, next daily, next weekly); the 10-minute
 * demo series only with DEMO_MODE=1. Settled markets are claimed and closed.
 */
export const RECENTER = {
  daily: { SOL: 0.025, BTC: 0.0125 },
  weekly: { SOL: 0.05, BTC: 0.025 },
} as const;

export const DEFAULT_SERIES: readonly SeriesConfig[] = [
  { series: 'predict-hourly', enabled: true, lookahead: 2, sides: 'above', ladder: { kind: 'sigma', opts: { levels: 2, sigmaStep: 0.5 } } },
  { series: 'protect-daily', enabled: true, lookahead: 1, sides: 'protect', ladder: { kind: 'pct', offsets: PROTECT_OFFSETS } },
  { series: 'protect-weekly', enabled: true, lookahead: 1, sides: 'protect', ladder: { kind: 'pct', offsets: PROTECT_OFFSETS } },
  { series: 'demo-10m', enabled: false, lookahead: 2, sides: 'protect', ladder: { kind: 'sigma', opts: { levels: 2, sigmaStep: 0.75 } } },
];

function sideFor(policy: SidePolicy, strike: number, center: number): OutcomeSide {
  if (policy === 'above') return 'above';
  return strike <= center ? 'below' : 'above';
}

export function marketKey(m: { asset: Asset; side: OutcomeSide; strike: number; expiry: number }): string {
  return `${m.asset}:${m.side}:${m.strike}:${m.expiry}`;
}

/** Strike rounding unit for fixed-distance ladders: a "nice" number near 0.25% of spot (SOL $0.2, BTC $200). */
export function pctStrikeUnit(spot: number): number {
  return niceStep(spot * 0.0025);
}

/** (side, strike) targets of a fixed-distance ladder around `spot`. */
export function pctLadder(spot: number, offsets: readonly number[]): Array<{ side: OutcomeSide; strike: number }> {
  const unit = pctStrikeUnit(spot);
  const r = (x: number) => Number((Math.round(x / unit) * unit).toPrecision(12));
  return [...offsets.map((o) => ({ side: 'below' as const, strike: r(spot * (1 - o)) })), ...offsets.map((o) => ({ side: 'above' as const, strike: r(spot * (1 + o)) }))];
}

export interface PlanInput {
  now: number;
  assets: readonly Asset[];
  spot: Readonly<Record<Asset, number>>;
  sigma: Readonly<Record<Asset, number>>;
  series: readonly SeriesConfig[];
  existing: readonly Market[];
}

/**
 * Markets to create. The listing unit is (asset, expiry). Series can share an expiry
 * (Friday 08:00 is both daily and weekly), so the ladders of every series that has the expiry
 * in its lookahead are merged into one set of (side, strike) markets, labelled with the
 * longest series; identical (asset, side, strike, expiry) PDAs must never be planned twice.
 *   - first listing: every member ladder, centered on spot.
 *   - later: 'sigma' ladders are never moved (short-lived). 'pct' ladders are re-laid when no
 *     existing "below" strike is within `recenter` of the first rung's target; only (side,
 *     strike) pairs not already listed are created. Old strikes stay until they settle.
 */
export function planNewMarkets(input: PlanInput): NewOutcomeMarket[] {
  const existingBy = new Map<string, Array<{ side: OutcomeSide; strike: number }>>();
  for (const m of input.existing) {
    if (m.kind !== 'outcome') continue;
    const k = `${m.asset}:${m.expiry}`;
    existingBy.set(k, [...(existingBy.get(k) ?? []), { side: m.side, strike: m.strike }]);
  }
  const members = new Map<number, SeriesConfig[]>();
  for (const cfg of input.series) {
    if (!cfg.enabled) continue;
    for (const e of nextExpiries(cfg.series, input.now, cfg.lookahead)) members.set(e, [...(members.get(e) ?? []), cfg]);
  }
  const out: NewOutcomeMarket[] = [];
  for (const expiry of [...members.keys()].sort((a, b) => a - b)) {
    const cfgs = members.get(expiry)!.sort((a, b) => seriesPeriodSeconds(b.series) - seriesPeriodSeconds(a.series));
    const label = cfgs[0]!.series;
    for (const asset of input.assets) {
      const spot = input.spot[asset];
      const have = existingBy.get(`${asset}:${expiry}`) ?? [];
      const seen = new Set(have.map((x) => `${x.side}:${x.strike}`));
      const add = (side: OutcomeSide, strike: number) => {
        const k = `${side}:${strike}`;
        if (seen.has(k)) return;
        seen.add(k);
        out.push({ asset, side, strike, expiry, series: label });
      };
      for (const cfg of cfgs) {
        if (cfg.ladder.kind === 'sigma') {
          if (have.length) continue;
          const ladder = strikeLadder(spot, input.sigma[asset], expiry - input.now, cfg.ladder.opts);
          for (const strike of ladder.strikes) add(sideFor(cfg.sides, strike, ladder.center), strike);
          continue;
        }
        const offsets = cfg.ladder.offsets[asset];
        if (have.length) {
          // Re-lay only when the nearest rung on EITHER side (longs: below, shorts: above) has
          // drifted more than `recenter` from where the first rung should be now.
          if (!cfg.ladder.recenter) continue;
          const tol = cfg.ladder.recenter[asset];
          const near = (side: OutcomeSide, target: number) => have.some((x) => x.side === side && Math.abs(x.strike / target - 1) <= tol);
          if (near('below', spot * (1 - offsets[0]!)) && near('above', spot * (1 + offsets[0]!))) continue;
        }
        for (const t of pctLadder(spot, offsets)) add(t.side, t.strike);
      }
    }
  }
  return out;
}

export interface SettlementGroup {
  asset: Asset;
  expiry: number;
  marketIds: string[];
}

/**
 * Unsettled outcome markets past expiry, grouped by (asset, expiry) so one price account
 * settles the whole ladder. `graceSeconds` waits for Pyth to publish at/after T.
 */
export function dueForSettlement(markets: readonly Market[], now: number, graceSeconds = 5): SettlementGroup[] {
  const groups = new Map<string, SettlementGroup>();
  for (const m of markets) {
    if (m.kind !== 'outcome' || m.settled || m.expiry > now - graceSeconds) continue;
    const k = `${m.asset}:${m.expiry}`;
    let g = groups.get(k);
    if (!g) {
      g = { asset: m.asset, expiry: m.expiry, marketIds: [] };
      groups.set(k, g);
    }
    g.marketIds.push(m.id);
  }
  return [...groups.values()].sort((a, b) => a.expiry - b.expiry);
}

export function closable(markets: readonly Market[]): OutcomeMarket[] {
  return markets.filter((m): m is OutcomeMarket => m.kind === 'outcome' && m.settled && m.closable === true);
}

/**
 * Funding is due a full interval after the last crank: the program requires
 * now ≥ last_funding_ts + FUNDING_INTERVAL_SEC (3600), else FundingTooEarly (perp.rs).
 */
export function fundingDue(lastFundingTs: number, now: number, periodSeconds = 3600): boolean {
  return now >= lastFundingTs + periodSeconds;
}
