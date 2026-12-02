/**
 * Pyth access for the bots.
 *
 * Since the Pyth Core upgrade (26 Aug 2026, https://docs.pyth.network/pro/pyth-core-upgrade)
 * Hermes, Benchmarks and the Pyth Pro REST API return 401 without
 * `Authorization: Bearer <PYTH_API_KEY>`. Only feed metadata (/v2/price_feeds) is open.
 *
 * Without a key the bots can still read spot from the Pyth-sponsored push-feed accounts
 * on Solana devnet (owned by the Pyth Solana Receiver); see readSponsoredFeed().
 */
import { HermesClient } from '@pythnetwork/hermes-client';
import type { Asset } from '@abhaya/shared';
import { PYTH_FEED_IDS } from '@abhaya/shared';

export const HERMES_URL = process.env.HERMES_URL ?? 'https://hermes.pyth.network';
export const PYTH_PRO_URL = process.env.PYTH_PRO_URL ?? 'https://pyth.dourolabs.app';

export function pythApiKey(): string | undefined {
  const k = process.env.PYTH_API_KEY?.trim();
  return k ? k : undefined;
}

export class PythAuthError extends Error {
  constructor(what: string) {
    super(
      `${what}: Pyth returned 401. Set PYTH_API_KEY in bots/.env (get one at https://app.pyth.com, see bots/README.md).`,
    );
    this.name = 'PythAuthError';
  }
}

export function hermes(): HermesClient {
  const accessToken = pythApiKey();
  return new HermesClient(HERMES_URL, accessToken ? { accessToken, timeout: 15_000 } : { timeout: 15_000 });
}

export interface PythPrice {
  feedId: string;
  /** Human price (price × 10^expo). */
  price: number;
  conf: number;
  publishTime: number;
  /** Raw integers, as posted on-chain. */
  raw: { price: string; conf: string; expo: number };
}

export interface PriceUpdate {
  /** Base64 accumulator update(s), ready for the Pyth Solana Receiver (post_price_update). */
  binary: string[];
  prices: PythPrice[];
}

function toPrice(p: { id: string; price: { price: string; conf: string; expo: number; publish_time: number } }): PythPrice {
  const scale = 10 ** p.price.expo;
  return {
    feedId: p.id.startsWith('0x') ? p.id : `0x${p.id}`,
    price: Number(p.price.price) * scale,
    conf: Number(p.price.conf) * scale,
    publishTime: p.price.publish_time,
    raw: { price: p.price.price, conf: p.price.conf, expo: p.price.expo },
  };
}

async function wrap<T>(what: string, f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/401|unauthori[sz]ed/i.test(msg)) throw new PythAuthError(what);
    throw e;
  }
}

export function feedIds(assets: readonly Asset[]): `0x${string}`[] {
  return assets.map((a) => PYTH_FEED_IDS[a]);
}

/** Latest signed update + parsed prices. Needs PYTH_API_KEY. */
export async function latestUpdate(assets: readonly Asset[]): Promise<PriceUpdate> {
  const res = await wrap('Hermes latest', () =>
    hermes().getLatestPriceUpdates(feedIds(assets), { encoding: 'base64', parsed: true }),
  );
  return { binary: res.binary.data, prices: (res.parsed ?? []).map(toPrice) };
}

/**
 * Signed update for the first price published at or after `publishTime` (Hermes semantics).
 * This is what settlement posts for an outcome expiring at T. Needs PYTH_API_KEY.
 */
export async function updateAt(publishTime: number, assets: readonly Asset[]): Promise<PriceUpdate> {
  const res = await wrap(`Hermes update at ${publishTime}`, () =>
    hermes().getPriceUpdatesAtTimestamp(publishTime, feedIds(assets), { encoding: 'base64', parsed: true }),
  );
  return { binary: res.binary.data, prices: (res.parsed ?? []).map(toPrice) };
}

/** Open endpoint: feed metadata. Used to verify the feed IDs in @abhaya/shared. */
export async function lookupFeeds(query: string): Promise<Array<{ id: string; symbol: string }>> {
  const url = `${HERMES_URL}/v2/price_feeds?query=${encodeURIComponent(query)}&asset_type=crypto`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const body = (await r.json()) as Array<{ id: string; attributes: { symbol?: string } }>;
  return body.map((x) => ({ id: `0x${x.id}`, symbol: x.attributes.symbol ?? '' }));
}

export interface Candle {
  /** Bar open time, unix seconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

/**
 * OHLC history from the Pyth Pro History API (TradingView UDF format).
 * GET {PYTH_PRO_URL}/v1/{channel}/history?symbol=Crypto.SOL/USD&resolution=1&from=&to=
 * Docs: https://docs.pyth.network/price-feeds/pro/api/history . Needs PYTH_API_KEY.
 */
export async function proHistory(opts: {
  symbol: string;
  resolution: string;
  from: number;
  to: number;
  channel?: string;
}): Promise<{ url: string; candles: Candle[] }> {
  const channel = opts.channel ?? 'fixed_rate@200ms';
  const qs = new URLSearchParams({
    symbol: opts.symbol,
    resolution: opts.resolution,
    from: String(opts.from),
    to: String(opts.to),
  });
  const url = `${PYTH_PRO_URL}/v1/${channel}/history?${qs}`;
  const key = pythApiKey();
  const r = await fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (r.status === 401) throw new PythAuthError('Pyth Pro history');
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${await r.text()}`);
  const b = (await r.json()) as { s: string; t?: number[]; o?: number[]; h?: number[]; l?: number[]; c?: number[]; errmsg?: string };
  if (b.s === 'no_data') return { url, candles: [] };
  if (b.s !== 'ok' || !b.t || !b.o || !b.h || !b.l || !b.c) throw new Error(`${url}: ${b.s} ${b.errmsg ?? ''}`);
  const { t, o, h, l, c } = b;
  return { url, candles: t.map((ti, i) => ({ t: ti, o: o[i]!, h: h[i]!, l: l[i]!, c: c[i]! })) };
}
