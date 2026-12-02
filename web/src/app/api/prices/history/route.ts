// The chart's history: a little over 24 hours of 5-minute candles for one asset, from the first source that answers.
// No key is needed for any of them.
//   1. Coinbase Exchange public candles (USD)
//   2. Binance public klines (USDT): its API, then its public market-data mirror (data-api.binance.vision)
//   3. CoinGecko market chart: a price about every five minutes, so candles are built from consecutive prices
//   4. DefiLlama coins chart: the same, from its own price feed
// Exchange APIs cannot be reached from every network (on the machine this was built on, 1 and Binance's own API time
// out while the mirror, CoinGecko and DefiLlama answer), hence the chain. The first good answer is kept for 60 s; a
// source that failed is skipped for five minutes; every failure is logged with what the upstream said. The answer
// names its source. Live candles come from elsewhere (the price route, or on devnet the on-chain oracle).

import { NextResponse, type NextRequest } from "next/server";

/** [time ms (start of its five minutes), open, high, low, close] */
type Candle = [number, number, number, number, number];
type Asset = "SOL" | "BTC";
type Body = { at: number; source: string; minutes: 5; candles: Candle[] };

const STEP = 300_000;
const WANT = 300; // 25 hours
const cache = new Map<Asset, Body>();
const pending = new Map<Asset, Promise<Body | null>>();
const skipUntil = new Map<string, number>();

async function get(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": "generic-client", accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** candles from a line of prices: each five minutes opens where the one before closed */
function fromLine(points: [number, number][]): Candle[] {
  const by = new Map<number, Candle>();
  let prev: number | null = null;
  for (const [ms, p] of [...points].sort((a, b) => a[0] - b[0])) {
    if (!(p > 0)) continue;
    const t = Math.floor(ms / STEP) * STEP;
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

const klines = (rows: unknown): Candle[] => (rows as (string | number)[][]).map((k) => [+k[0], +k[1], +k[2], +k[3], +k[4]] as Candle);

const SOURCES: { name: string; read(asset: Asset): Promise<Candle[]> }[] = [
  {
    name: "coinbase",
    // rows: [time s, low, high, open, close, volume], newest first
    read: async (a) => ((await get(`https://api.exchange.coinbase.com/products/${a}-USD/candles?granularity=300`)) as number[][]).map((c) => [c[0] * 1000, c[3], c[2], c[1], c[4]] as Candle),
  },
  { name: "binance", read: async (a) => klines(await get(`https://api.binance.com/api/v3/klines?symbol=${a}USDT&interval=5m&limit=${WANT}`)) },
  { name: "binance (public data mirror)", read: async (a) => klines(await get(`https://data-api.binance.vision/api/v3/klines?symbol=${a}USDT&interval=5m&limit=${WANT}`)) },
  {
    name: "coingecko",
    read: async (a) => fromLine(((await get(`https://api.coingecko.com/api/v3/coins/${a === "SOL" ? "solana" : "bitcoin"}/market_chart?vs_currency=usd&days=1`)) as { prices: [number, number][] }).prices),
  },
  {
    name: "defillama",
    read: async (a) => {
      const id = `coingecko:${a === "SOL" ? "solana" : "bitcoin"}`;
      const start = Math.floor(Date.now() / 1000) - 25 * 3600;
      const j = (await get(`https://coins.llama.fi/chart/${id}?start=${start}&span=${WANT}&period=5m`)) as { coins: Record<string, { prices: { timestamp: number; price: number }[] }> };
      return fromLine((j.coins[id]?.prices ?? []).map((p) => [p.timestamp * 1000, p.price] as [number, number]));
    },
  },
];

/** one source: its candles if they are usable, else a failure that is logged and remembered for five minutes */
async function one(s: (typeof SOURCES)[number], asset: Asset): Promise<Body> {
  try {
    const now = Date.now();
    const candles = (await s.read(asset))
      .filter((c) => c.every((v) => Number.isFinite(v)) && c[4] > 0 && c[0] <= now && c[0] > now - 26 * 3600_000)
      .sort((x, y) => x[0] - y[0]);
    // a usable answer covers most of a day and reaches the present
    if (candles.length < 200 || now - candles[candles.length - 1][0] > 20 * 60_000) throw new Error(`only ${candles.length} recent candles`);
    return { at: now, source: s.name, minutes: 5, candles: candles.slice(-WANT) };
  } catch (e) {
    skipUntil.set(`${s.name}:${asset}`, Date.now() + 300_000);
    console.warn(`[prices/history] ${asset} from ${s.name} failed: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}

/** exchange candles first (asked together: the first to answer wins, so one that hangs costs nothing), then the price lines */
const TIERS = [SOURCES.slice(0, 3), SOURCES.slice(3)];

async function load(asset: Asset): Promise<Body | null> {
  for (const tier of TIERS) {
    const ask = tier.filter((s) => Date.now() >= (skipUntil.get(`${s.name}:${asset}`) ?? 0));
    if (!ask.length) continue;
    try {
      return await Promise.any(ask.map((s) => one(s, asset)));
    } catch {
      // every source of this tier failed: on to the next
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const asset: Asset = req.nextUrl.searchParams.get("asset") === "BTC" ? "BTC" : "SOL";
  const hit = cache.get(asset);
  if (hit && Date.now() - hit.at < 60_000) return NextResponse.json(hit, { headers: { "Cache-Control": "no-store" } });
  let p = pending.get(asset);
  if (!p) {
    p = load(asset).finally(() => pending.delete(asset));
    pending.set(asset, p);
  }
  const body = await p;
  if (body) cache.set(asset, body);
  // (an older answer is better than none; with none at all the page says so and draws from the live price)
  const out = body ?? hit;
  if (!out) return NextResponse.json({ at: Date.now(), source: "none", minutes: 5, candles: [] }, { status: 200, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
