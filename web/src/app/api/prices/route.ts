// MOCK SOURCE (disclosed in the README): live SOL and BTC prices from Coinbase's public market data, until the app
// reads the program's oracle through its TS client. One upstream read per second at most, shared by every visitor.

import { NextResponse } from "next/server";

type Tick = { price: number; open24h: number; high24h: number; low24h: number };
type Body = { at: number; source: string; SOL: Tick; BTC: Tick };

let cache: Body | null = null;
let pending: Promise<Body> | null = null;

async function one(product: string): Promise<Tick> {
  const r = await fetch(`https://api.exchange.coinbase.com/products/${product}/stats`, {
    headers: { "User-Agent": "generic-client" },
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  if (!r.ok) throw new Error(`coinbase ${r.status}`);
  const j = (await r.json()) as { open: string; high: string; low: string; last: string };
  return { price: +j.last, open24h: +j.open, high24h: +j.high, low24h: +j.low };
}

async function read(): Promise<Body> {
  const [SOL, BTC] = await Promise.all([one("SOL-USD"), one("BTC-USD")]);
  return { at: Date.now(), source: "coinbase", SOL, BTC };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > 1000) {
    pending ??= read().finally(() => {
      pending = null;
    });
    try {
      cache = await pending;
    } catch {
      if (!cache) return NextResponse.json({ error: "price source unavailable" }, { status: 502 });
    }
  }
  return NextResponse.json(cache, { headers: { "Cache-Control": "no-store" } });
}
