/**
 * Pure planning for the keeper: which outcome markets should exist, which are due for
 * settlement, which can be closed. No I/O, so it is unit-tested directly.
 */
import { nextExpiries, strikeLadder } from '@abhaya/shared';
import type { Asset, ExpirySeries, LadderOptions, OutcomeSide } from '@abhaya/shared';
import type { Market, NewOutcomeMarket, OutcomeMarket } from '../chain/engine.ts';

/**
 * Which side(s) to list per strike:
 *   'above'   every strike is "ASSET above K at T" (Predict: "SOL > X at 21:00?")
 *   'protect' strikes below spot are "below K" (protects longs), strikes above spot are
 *             "above K" (protects shorts), the at-the-money strike gets both.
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

export const DEFAULT_SERIES: readonly SeriesConfig[] = [
  { series: 'predict-hourly', enabled: true, lookahead: 2, sides: 'above', ladder: { levels: 5, sigmaStep: 0.5 } },
  { series: 'protect-daily', enabled: true, lookahead: 2, sides: 'protect', ladder: { levels: 5, sigmaStep: 0.5 } },
  { series: 'protect-weekly', enabled: true, lookahead: 2, sides: 'protect', ladder: { levels: 5, sigmaStep: 0.5 } },
  // Devnet demo: fewer strikes because it lists 6 expiries an hour (rent).
  { series: 'demo-10m', enabled: false, lookahead: 2, sides: 'protect', ladder: { levels: 2, sigmaStep: 0.75 } },
];

function sidesFor(policy: SidePolicy, strike: number, center: number): OutcomeSide[] {
  if (policy === 'above') return ['above'];
  if (strike < center) return ['below'];
  if (strike > center) return ['above'];
  return ['below', 'above'];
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
 * Markets to create. A ladder is laid once per (asset, series, expiry), centered on spot
 * at listing time; an expiry that already has any market is left alone so strikes never
 * move under users.
 */
export function planNewMarkets(input: PlanInput): NewOutcomeMarket[] {
  const listed = new Set<string>();
  for (const m of input.existing) if (m.kind === 'outcome' && !m.replay) listed.add(`${m.asset}:${m.series}:${m.expiry}`);
  const out: NewOutcomeMarket[] = [];
  for (const cfg of input.series) {
    if (!cfg.enabled) continue;
    for (const expiry of nextExpiries(cfg.series, input.now, cfg.lookahead)) {
      for (const asset of input.assets) {
        if (listed.has(`${asset}:${cfg.series}:${expiry}`)) continue;
        const ladder = strikeLadder(input.spot[asset], input.sigma[asset], expiry - input.now, cfg.ladder);
        for (const strike of ladder.strikes) {
          for (const side of sidesFor(cfg.sides, strike, ladder.center)) {
            out.push({ asset, side, strike, expiry, series: cfg.series });
          }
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
