/**
 * One market-maker pass. Requotes a market only when its quote set changed and its
 * minimum requote interval has passed (saves devnet fees and RPC quota); pulls outcome
 * quotes before expiry; pulls everything for an asset whose price is stale.
 */
import type { Asset } from '@abhaya/shared';
import { superseded } from '@abhaya/shared';
import { openRollLegs, pinnedRollTargets, rollWindow } from '../keeper/risk.ts';
import type { AccountSnapshot, Engine, Market, OutcomeMarket, QuoteOrder } from '../chain/engine.ts';
import type { PriceSource, Quote } from '../price/sources.ts';
import type { Logger } from '../lib/log.ts';
import { errMsg } from '../lib/log.ts';
import { DEFAULT_OUTCOME_QUOTES, DEFAULT_PERP_QUOTES, outcomeQuotes, perpQuotes, rollCloseQuotes, sameQuotes, withRollClose } from './quotes.ts';
import type { OutcomeQuoteConfig, PerpQuoteConfig } from './quotes.ts';

export interface MmDeps {
  engine: Engine;
  prices: PriceSource;
  log: Logger;
  assets: readonly Asset[];
  /** "Now" for outcome τ (unix seconds). */
  clock: () => number | null;
  perpCfg?: Partial<Record<Asset, PerpQuoteConfig>>;
  outcomeCfg?: OutcomeQuoteConfig;
  /**
   * Max price age (wall seconds) before an asset's quotes are pulled. Defaults match the
   * program's max_oracle_age_sec (INTERFACE §4: SOL 90, BTC 120): past that the program
   * rejects margin checks anyway.
   */
  maxPriceAge?: Partial<Record<Asset, number>>;
  minRequoteSec?: { perp: number; outcome: number };
  /** Re-place perp quotes at least this often even when unchanged (failover heartbeat; primary only). */
  heartbeatSec?: number;
  /** Program v0.5: quotes expire this long after placement and are re-placed shortly before. */
  quoteTtlSec?: { perp: number; outcome: number; near?: number };
  /** Non-urgent requotes per tick (urgent: perps and outcomes in their last 15 min). */
  maxRequotesPerTick?: number;
  /** Markets requoted in parallel (default 4). */
  concurrency?: number;
}

export interface MmState {
  /** expiresAt (v0.5): when these quotes stop filling on-chain. */
  placed: Map<string, { orders: QuoteOrder[]; at: number; expiresAt?: number }>;
}

export function newMmState(): MmState {
  return { placed: new Map() };
}

export interface MmReport {
  requoted: number;
  pulled: number;
  skipped: number;
  /** Non-urgent requotes left for a later tick (per-tick budget). */
  deferred?: number;
  /** Active books whose quotes have expired on-chain without a refresh (should stay 0). */
  expiredBooks?: number;
  errors: string[];
}

