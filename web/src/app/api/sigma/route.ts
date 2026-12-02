// MOCK SOURCE (disclosed in the README): σ per asset, estimated the way the bots' vol service estimates the value it
// posts on-chain (bots/src/vol/estimate.ts): 30 days of hourly closes from Coinbase, realized volatility by
// @abhaya/shared, clamped to [0.2, 3.0]. Replaced by the program's Config (`sigma_bps`) once the app reads the chain.

import { NextResponse } from "next/server";
import { realizedVol, type Asset } from "@abhaya/shared";

const PRODUCT: Record<Asset, string> = { SOL: "SOL-USD", BTC: "BTC-USD" };
const HOUR = 3600;
const DAYS = 30;

type Estimate = { sigma: number; bars: number; to: number };
type Body = { at: number; source: string; SOL: Estimate; BTC: Estimate };

let cache: Body | null = null;
let pending: Promise<Body> | null = null;

async function closes(asset: Asset, from: number, to: number): Promise<number[]> {
  const byTime = new Map<number, number>();
  const span = 300 * HOUR;
  for (let a = from; a < to; a += span) {
    const b = Math.min(a + span, to) - HOUR;
    const url = `https://api.exchange.coinbase.com/products/${PRODUCT[asset]}/candles?granularity=${HOUR}&start=${new Date(a * 1000).toISOString()}&end=${new Date(b * 1000).toISOString()}`;
    const r = await fetch(url, { headers: { "User-Agent": "generic-client" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`coinbase ${r.status}`);
    // [time s, low, high, open, close, volume], newest first
    for (const row of (await r.json()) as number[][]) if (row[0] >= from && row[0] < to) byTime.set(row[0], row[4]);
  }
  return [...byTime.entries()].sort((x, y) => x[0] - y[0]).map(([, c]) => c);
}

async function estimate(asset: Asset, to: number): Promise<Estimate> {
  const c = await closes(asset, to - DAYS * 24 * HOUR, to);
  // (as the vol service: at least 90% of the bars, or the estimate is not used)
  if (c.length < 0.9 * DAYS * 24) throw new Error(`only ${c.length} bars`);
  return { sigma: Math.min(3, Math.max(0.2, realizedVol(c, HOUR))), bars: c.length, to };
}

async function read(): Promise<Body> {
  const to = Math.floor(Date.now() / 1000 / HOUR) * HOUR;
  const [SOL, BTC] = await Promise.all([estimate("SOL", to), estimate("BTC", to)]);
  return { at: Date.now(), source: "coinbase 1h closes, 30 days", SOL, BTC };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > 30 * 60_000) {
    pending ??= read().finally(() => {
      pending = null;
    });
    try {
      cache = await pending;
    } catch {
      if (!cache) return NextResponse.json({ error: "volatility source unavailable" }, { status: 502 });
    }
  }
  return NextResponse.json(cache, { headers: { "Cache-Control": "public, max-age=300" } });
}
