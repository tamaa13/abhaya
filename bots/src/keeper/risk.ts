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

/** Shared-model portfolio of one sub-account for one asset (collateral counted separately). */
function assetPortfolio(a: AccountSnapshot, asset: Asset, ctx: RiskContext): Portfolio {
  const perp = [a.perp, ...(a.extraPerps ?? [])].find((p) => p?.asset === asset);
  const outcomes: OutcomeHolding[] = [];
  for (const pos of a.outcomes) {
    const m = ctx.markets.get(pos.marketId);
    if (!m || m.kind !== 'outcome' || m.asset !== asset || m.settled) continue;
    const book = ctx.books?.get(m.id);
    const h: OutcomeHolding = { side: m.side, strike: m.strike, tauSeconds: Math.max(0, m.expiry - ctx.now), sigma: m.sigma ?? ctx.sigma[asset], yes: pos.yes, no: pos.no };
    if (book) h.top = { bestYesBid: book.bids[0]?.price ?? null, bestYesAsk: book.asks[0]?.price ?? null };
    outcomes.push(h);
  }
  return { collateral: 0, perpSize: perp?.size ?? 0, perpEntry: perp?.entry ?? 0, fundingOwed: perp?.fundingOwed ?? 0, outcomes };
}

/** Single-asset view (kept for callers that only care about the main perp). */
export function toPortfolio(a: AccountSnapshot, ctx: RiskContext): { asset: Asset; portfolio: Portfolio } | null {
  if (!a.perp || a.perp.size === 0) return null;
  const p = assetPortfolio(a, a.perp.asset, ctx);
  return { asset: a.perp.asset, portfolio: { ...p, collateral: a.collateral, ...(a.locked ? { locked: a.locked } : {}) } };
}

export interface AccountHealth {
  /** Maintenance equity: collateral − locked + Σ_assets (perp uPnL − funding + model-only leg credit). */
  equity: number;
  /** Σ_assets MM. */
  maintenance: number;
  mainAsset: Asset;
}

/**
 * Liquidation health of a sub-account, summed across assets the way the program does
 * (INTERFACE v0.1 §4): one equity, MM per asset with a perp, model-only leg credit.
 */
export function accountHealth(a: AccountSnapshot, ctx: RiskContext): AccountHealth | null {
  if (!a.perp || a.perp.size === 0) return null;
  const params = ctx.params ?? DEFAULT_MARGIN_PARAMS;
  let equity = a.collateral - (a.locked ?? 0);
  let maintenance = 0;
  for (const asset of ['SOL', 'BTC'] as const) {
    const p = assetPortfolio(a, asset, ctx);
    if (p.perpSize === 0 && p.outcomes.length === 0) continue;
    const r = margin(p, ctx.spot[asset], params[asset]);
    equity += r.maintenanceEquity;
    maintenance += r.maintenanceMargin;
  }
  return { equity, maintenance, mainAsset: a.perp.asset };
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
  const out: LiquidationCandidate[] = [];
  for (const a of accounts) {
    const h = accountHealth(a, ctx);
    if (!h) continue;
    const ratio = h.maintenance > 0 ? h.equity / h.maintenance : Number.POSITIVE_INFINITY;
    if (ratio < threshold) out.push({ address: a.address, asset: h.mainAsset, equity: h.equity, maintenance: h.maintenance, healthRatio: ratio });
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
  const outcomes = markets.filter((m): m is OutcomeMarket => m.kind === 'outcome' && !m.settled);
  const actions: RollAction[] = [];
  for (const a of accounts) {
    if (!a.autoRoll?.enabled) continue;
    for (const pos of a.outcomes) {
      if (pos.yes <= 0) continue;
      const m = outcomes.find((x) => x.id === pos.marketId);
      const family = m ? rollFamily(m.series) : null;
      if (!m || family === null) continue;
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
