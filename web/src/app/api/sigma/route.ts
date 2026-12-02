// MOCK SOURCE (disclosed in the README): σ per asset, estimated the way the bots' vol service estimates the value it
// posts on-chain (bots/src/vol/estimate.ts): 30 days of hourly closes, realized volatility by @abhaya/shared, clamped
// to [0.2, 3.0]. Used by the mock build only; on devnet σ is read from the program's Config.
// The hourly closes come from the first of these that answers (exchange APIs cannot be reached from every network):
// Coinbase Exchange candles, Binance klines, Binance's public market-data mirror. If none does, the route says so
// with a plain answer (not an error) and the page keeps its stated fallback values.

import { NextResponse } from "next/server";
import { realizedVol, type Asset } from "@abhaya/shared";

const PRODUCT: Record<Asset, string> = { SOL: "SOL-USD", BTC: "BTC-USD" };
const HOUR = 3600;
const DAYS = 30;

type Estimate = { sigma: number; bars: number; to: number };
type Body = { at: number; source: string; SOL: Estimate; BTC: Estimate };

let cache: Body | null = null;
let pending: Promise<Body> | null = null;

async function get(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": "generic-client" }, cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** [time s, close] rows of one-hour candles */
const HOURLY: { name: string; read(asset: Asset, from: number, to: number): Promise<[number, number][]> }[] = [
  {
    name: "coinbase",
    read: async (asset, from, to) => {
      const out: [number, number][] = [];
      const span = 300 * HOUR;
      for (let a = from; a < to; a += span) {
        const b = Math.min(a + span, to) - HOUR;
        // [time s, low, high, open, close, volume], newest first
        const rows = (await get(`https://api.exchange.coinbase.com/products/${PRODUCT[asset]}/candles?granularity=${HOUR}&start=${new Date(a * 1000).toISOString()}&end=${new Date(b * 1000).toISOString()}`)) as number[][];
        for (const row of rows) out.push([row[0], row[4]]);
      }
      return out;
    },
  },
  ...(["https://api.binance.com", "https://data-api.binance.vision"] as const).map((host, k) => ({
    name: k === 0 ? "binance" : "binance (public data mirror)",
    // [open time ms, open, high, low, close, ...]
    read: async (asset: Asset) => ((await get(`${host}/api/v3/klines?symbol=${asset}USDT&interval=1h&limit=${DAYS * 24}`)) as (string | number)[][]).map((k2) => [Math.floor(+k2[0] / 1000), +k2[4]] as [number, number]),
  })),
];

async function closes(asset: Asset, from: number, to: number): Promise<{ source: string; closes: number[] }> {
  return Promise.any(
    HOURLY.map(async (s) => {
      try {
        const byTime = new Map<number, number>();
        for (const [t, c] of await s.read(asset, from, to)) if (t >= from && t < to && c > 0) byTime.set(t, c);
        // (as the vol service: at least 90% of the bars, or the estimate is not used)
        if (byTime.size < 0.9 * DAYS * 24) throw new Error(`only ${byTime.size} bars`);
        return { source: s.name, closes: [...byTime.entries()].sort((x, y) => x[0] - y[0]).map(([, c]) => c) };
      } catch (e) {
        console.warn(`[sigma] ${asset} from ${s.name} failed: ${e instanceof Error ? e.message : String(e)}`);
        throw e;
      }
    }),
  );
}

async function estimate(asset: Asset, to: number): Promise<Estimate & { source: string }> {
  const c = await closes(asset, to - DAYS * 24 * HOUR, to);
  return { sigma: Math.min(3, Math.max(0.2, realizedVol(c.closes, HOUR))), bars: c.closes.length, to, source: c.source };
}

async function read(): Promise<Body> {
  const to = Math.floor(Date.now() / 1000 / HOUR) * HOUR;
  const [SOL, BTC] = await Promise.all([estimate("SOL", to), estimate("BTC", to)]);
  return { at: Date.now(), source: `${SOL.source} 1h closes, 30 days`, SOL, BTC };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > 30 * 60_000) {
    pending ??= read().finally(() => {
      pending = null;
    });
    try {
      cache = await pending;
    } catch {
      // no source answered: say so plainly (the page keeps its fallback values, which the README states)
      if (!cache) return NextResponse.json({ at: Date.now(), source: "none" }, { headers: { "Cache-Control": "no-store" } });
    }
  }
  return NextResponse.json(cache, { headers: { "Cache-Control": "public, max-age=300" } });
}