export async function mmTick(d: MmDeps, s: MmState, wallNow: number, markets: readonly Market[]): Promise<MmReport> {
  const r: MmReport = { requoted: 0, pulled: 0, skipped: 0, errors: [] };
  const minReq = d.minRequoteSec ?? { perp: 3, outcome: 10 };
  const maxAge = { SOL: 90, BTC: 120, ...(d.maxPriceAge ?? {}) } as Record<Asset, number>;
  const now = d.clock();
  if (now === null) return r;

  const quotes = new Map<Asset, Quote | null>();
  for (const a of d.assets) {
    try {
      const q = await d.prices.get(a);
      quotes.set(a, wallNow - q.publishTime > maxAge[a] ? null : q);
      if (quotes.get(a) === null) d.log.warn('stale price: pulling quotes', { asset: a, age: wallNow - q.publishTime });
    } catch (e) {
      quotes.set(a, null);
      r.errors.push(`price ${a}: ${errMsg(e)}`);
    }
  }
  const sigma = new Map<Asset, number>();
  for (const a of d.assets) {
    try {
      sigma.set(a, await d.engine.getSigma(a));
    } catch (e) {
      r.errors.push(`sigma ${a}: ${errMsg(e)}`);
    }
  }

  // Accounts (cached scan), read at most once per tick and only when needed: roll targets stay
  // quoted, and expiring markets with opted-in legs get roll-close quotes (PM decision A).
  let acctsP: Promise<AccountSnapshot[] | null> | undefined;
  const accounts = () => (acctsP ??= d.engine.listAccounts({ all: true }).catch(() => null));
  let pinnedP: Promise<Set<string> | null> | undefined;
  const pinned = () => (pinnedP ??= accounts().then((a) => (a ? pinnedRollTargets(a, markets) : null)));
  let rollLegsP: Promise<ReturnType<typeof openRollLegs>> | undefined;
  const rollLegs = () => (rollLegsP ??= accounts().then((a) => (a ? openRollLegs(a, markets) : [])));
  // Two phases (fix, 2 Dec 18:20Z): first decide what every book needs, then send in priority
  // order under a per-tick budget, so no book can starve:
  //   0 urgent       perps and outcome books in their last 15 min: always sent
  //   1 refresh      quotes expiring soon (v0.5) or never placed: oldest first
  //   2 change       the price moved: oldest first
  // Before this, books were sent in expiry order, so the near-money hourly books (which change on
  // almost every oracle update) used the whole budget and the daily/weekly protection books'
  // quotes expired unrefreshed (no protection on offer from ~18:11Z until the 18:20Z mitigation).
  interface Action {
    id: string;
    want: QuoteOrder[];
    cls: 0 | 1 | 2;
    age: number;
    ttlSec?: number;
    expiresCap?: number;
  }
  const actions: Action[] = [];
  const apply = async (id: string, want: QuoteOrder[], minGap: number, heartbeatSec?: number, ttlSec?: number, o: { urgent?: boolean; expiresCap?: number } = {}) => {
    const prev = s.placed.get(id);
    // Heartbeat (MM failover): perps are re-placed at least every heartbeatSec even when unchanged,
    // so a standby MM can see the primary is alive from its changing order ids.
    // Expiry (program v0.5): quotes carry expires_at = now + ttl and are re-placed before it.
    const age = prev ? wallNow - prev.at : Number.POSITIVE_INFINITY;
    const refreshAt = ttlSec !== undefined ? ttlSec - Math.min(60, ttlSec / 3) : undefined;
    const refreshDue = prev !== undefined && want.length > 0 && refreshAt !== undefined && age >= refreshAt;
    const beat = prev !== undefined && want.length > 0 && ((heartbeatSec !== undefined && age >= heartbeatSec) || refreshDue);
    if (prev && sameQuotes(prev.orders, want) && !beat) {
      r.skipped++;
      return;
    }
    if (want.length === 0 && (!prev || prev.orders.length === 0)) return;
    if (want.length > 0 && prev && age < minGap && !beat) {
      r.skipped++;
      return;
    }
    const cls = o.urgent ? 0 : refreshDue || !prev ? 1 : 2;
    actions.push({ id, want, cls, age, ...(ttlSec !== undefined ? { ttlSec } : {}), ...(o.expiresCap !== undefined ? { expiresCap: o.expiresCap } : {}) });
  };
  const budget = d.maxRequotesPerTick ?? Number.POSITIVE_INFINITY;
  const exec = async (a: Action) => {
    try {
      if (a.want.length === 0) {
        await d.engine.cancelAll(a.id);
        s.placed.set(a.id, { orders: [], at: wallNow });
        r.pulled++;
        return;
      }
      // From the moment of sending, not the tick start: a tick can take ~55 s at the paced send
      // rate, and a life counted from its start let near-expiry quotes lapse just before the next
      // tick re-placed them (seen 18:53Z, 7 min before an hourly expiry).
      const sendNow = d.clock() ?? wallNow;
      const expiresAt = a.ttlSec !== undefined ? Math.floor(Math.min(sendNow + a.ttlSec, a.expiresCap ?? Number.POSITIVE_INFINITY)) : undefined;
      await d.engine.replaceQuotes(a.id, a.want, expiresAt !== undefined ? { expiresAt } : undefined);
      s.placed.set(a.id, { orders: a.want, at: wallNow, ...(expiresAt !== undefined ? { expiresAt } : {}) });
      r.requoted++;
    } catch (e) {
      r.errors.push(`${a.id}: ${errMsg(e)}`);
    }
  };

  try {
    await d.engine.prefetch?.(markets.map((m) => m.id));
  } catch (e) {
    r.errors.push(`prefetch: ${errMsg(e)}`);
  }
  const one = async (m: Market): Promise<void> => {
    if (!d.assets.includes(m.asset)) return;
    const q = quotes.get(m.asset) ?? null;
    try {
      if (m.kind === 'perp') {
        const own = await d.engine.ownAccount(m.id);
        const inv = own.perp?.marketId === m.id ? own.perp.size : 0;
        const cfg = d.perpCfg?.[m.asset] ?? DEFAULT_PERP_QUOTES[m.asset];
        await apply(m.id, q ? perpQuotes(q.price, q.conf, inv, cfg) : [], minReq.perp, d.heartbeatSec, d.quoteTtlSec?.perp, { urgent: true });
        return;
      }
      const om = m as OutcomeMarket;
      if (om.settled) return;
      // Re-centred ladder: stop quoting rungs with no open position that left the active set, so the keeper can close them.
      // Roll targets of open auto-roll legs stay quoted (the roll buys there); if the accounts
      // can't be read this tick, nothing is pulled.
      if (q && superseded(om, q.price) && (await pinned())?.has(om.id) === false) {
        if (!s.placed.has(om.id)) {
          // Unknown after an MM restart: look at the book, so quotes from a previous run still get pulled.
          const b = await d.engine.getBook(om.id);
          if (b.bids.length + b.asks.length > 0) {
            await d.engine.cancelAll(om.id);
            r.pulled++;
          }
          s.placed.set(om.id, { orders: [], at: wallNow });
          return;
        }
        await apply(om.id, [], 0);
        return;
      }
      const sg = om.sigma ?? sigma.get(om.asset);
      if (!q || sg === undefined) {
        await apply(om.id, [], 0);
        return;
      }
      const own = await d.engine.ownAccount(om.id);
      const pos = own.outcomes.find((p) => p.marketId === om.id);
      const cfg = d.outcomeCfg ?? DEFAULT_OUTCOME_QUOTES;
      const { orders } = outcomeQuotes(
        { spot: q.price, conf: q.conf, strike: om.strike, side: om.side, sigma: sg, tauSeconds: om.expiry - now, inventory: pos ? pos.yes - pos.no : 0 },
        cfg,
      );
      // Roll-close quotes on an expiring market with opted-in legs, from 2 min before the
      // program's roll window until the quotes stop before expiry.
      let want = orders;
      const [wStart] = rollWindow(om);
      if (now >= wStart - 120 && om.expiry - now > cfg.stopBeforeExpiry) {
        const legs = (await rollLegs()).filter((l) => l.market.id === om.id);
        const yes = legs.filter((l) => l.yesHeld).reduce((x, l) => x + l.contracts, 0);
        const no = legs.filter((l) => !l.yesHeld).reduce((x, l) => x + l.contracts, 0);
        const roll = rollCloseQuotes({ spot: q.price, strike: om.strike, sigma: sg, tauSeconds: om.expiry - now, side: om.side }, yes, no);
        want = withRollClose(orders, roll);
      }
      // Near expiry: short-lived quotes (150 s, ~2.5 MM ticks) that never outlive T − stopBeforeExpiry, so the last
      // minutes are covered on-chain even if the next requote is late (program v0.5 expiry).
      const tau = om.expiry - now;
      const ttl = d.quoteTtlSec ? (tau < cfg.maxHalfSpread.nearSec ? Math.min(d.quoteTtlSec.near ?? 150, d.quoteTtlSec.outcome) : d.quoteTtlSec.outcome) : undefined;
      await apply(om.id, want, minReq.outcome, undefined, ttl, { urgent: tau < 900, expiresCap: om.expiry - cfg.stopBeforeExpiry });
    } catch (e) {
      r.errors.push(`${m.id}: ${errMsg(e)}`);
    }
  };
  // Phase 1: decide (reads only), perps first, then outcomes nearest expiry first.
  const order = [...markets].sort((a, b) => (a.kind === 'perp' ? -1 : b.kind === 'perp' ? 1 : a.expiry - b.expiry));
  const conc = Math.max(1, d.concurrency ?? 4);
  for (let i = 0; i < order.length; i += conc) await Promise.all(order.slice(i, i + conc).map(one));
  // Phase 2: send. Urgent first, then refreshes, then changes; within a class the oldest first.
  const expiryOf = new Map(markets.map((m) => [m.id, m.kind === 'outcome' ? m.expiry : 0]));
  actions.sort((x, y) => x.cls - y.cls || y.age - x.age || (expiryOf.get(x.id) ?? 0) - (expiryOf.get(y.id) ?? 0));
  const urgent = actions.filter((a) => a.cls === 0);
  const rest = actions.filter((a) => a.cls !== 0);
  const go = [...urgent, ...rest.slice(0, budget)];
  if (rest.length > budget) r.deferred = rest.length - budget;
  for (let i = 0; i < go.length; i += conc) await Promise.all(go.slice(i, i + conc).map(exec));
  // Health signal for the watchdog: active books whose quotes lapsed on-chain (the 18:11Z incident).
  // Books inside their last 2 min are expected to be empty and don't count.
  const stopSec = (d.outcomeCfg ?? DEFAULT_OUTCOME_QUOTES).stopBeforeExpiry;
  let expiredBooks = 0;
  for (const m of markets) {
    const p = s.placed.get(m.id);
    if (!p?.orders.length || p.expiresAt === undefined || p.expiresAt > wallNow) continue;
    if (m.kind === 'outcome' && (m.settled || m.expiry - wallNow <= stopSec)) continue;
    expiredBooks++;
  }
  r.expiredBooks = expiredBooks;
  return r;
}
