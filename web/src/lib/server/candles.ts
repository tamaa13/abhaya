// Where the chart's history can be read, per candle size, and how each source's answer becomes candles. No key is
// needed for any of them. The route (app/api/prices/history) asks them in tiers and caches; this file only knows the
// sources, so it can be tested with canned answers (candles.test.ts).
//   exchanges  candles as traded
//     Coinbase Exchange (USD): 1m, 5m, 15m, 1h and 1D as they come; it has no 4h, so that is grouped from its hours
//     Binance (USDT): its API, and its public market-data mirror (data-api.binance.vision); every size
//   feeds      prices, not candles: each candle is drawn from the prices that fall in it (one, mostly)
//     CoinGecko market chart: a price about every five minutes for the last day, hourly for a month, daily for a
//                             year. Newest page only; no 1m.
//     DefiLlama coins chart:  one price per candle from its own feed. No 1m.

import { aggregate, bucket, minutesOf, type Candle, type Tf } from "@/lib/prices/timeframes";

export type HistoryAsset = "SOL" | "BTC";
export type Kind = "candles" | "prices";
export type Get = (url: string) => Promise<unknown>;
export type Source = {
  name: string;
  kind: Kind;
  /** the page of candles ending now (`before` null) or just before a time; null when the source has no such thing */
  read(asset: HistoryAsset, tf: Tf, before: number | null): Promise<Candle[] | null>;
};

/** candles asked for per page */
export const WANT = 300;

/** candles from a line of prices: each candle holds the prices that fall in it, and opens where the one before closed */
export function fromLine(points: [number, number][], minutes: number): Candle[] {
  const by = new Map<number, Candle>();
  let prev: number | null = null;
  for (const [ms, p] of [...points].sort((a, b) => a[0] - b[0])) {
    if (!(p > 0)) continue;
    const t = bucket(ms, minutes);
    const c = by.get(t);
    if (c) {
      c[2] = Math.max(c[2], p);
      c[3] = Math.min(c[3], p);
      c[4] = p;
    } else {
      const open = prev ?? p;
      by.set(t, [t, open, Math.max(open, p), Math.min(open, p), p]);
    }
    prev = p;
  }
  return [...by.values()];
}

const iso = (ms: number) => new Date(ms).toISOString();
const klines = (rows: unknown): Candle[] => (rows as (string | number)[][]).map((k) => [+k[0], +k[1], +k[2], +k[3], +k[4]] as Candle);
const gecko = (a: HistoryAsset) => (a === "SOL" ? "solana" : "bitcoin");

