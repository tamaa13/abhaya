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
import { buyBackQuote, DEFAULT_OUTCOME_QUOTES, DEFAULT_PERP_QUOTES, outcomeQuotes, perpQuotes, rollCloseQuotes, sameQuotes, withBuyBack, withRollClose } from './quotes.ts';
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
  /** Refreshes of expiring/unplaced quotes allowed per tick when many are due (default 30). */
  catchUpPerTick?: number;
  /** Stale price: hold resting quotes this long before pulling them (default STALE_HOLD_SEC). */
  staleHoldSec?: number;
  /** Markets requoted in parallel (default 4). */
  concurrency?: number;
}

export interface MmState {
  /** expiresAt (v0.5): when these quotes stop filling on-chain. */
  placed: Map<string, { orders: QuoteOrder[]; at: number; expiresAt?: number }>;
  /** Last price read successfully per asset (a failed read falls back to it while within max age). */
  lastQuote?: Map<Asset, Quote>;
  /** Since when each asset's price has been older than the program's max age. */
  staleSince?: Map<Asset, number>;
  /** How long the last tick took (s): quotes are refreshed early enough to survive the next one. */
  lastTickSec?: number;
  /** Last inventory read per market (perp size, or YES − NO): used when a read fails. */
  inventory?: Map<string, number>;
}

export function newMmState(): MmState {
  return { placed: new Map(), lastQuote: new Map(), staleSince: new Map(), inventory: new Map() };
}

/**
 * Stale price policy (PM, 3 Dec 2026, after 13 short BTC staleness episodes overnight):
 *   fresh   price age ≤ the program's max_oracle_age_sec (SOL 90 s, BTC 120 s, read from Config):
 *           quote normally
 *   hold    older than that for ≤ STALE_HOLD_SEC: place nothing new (the program would refuse it
 *           anyway) but leave resting quotes alone; they expire on their own (v0.5). Books in their
 *           last 15 min are still pulled at once (near expiry a stale price is too far off)
 *   pull    older than that for > STALE_HOLD_SEC: pull the asset's quotes
 * A failed price READ (e.g. an RPC 429) is not staleness: the last good price is used while it is
 * within the max age. Before this, one failed read pulled every BTC book (21:39Z on 2 Dec).
 */
export const STALE_HOLD_SEC = 300;
/** Quotes that would live less than this after sending are pulled instead (the tx lands later). */
export const MIN_QUOTE_LIFE_SEC = 10;
export type PriceMode = 'fresh' | 'hold' | 'pull';

export interface MmReport {
  requoted: number;
  pulled: number;
  skipped: number;
  /** Non-urgent requotes left for a later tick (per-tick budget). */
  deferred?: number;
  /** Active books whose quotes have expired on-chain without a refresh (should stay 0). */
  expiredBooks?: number;
  /** Refreshes sent after the previous quotes had already expired (the book was empty meanwhile). */
  lapsed?: number;
  /** Seconds those books had no quotes, summed. */
  lapsedSec?: number;
  errors: string[];
}

