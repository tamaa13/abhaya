/**
 * Pure planning for the keeper: which outcome markets should exist, which are due for
 * settlement, which can be closed. No I/O, so it is unit-tested directly.
 */
import { nextExpiries, seriesPeriodSeconds, strikeLadder } from '@abhaya/shared';
import type { Asset, ExpirySeries, LadderOptions, OutcomeSide } from '@abhaya/shared';
import type { Market, NewOutcomeMarket, OutcomeMarket } from '../chain/engine.ts';

/**
 * Which side to list per strike (ONE market per strike: in the merged YES/NO book,
 * "above K" YES is "below K" NO, except at S_T == K, so listing both would split liquidity):
 *   'above'   every strike is "ASSET above K at T" (Predict: "SOL > X at 21:00?")
 *   'protect' strikes at or below the center are "below K" (protects longs), strikes above
 *             are "above K" (protects shorts). A short wanting ATM cover buys NO on "below K".
 */
export type SidePolicy = 'above' | 'protect';

export interface SeriesConfig {
  series: ExpirySeries;
  enabled: boolean;
  /** How many upcoming expiries to keep listed. */
  lookahead: number;
  sides: SidePolicy;
  ladder: LadderOptions;
}

/**
 * 5 strikes per asset per expiry (PM decision 2 Dec 2026, devnet rent). Protect ladders
 * are wider (0.75σ√τ steps) so their outer strikes sit near 10x–20x liquidation distances.
 * Lean lookahead (next 2 hourly, next daily, next weekly) keeps the rent float at ~50
 * markets / 1.13 SOL peak (a simulated week); the 10-minute demo series only runs with
 * DEMO_MODE=1 (+20 markets). Settled markets are claimed and closed.
 */
export const DEFAULT_SERIES: readonly SeriesConfig[] = [
  { series: 'predict-hourly', enabled: true, lookahead: 2, sides: 'above', ladder: { levels: 2, sigmaStep: 0.5 } },
  { series: 'protect-daily', enabled: true, lookahead: 1, sides: 'protect', ladder: { levels: 2, sigmaStep: 0.75 } },
  { series: 'protect-weekly', enabled: true, lookahead: 1, sides: 'protect', ladder: { levels: 2, sigmaStep: 0.75 } },
  { series: 'demo-10m', enabled: false, lookahead: 2, sides: 'protect', ladder: { levels: 2, sigmaStep: 0.75 } },
];

function sideFor(policy: SidePolicy, strike: number, center: number): OutcomeSide {
  if (policy === 'above') return 'above';
  return strike <= center ? 'below' : 'above';
}

export function marketKey(m: { asset: Asset; side: OutcomeSide; strike: number; expiry: number }): string {
  return `${m.asset}:${m.side}:${m.strike}:${m.expiry}`;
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
 * Markets to create. The listing unit is (asset, expiry): a ladder is laid once, centered
 * on spot at listing time, and never moved under users. Series can share an expiry
 * (Friday 08:00 is both daily and weekly), so the ladders of every series that has the
 * expiry in its lookahead are merged into one set of (side, strike) markets, labelled with
 * the longest series. Without this, identical (asset, side, strike, expiry) PDAs collide.
 */
export function planNewMarkets(input: PlanInput): NewOutcomeMarket[] {
  const listed = new Set<string>();
  for (const m of input.existing) if (m.kind === 'outcome' && !m.replay) listed.add(`${m.asset}:${m.expiry}`);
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
      if (listed.has(`${asset}:${expiry}`)) continue;
      const seen = new Set<string>();
      for (const cfg of cfgs) {
        const ladder = strikeLadder(input.spot[asset], input.sigma[asset], expiry - input.now, cfg.ladder);
        for (const strike of ladder.strikes) {
          const side = sideFor(cfg.sides, strike, ladder.center);
          const k = `${side}:${strike}`;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ asset, side, strike, expiry, series: label });
        }
      }
    }
  }
  return out;
}

export interface SettlementGroup {
  asset: Asset;
  expiry: number;
  replay: boolean;
  marketIds: string[];
}

/**
 * Unsettled outcome markets past expiry, grouped by (asset, expiry, replay) so one price
 * account settles the whole ladder. `graceSeconds` waits for Pyth to publish at/after T.
 */
export function dueForSettlement(markets: readonly Market[], now: number, graceSeconds = 5, replayNow?: Partial<Record<Asset, number>>): SettlementGroup[] {
  const groups = new Map<string, SettlementGroup>();
  for (const m of markets) {
    if (m.kind !== 'outcome' || m.settled) continue;
    const clock = m.replay ? replayNow?.[m.asset] : now - graceSeconds;
    if (clock === undefined || m.expiry > clock) continue;
    const k = `${m.asset}:${m.expiry}:${m.replay}`;
    let g = groups.get(k);
    if (!g) {
      g = { asset: m.asset, expiry: m.expiry, replay: m.replay, marketIds: [] };
      groups.set(k, g);
    }
    g.marketIds.push(m.id);
  }
  return [...groups.values()].sort((a, b) => a.expiry - b.expiry);
}

export function closable(markets: readonly Market[]): OutcomeMarket[] {
  return markets.filter((m): m is OutcomeMarket => m.kind === 'outcome' && m.settled && m.closable === true);
}

/** Funding is due when the current hour boundary has passed since the last crank. */
export function fundingDue(lastFundingTs: number, now: number, periodSeconds = 3600): boolean {
  return Math.floor(now / periodSeconds) > Math.floor(lastFundingTs / periodSeconds);
}