/** seconds per candle Coinbase is asked for (4h: its hourly candles, grouped) */
const COINBASE: Record<Tf, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 3600, "1D": 86400 };
const BINANCE: Record<Tf, string> = { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" };
/** days of CoinGecko's chart to ask for, per candle size (it chooses how often it has a price by the span asked) */
const COINGECKO: Partial<Record<Tf, number>> = { "5m": 1, "15m": 1, "1h": 30, "4h": 30, "1D": 365 };
const LLAMA: Partial<Record<Tf, string>> = { "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" };

export function candleSources(get: Get, now: () => number = Date.now): { exchanges: Source[]; feeds: Source[] } {
  const coinbase: Source["read"] = async (asset, tf, before) => {
    const gran = COINBASE[tf];
    // rows: [time s, low, high, open, close, volume], newest first; at most 300 a request, so an older page is asked
    // for by its exact span
    const page = async (end: number | null): Promise<Candle[]> => {
      const range = end === null ? "" : `&start=${iso(end - WANT * gran * 1000)}&end=${iso(end - 1000)}`;
      const rows = (await get(`https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=${gran}${range}`)) as number[][];
      return rows.map((c) => [c[0] * 1000, c[3], c[2], c[1], c[4]] as Candle).sort((x, y) => x[0] - y[0]);
    };
    if (tf !== "4h") return page(before);
    // two pages of hours make 150 four-hour candles; if the second cannot be read, the first alone still makes 75
    const newer = await page(before);
    const older = newer.length ? await page(newer[0][0]).catch(() => [] as Candle[]) : [];
    const hours = [...older, ...newer];
    const out = aggregate(hours, 240);
    // (a 4-hour candle is whole only when its first hour is there: the oldest one may be cut short)
    if (out.length && hours[0][0] !== out[0][0]) out.shift();
    return out;
  };
  const binance =
    (host: string): Source["read"] =>
    async (asset, tf, before) =>
      klines(await get(`${host}/api/v3/klines?symbol=${asset}USDT&interval=${BINANCE[tf]}&limit=${WANT}${before === null ? "" : `&endTime=${before - 1}`}`));
  const coingecko: Source["read"] = async (asset, tf, before) => {
    const days = COINGECKO[tf];
    if (!days || before !== null) return null;
    const j = (await get(`https://api.coingecko.com/api/v3/coins/${gecko(asset)}/market_chart?vs_currency=usd&days=${days}`)) as { prices: [number, number][] };
    return fromLine(j.prices, minutesOf(tf));
  };
  const defillama: Source["read"] = async (asset, tf, before) => {
    const period = LLAMA[tf];
    if (!period) return null;
    const id = `coingecko:${gecko(asset)}`;
    const end = Math.floor(((before ?? now()) - 1) / 1000);
    const j = (await get(`https://coins.llama.fi/chart/${id}?end=${end}&span=${WANT}&period=${period}`)) as { coins: Record<string, { prices: { timestamp: number; price: number }[] }> };
    return fromLine((j.coins[id]?.prices ?? []).map((p) => [p.timestamp * 1000, p.price] as [number, number]), minutesOf(tf));
  };
  return {
    exchanges: [
      { name: "Coinbase", kind: "candles", read: coinbase },
      { name: "Binance", kind: "candles", read: binance("https://api.binance.com") },
      { name: "Binance (public data mirror)", kind: "candles", read: binance("https://data-api.binance.vision") },
    ],
    feeds: [
      { name: "CoinGecko", kind: "prices", read: coingecko },
      { name: "DefiLlama", kind: "prices", read: defillama },
    ],
  };
}

/**
 * A source's answer made fit to send: well-formed candles only, oldest first, none from the future, none at or past
 * `before`, at most a page. The newest page must have a good run of candles and reach the present, or it is refused
 * (the next source is asked). An older page may be empty: the asset's history starts there.
 */
export function usable(raw: readonly Candle[], tf: Tf, before: number | null, now: number): Candle[] {
  const step = minutesOf(tf) * 60_000;
  const candles = raw
    .filter((c) => c.length >= 5 && c.every((v) => Number.isFinite(v)) && c[4] > 0 && c[0] <= now && (before === null || c[0] < before))
    .sort((x, y) => x[0] - y[0])
    .slice(-WANT);
  if (before === null && (candles.length < 60 || now - candles[candles.length - 1][0] > 2 * step + 20 * 60_000)) throw new Error(`only ${candles.length} recent candles`);
  return candles;
}

/** how long a source that failed is set aside before it is asked again */
export const SET_ASIDE_MS = 45_000;

/**
 * Which sources to ask, in which order, given which of them are set aside after a failure. The tiers in order, each
 * without its set-aside sources; then, so that a size never goes dark because the one source that has it failed
 * once, the set-aside ones after all, tier by tier. Each inner list is asked together (the first good answer wins);
 * the next list only if every source of the one before failed.
 */
export function askOrder<S>(tiers: readonly (readonly S[])[], setAside: (s: S) => boolean): S[][] {
  const awake = tiers.map((t) => t.filter((s) => !setAside(s))).filter((t) => t.length > 0);
  const asleep = tiers.map((t) => t.filter((s) => setAside(s))).filter((t) => t.length > 0);
  return [...awake, ...asleep];
}

/**
 * The first good answer from groups of sources. A group is asked together. The next group is asked as soon as the
 * one before it has failed altogether, and also once it has gone `hedgeMs` without an answer: a source that hangs
 * must not hold the others back (an upstream that takes its full timeout would otherwise cost that long before
 * anyone else is even asked). Whoever answers first wins; null when every source of every group failed.
 */
export function firstAnswer<S, T>(groups: readonly (readonly S[])[], ask: (s: S) => Promise<T>, hedgeMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    let next = 0;
    let failed = 0;
    let done = false;
    const finish = (v: T | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const launch = () => {
      if (done || next >= groups.length) return;
      const group = groups[next];
      next += 1;
      const hedge = setTimeout(launch, hedgeMs);
      Promise.any(group.map(ask)).then(
        (v) => {
          clearTimeout(hedge);
          finish(v);
        },
        () => {
          clearTimeout(hedge);
          failed += 1;
          if (failed === groups.length) finish(null);
          else launch();
        },
      );
    };
    if (!groups.length) finish(null);
    else launch();
  });
}

/** what the route says of an answer, so the page can tell it is the one it asked for */
export type Asked = { asset: HistoryAsset; tf: Tf; before: number | null };
export const sameAsk = (a: Partial<Asked> | null | undefined, b: Asked): boolean => !!a && a.asset === b.asset && a.tf === b.tf && (a.before ?? null) === b.before;