export async function mmTick(d: MmDeps, s: MmState, wallNow: number, markets: readonly Market[]): Promise<MmReport> {
  const r: MmReport = { requoted: 0, pulled: 0, skipped: 0, errors: [] };
  const minReq = d.minRequoteSec ?? { perp: 3, outcome: 10 };
  const maxAge = { SOL: 90, BTC: 120, ...(d.maxPriceAge ?? {}) } as Record<Asset, number>;
  const now = d.clock();
  if (now === null) return r;

  const quotes = new Map<Asset, Quote | null>();
  const mode = new Map<Asset, PriceMode>();
  s.lastQuote ??= new Map();
  s.staleSince ??= new Map();
  for (const a of d.assets) {
    let q: Quote | undefined;
    try {
      q = await d.prices.get(a);
      s.lastQuote.set(a, q);
    } catch (e) {
      q = s.lastQuote.get(a); // a failed read is not staleness
      r.errors.push(`price ${a}: ${errMsg(e)}${q ? ' (using the last good price)' : ''}`);
    }
    const age = q ? wallNow - q.publishTime : Number.POSITIVE_INFINITY;
    if (q && age <= maxAge[a]) {
      quotes.set(a, q);
      mode.set(a, 'fresh');
      s.staleSince.delete(a);
      continue;
    }
    quotes.set(a, null);
    const since = s.staleSince.get(a) ?? wallNow;
    s.staleSince.set(a, since);
    const m: PriceMode = wallNow - since > (d.staleHoldSec ?? STALE_HOLD_SEC) ? 'pull' : 'hold';
    mode.set(a, m);
    d.log.warn(m === 'pull' ? 'stale price: pulling quotes' : 'stale price: holding quotes (no new placements)', { asset: a, age: Number.isFinite(age) ? age : null, staleFor: wallNow - since });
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
    perp: boolean;
    /** An empty book that should be quoted (new, or active again after a pull): sent first. */
    fill?: true;
    /** Live quotes about to expire: re-placed to keep the book from going empty. */
    refresh?: true;
    /** Seconds until the resting quotes expire (refreshes only). */
    lifeLeft?: number;
    ttlSec?: number;
    expiresCap?: number;
  }
  const actions: Action[] = [];
  const apply = async (id: string, want: QuoteOrder[], minGap: number, heartbeatSec?: number, ttlSec?: number, o: { urgent?: boolean; expiresCap?: number; perp?: boolean } = {}) => {
    const prev = s.placed.get(id);
    // Heartbeat (MM failover): perps are re-placed at least every heartbeatSec even when unchanged,
    // so a standby MM can see the primary is alive from its changing order ids.
    // Expiry (program v0.5): quotes carry expires_at = now + ttl and are re-placed before it.
    const age = prev ? wallNow - prev.at : Number.POSITIVE_INFINITY;
    // Refresh lead (fix, 3 Dec 04:46Z): at least 60 s (ttl/3 for short lives), more when ticks run
    // long, so a refresh decided now is sent before the quotes lapse and the NEXT tick is not too
    // late either. With a fixed 60 s, ticks of 60-145 s (RPC 429 retries) let six BTC protection
    // books go without a live ask for ~10 min.
    const refreshAt = ttlSec !== undefined ? ttlSec - Math.min(ttlSec / 2, Math.max(Math.min(60, ttlSec / 3), 2 * (s.lastTickSec ?? 0) + 30)) : undefined;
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
    // An empty book that should be quoted is a fill, not a "change" (fix, 3 Dec 05:18Z: rungs active
    // again after a pull, and new rungs, waited behind older deferred changes for 4+ minutes).
    const fill = want.length > 0 && (!prev || prev.orders.length === 0);
    const refresh = refreshDue && !fill;
    const cls = o.urgent ? 0 : refresh || fill ? 1 : 2;
    const lifeLeft = refresh && prev?.expiresAt !== undefined ? prev.expiresAt - wallNow : undefined;
    actions.push({ id, want, cls, age, perp: o.perp === true, ...(fill ? { fill: true } : {}), ...(refresh ? { refresh: true } : {}), ...(lifeLeft !== undefined ? { lifeLeft } : {}), ...(ttlSec !== undefined ? { ttlSec } : {}), ...(o.expiresCap !== undefined ? { expiresCap: o.expiresCap } : {}) });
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
      if (expiresAt !== undefined && expiresAt - sendNow < MIN_QUOTE_LIFE_SEC) {
        // Decided before T − stopBeforeExpiry, sent (nearly) after it in a long tick: the tx lands
        // seconds later and the program refuses an expiry in the past (OrderExpired, 6035, seen
        // 04:49Z on 3 Dec); the book is due to be empty anyway.
        await d.engine.cancelAll(a.id);
        s.placed.set(a.id, { orders: [], at: wallNow });
        r.pulled++;
        return;
      }
      const prev = s.placed.get(a.id);
      if (prev?.orders.length && prev.expiresAt !== undefined && sendNow > prev.expiresAt) {
        r.lapsed = (r.lapsed ?? 0) + 1;
        r.lapsedSec = (r.lapsedSec ?? 0) + (sendNow - prev.expiresAt);
        d.log.warn('quotes lapsed before their refresh', { market: a.id, emptyForSec: sendNow - prev.expiresAt });
      }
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
  // A failed inventory read (an RPC 429) must not skip the book: that skipped its refresh too and
  // let protection books go without quotes (3 Dec 04:46-04:56Z, 6 BTC books). The last inventory
  // read is used instead; it changes only on fills, and the program checks margin on every order.
  s.inventory ??= new Map();
  const inventoryOf = async (id: string, read: () => Promise<number>): Promise<number> => {
    try {
      const v = await read();
      s.inventory!.set(id, v);
      return v;
    } catch (e) {
      const last = s.inventory!.get(id);
      if (last === undefined) throw e;
      r.errors.push(`${id}: inventory read failed, using the last one: ${errMsg(e)}`);
      return last;
    }
  };
  const one = async (m: Market): Promise<void> => {
    if (!d.assets.includes(m.asset)) return;
    const q = quotes.get(m.asset) ?? null;
    try {
      if (m.kind === 'perp') {
        const inv = await inventoryOf(m.id, async () => {
          const own = await d.engine.ownAccount(m.id);
          return own.perp?.marketId === m.id ? own.perp.size : 0;
        });
        const cfg = d.perpCfg?.[m.asset] ?? DEFAULT_PERP_QUOTES[m.asset];
        if (!q && mode.get(m.asset) === 'hold') return; // resting quotes stay; they expire on their own
        await apply(m.id, q ? perpQuotes(q.price, q.conf, inv, cfg) : [], minReq.perp, d.heartbeatSec, d.quoteTtlSec?.perp, { urgent: true, perp: true });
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
      // Stale price: hold resting quotes (they expire on their own), except near expiry.
      if (!q && mode.get(om.asset) === 'hold' && om.expiry - now >= 900) return;
      if (!q || sg === undefined) {
        await apply(om.id, [], 0, undefined, undefined, { urgent: om.expiry - now < 900 });
        return;
      }
      const inventory = await inventoryOf(om.id, async () => {
        const own = await d.engine.ownAccount(om.id);
        const pos = own.outcomes.find((p) => p.marketId === om.id);
        return pos ? pos.yes - pos.no : 0;
      });
      const cfg = d.outcomeCfg ?? DEFAULT_OUTCOME_QUOTES;
      const { orders } = outcomeQuotes(
        { spot: q.price, conf: q.conf, strike: om.strike, side: om.side, sigma: sg, tauSeconds: om.expiry - now, inventory },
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
      // Buy back protection the MM is short at >= 90% of model (PM decision F8), while quoting.
      if (inventory < 0 && orders.length > 0) want = withBuyBack(want, buyBackQuote({ spot: q.price, strike: om.strike, sigma: sg, tauSeconds: om.expiry - now, side: om.side }, -inventory));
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
  // Phase 2: send, in this order (fixes, 3 Dec 04:46Z and 05:18Z: empty books and keep-alive
  // refreshes ahead of price changes; the 10-minute series keeps 6 books in their last 15 min):
  //   perps                                              always
  //   fills: empty books that should be quoted           with the next two, up to max(budget, catch-up)
  //   refreshes of live quotes, soonest to lapse first
  //   near-expiry books (last 15 min)                    always
  //   changes (the price moved), oldest first            the remaining allowance
  const expiryOf = new Map(markets.map((m) => [m.id, m.kind === 'outcome' ? m.expiry : 0]));
  actions.sort((x, y) => x.cls - y.cls || y.age - x.age || (expiryOf.get(x.id) ?? 0) - (expiryOf.get(y.id) ?? 0));
  const perps = actions.filter((a) => a.perp);
  const fills = actions.filter((a) => !a.perp && a.fill && a.cls !== 0);
  const keepAlive = actions.filter((a) => !a.perp && a.refresh && a.cls !== 0).sort((x, y) => (x.lifeLeft ?? 0) - (y.lifeLeft ?? 0));
  const urgentKeepAlive = actions.filter((a) => !a.perp && a.refresh && a.cls === 0).sort((x, y) => (x.lifeLeft ?? 0) - (y.lifeLeft ?? 0));
  const urgent = actions.filter((a) => !a.perp && !a.refresh && a.cls === 0);
  const rest = [...fills, ...keepAlive, ...actions.filter((a) => !a.perp && !a.fill && !a.refresh && a.cls !== 0)];
  // Catch-up: after a long gap (host asleep, MM restart) many books need a refresh at once. Let up
  // to CATCH_UP fills and refreshes through per tick so protection books come back in a tick or two.
  const refreshes = fills.length + keepAlive.length;
  const allowed = Math.max(budget, Math.min(d.catchUpPerTick ?? 30, refreshes));
  const sent = rest.slice(0, allowed);
  const go = [...perps, ...sent.filter((a) => a.fill), ...urgentKeepAlive, ...sent.filter((a) => a.refresh), ...urgent, ...sent.filter((a) => !a.fill && !a.refresh)];
  if (rest.length > allowed) r.deferred = rest.length - allowed;
  for (let i = 0; i < go.length; i += conc) await Promise.all(go.slice(i, i + conc).map(exec));
  // Health signal for the watchdog: active books whose quotes lapsed on-chain (the 18:11Z incident).
  // Books inside their last 2 min are expected to be empty and don't count.
  const stopSec = (d.outcomeCfg ?? DEFAULT_OUTCOME_QUOTES).stopBeforeExpiry;
  // Counted at the END of the tick (it used the tick start, so books that lapsed during a long tick
  // never showed: 0 throughout the 04:46-04:56Z incident).
  const endNow = d.clock() ?? wallNow;
  let expiredBooks = 0;
  for (const m of markets) {
    const p = s.placed.get(m.id);
    if (!p?.orders.length || p.expiresAt === undefined || p.expiresAt > endNow) continue;
    if (m.kind === 'outcome' && (m.settled || m.expiry - endNow <= stopSec)) continue;
    expiredBooks++;
  }
  r.expiredBooks = expiredBooks;
  s.lastTickSec = Math.max(0, endNow - now);
  return r;
}
