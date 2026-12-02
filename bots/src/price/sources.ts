/**
 * Spot price sources for the bots.
 *   sponsored  Pyth-sponsored PriceUpdateV2 accounts on devnet (default; no key; ~32 s SOL, ~65 s BTC)
 *   hermes     Pyth Hermes latest (needs PYTH_API_KEY)
 *   replay     the replay path at the current replay time (replay mode only)
 */
import type { Connection } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { readSponsoredFeed } from '../lib/sponsored.ts';
import { latestUpdate } from '../lib/pyth.ts';
import { PYTH_FEED_IDS } from '@abhaya/shared';
import { priceAt } from '../replay/player.ts';
import type { PathPoint } from '../replay/player.ts';

export interface Quote {
  price: number;
  conf: number;
  /** Unix seconds (replay seconds for the replay source). */
  publishTime: number;
  source: 'sponsored' | 'hermes' | 'replay';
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

export function sponsoredSource(conn: Connection, ttlMs = 2000): PriceSource {
  return cached(async (a) => {
    const u = await readSponsoredFeed(conn, a);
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

export function replaySource(paths: Partial<Record<Asset, PathPoint[]>>, now: () => number | null): PriceSource {
  return {
    async get(a) {
      const t = now();
      const path = paths[a];
      if (t === null) throw new Error('replay finished');
      if (!path) throw new Error(`no replay path for ${a}`);
      const p = priceAt(path, t);
      if (!p) throw new Error(`replay time ${t} is before the ${a} path starts`);
      return { price: p.price, conf: 0, publishTime: p.t, source: 'replay' };
    },
  };
}

/** Throws if the quote is older than maxAgeSec relative to `now` (wall clock). */
export function assertFresh(q: Quote, now: number, maxAgeSec: number): Quote {
  if (q.source !== 'replay' && now - q.publishTime > maxAgeSec) throw new Error(`stale ${q.source} price: ${now - q.publishTime}s old`);
  return q;
}
