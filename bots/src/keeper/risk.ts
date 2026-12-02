/**
 * Pure liquidation pre-filter and auto-roll planning. The program re-checks everything;
 * the keeper only decides which transactions are worth sending.
 */
import { DEFAULT_MARGIN_PARAMS, margin, seriesPeriodSeconds } from '@abhaya/shared';
import type { Asset, MarginParams, OutcomeHolding, Portfolio } from '@abhaya/shared';
import type { AccountSnapshot, BookSnapshot, Market, OutcomeMarket } from '../chain/engine.ts';

export interface RiskContext {
  now: number;
  spot: Readonly<Record<Asset, number>>;
  sigma: Readonly<Record<Asset, number>>;
  markets: ReadonlyMap<string, Market>;
  books?: ReadonlyMap<string, BookSnapshot>;
  params?: Readonly<Record<Asset, MarginParams>>;
}

/** Convert an on-chain account to the shared margin model for its perp's asset. */
export function toPortfolio(a: AccountSnapshot, ctx: RiskContext): { asset: Asset; portfolio: Portfolio } | null {
  if (!a.perp || a.perp.size === 0) return null;
  const asset = a.perp.asset;
  const outcomes: OutcomeHolding[] = [];
  for (const pos of a.outcomes) {
    const m = ctx.markets.get(pos.marketId);
    // Only same-asset, live outcomes offset the perp; others are valued as plain credit
    // by the program and ignored here (conservative for a pre-filter).
    if (!m || m.kind !== 'outcome' || m.asset !== asset || m.settled) continue;
    const book = ctx.books?.get(m.id);
    const h: OutcomeHolding = {
      side: m.side,
      strike: m.strike,
      tauSeconds: Math.max(0, m.expiry - ctx.now),
      sigma: m.sigma ?? ctx.sigma[asset],
      yes: pos.yes,
      no: pos.no,
    };
    if (book) h.top = { bestYesBid: book.bids[0]?.price ?? null, bestYesAsk: book.asks[0]?.price ?? null };
    outcomes.push(h);
  }
  return {
    asset,
    portfolio: { collateral: a.collateral, perpSize: a.perp.size, perpEntry: a.perp.entry, fundingOwed: a.perp.fundingOwed, outcomes },
  };
}

export interface LiquidationCandidate {
  address: string;
  asset: Asset;
  equity: number;
  maintenance: number;
  /** equity / maintenance; < 1 means liquidatable. */
  healthRatio: number;
}

/**
 * Accounts at or below `threshold` × MM, worst first. threshold > 1 gives a watch list;
 * the keeper only sends liquidate for ratio < 1.
 */
export function scanLiquidations(accounts: readonly AccountSnapshot[], ctx: RiskContext, threshold = 1): LiquidationCandidate[] {
  const params = ctx.params ?? DEFAULT_MARGIN_PARAMS;
  const out: LiquidationCandidate[] = [];
  for (const a of accounts) {
    const pf = toPortfolio(a, ctx);
    if (!pf) continue;
    const r = margin(pf.portfolio, ctx.spot[pf.asset], params[pf.asset]);
    const ratio = r.maintenanceMargin > 0 ? r.equity / r.maintenanceMargin : Number.POSITIVE_INFINITY;
    if (ratio < threshold) out.push({ address: a.address, asset: pf.asset, equity: r.equity, maintenance: r.maintenanceMargin, healthRatio: ratio });
  }
  return out.sort((x, y) => x.healthRatio - y.healthRatio);
}

export interface RollAction {
  account: string;
  from: string;
  to: string;
  contracts: number;
}

/** Rolls stay within a family: daily/weekly protection, or the 10-minute demo series. */
function rollFamily(series: OutcomeMarket['series']): string | null {
  if (series === 'protect-daily' || series === 'protect-weekly') return 'protect';
  if (series === 'demo-10m') return 'demo';
  return null;
}

/**
 * For accounts that opted in on-chain, roll protection that expires within the roll
 * window into the NEAREST next expiry of the same family and side (continuous cover at
 * the lowest premium; a weekly position may roll into a daily one), choosing the listed
 * strike closest to the original (ties: the more protective one: lower for "below",
 * higher for "above"). Window: 10% of the series period, at least 2 minutes. The
 * program enforces the user's max premium per contract.
 */
export function planRolls(accounts: readonly AccountSnapshot[], markets: readonly Market[], now: number): RollAction[] {
  const outcomes = markets.filter((m): m is OutcomeMarket => m.kind === 'outcome' && !m.settled && !m.replay);
  const actions: RollAction[] = [];
  for (const a of accounts) {
    if (!a.autoRoll?.enabled) continue;
    for (const pos of a.outcomes) {
      if (pos.yes <= 0) continue;
      const m = outcomes.find((x) => x.id === pos.marketId);
      const family = m ? rollFamily(m.series) : null;
      if (!m || family === null || m.series === 'replay') continue;
      // Only roll while the perp it protects is still open (long ↔ below, short ↔ above).
      const perp = a.perp;
      if (!perp || perp.asset !== m.asset || perp.size === 0) continue;
      if ((perp.size > 0 ? 'below' : 'above') !== m.side) continue;
      const window = Math.max(120, 0.1 * seriesPeriodSeconds(m.series));
      if (m.expiry - now > window || m.expiry <= now) continue;
      const next = outcomes
        .filter((x) => x.asset === m.asset && x.side === m.side && rollFamily(x.series) === family && x.expiry > m.expiry)
        .sort((x, y) => x.expiry - y.expiry);
      const nextExpiry = next[0]?.expiry;
      if (nextExpiry === undefined) continue;
      const candidates = next.filter((x) => x.expiry === nextExpiry);
      candidates.sort((x, y) => {
        const d = Math.abs(x.strike - m.strike) - Math.abs(y.strike - m.strike);
        if (d !== 0) return d;
        return m.side === 'below' ? x.strike - y.strike : y.strike - x.strike;
      });
      const to = candidates[0];
      if (to) actions.push({ account: a.address, from: m.id, to: to.id, contracts: pos.yes });
    }
  }
  return actions;
}
