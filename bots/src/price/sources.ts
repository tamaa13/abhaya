/**
 * Spot price sources for the bots.
 *   sponsored  Pyth-sponsored PriceUpdateV2 accounts on devnet (default; no key; ~32 s SOL, ~65 s BTC)
 *   hermes     Pyth Hermes latest (needs PYTH_API_KEY)
 */
import type { Connection, PublicKey } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { readPriceUpdate, sponsoredFeedAddress } from '../lib/sponsored.ts';
import { latestUpdate } from '../lib/pyth.ts';
import { PYTH_FEED_IDS } from '@abhaya/shared';

export interface Quote {
  price: number;
  conf: number;
  /** Unix seconds. */
  publishTime: number;
  source: 'sponsored' | 'hermes';
}

export interface PriceSource {
  get(asset: Asset): Promise<Quote>;
}

/** Serve a cached value for `ttlMs` so several loops in one process share RPC calls. */
function cached(inner: (a: Asset) => Promise<Quote>, ttlMs: number): PriceSource {
  const cache = new Map<Asset, { at: number; q: Promise<Quote> }>();
  return {
    get(asset) {
      const c = cache.get(asset);
      if (c && Date.now() - c.at < ttlMs) return c.q;
      const q = inner(asset);
      cache.set(asset, { at: Date.now(), q });
      q.catch(() => cache.delete(asset));
      return q;
    },
  };
}

/** Where the program reads each asset's price (Config.assets[a].oracle); defaults to the sponsored PDA. */
export type OracleResolver = (asset: Asset) => Promise<PublicKey>;
export const sponsoredResolver: OracleResolver = async (a) => sponsoredFeedAddress(a);

export function sponsoredSource(conn: Connection, ttlMs = 2000, resolve: OracleResolver = sponsoredResolver): PriceSource {
  return cached(async (a) => {
    const u = await readPriceUpdate(conn, a, await resolve(a));
    return { price: u.price, conf: u.conf, publishTime: u.publishTime, source: 'sponsored' };
  }, ttlMs);
}

export function hermesSource(ttlMs = 2000): PriceSource {
  return cached(async (a) => {
    const u = await latestUpdate([a]);
    const p = u.prices.find((x) => x.feedId === PYTH_FEED_IDS[a]);
    if (!p) throw new Error(`Hermes returned no price for ${a}`);
    return { price: p.price, conf: p.conf, publishTime: p.publishTime, source: 'hermes' };
  }, ttlMs);
}


/** Throws if the quote is older than maxAgeSec relative to `now` (wall clock). */
export function assertFresh(q: Quote, now: number, maxAgeSec: number): Quote {
  if (now - q.publishTime > maxAgeSec) throw new Error(`stale ${q.source} price: ${now - q.publishTime}s old`);
  return q;
}
