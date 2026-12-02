// MOCK SOURCE: the last three hours of one-minute candles from Coinbase, to draw the chart before the first live tick.

import { NextResponse, type NextRequest } from "next/server";

const PRODUCT = { SOL: "SOL-USD", BTC: "BTC-USD" } as const;
/** [time ms, open, high, low, close] */
type Candle = [number, number, number, number, number];
const cache = new Map<string, { at: number; candles: Candle[] }>();

export async function GET(req: NextRequest) {
  const asset = req.nextUrl.searchParams.get("asset") === "BTC" ? "BTC" : "SOL";
  const hit = cache.get(asset);
  if (hit && Date.now() - hit.at < 30_000) return NextResponse.json(hit);
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 3 * 3600_000);
    const r = await fetch(
      `https://api.exchange.coinbase.com/products/${PRODUCT[asset]}/candles?granularity=60&start=${start.toISOString()}&end=${end.toISOString()}`,
      { headers: { "User-Agent": "generic-client" }, cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error(String(r.status));
    // Coinbase rows: [time s, low, high, open, close, volume], newest first
    const rows = (await r.json()) as number[][];
    const body = { at: Date.now(), candles: rows.map((c) => [c[0] * 1000, c[3], c[2], c[1], c[4]] as Candle).reverse() };
    cache.set(asset, body);
    return NextResponse.json(body);
  } catch {
    return hit ? NextResponse.json(hit) : NextResponse.json({ at: Date.now(), candles: [] });
  }
}
