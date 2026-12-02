/**
 * Settlement prices for outcome markets.
 *
 * Default (no Pyth key, PM decisions 2 Dec 2026): the Pyth-sponsored PriceUpdateV2 account
 * on devnet. The account is overwritten on every update (~32 s SOL, ~65 s BTC), so the
 * keeper polls after T and settles on the FIRST update with publish_time ≥ T that it sees.
 *   publish_time ≤ T + window  → normal settlement
 *   publish_time >  T + window → settle anyway with the program's `late` flag + event
 *                                (still a Pyth-verified price; keeper was down or RPC gap)
 * There are no admin-entered prices. If the feed itself is stale for > 30 min the keeper
 * raises an alert; only then may the admin pause the market (program side).
 */
import type { Connection } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { readPriceUpdate } from '../lib/sponsored.ts';
import { sponsoredResolver } from '../price/sources.ts';
import type { OracleResolver } from '../price/sources.ts';
import type { SettlementPrice } from '../chain/engine.ts';

export const DEFAULT_SETTLEMENT_WINDOW = 120;
export const FEED_STALE_ALERT_SECONDS = 30 * 60;

export type SettlementStatus = { status: 'ready'; price: SettlementPrice } | { status: 'wait'; publishTime: number };

/** Pure decision on one observed publish_time. */
export function classify(publishTime: number, expiry: number, window: number): 'wait' | 'ready' | 'late' {
  if (publishTime < expiry) return 'wait';
  return publishTime <= expiry + window ? 'ready' : 'late';
}

/** Feed has not published for longer than the alert threshold (wall clock). */
export function feedStale(publishTime: number, now: number, threshold = FEED_STALE_ALERT_SECONDS): boolean {
  return now - publishTime > threshold;
}

export interface SettlementProvider {
  resolve(asset: Asset, expiry: number): Promise<SettlementStatus>;
}

export function sponsoredSettlement(conn: Connection, window = DEFAULT_SETTLEMENT_WINDOW, resolveOracle: OracleResolver = sponsoredResolver): SettlementProvider {
  return {
    async resolve(asset, expiry) {
      const addr = await resolveOracle(asset);
      const u = await readPriceUpdate(conn, asset, addr);
      const c = classify(u.publishTime, expiry, window);
      if (c === 'wait') return { status: 'wait', publishTime: u.publishTime };
      return {
        status: 'ready',
        price: {
          asset,
          expiry,
          priceAccount: addr.toBase58(),
          price: u.price,
          publishTime: u.publishTime,
          late: c === 'late',
        },
      };
    },
  };
}
