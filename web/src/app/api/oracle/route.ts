// The price contracts settle on: SOL and BTC from the Pyth price accounts the devnet program reads, with the second
// each was published. One read every 2.5 s at most, shared by every visitor. Read-only and keyless for the caller.

import { NextResponse } from "next/server";
import { oraclePrices, type OraclePrice } from "@/lib/server/oracle";

export const runtime = "nodejs";

type Body = { at: number; SOL: OraclePrice; BTC: OraclePrice };
let cache: Body | null = null;
let pending: Promise<Body> | null = null;

export async function GET() {
  if (!cache || Date.now() - cache.at > 2500) {
    pending ??= oraclePrices()
      .then((p) => ({ at: Date.now(), ...p }))
      .finally(() => {
        pending = null;
      });
    try {
      cache = await pending;
    } catch (e) {
      console.warn(`[oracle] the feeds could not be read: ${e instanceof Error ? e.message : String(e)}`);
      // (a plain answer, not an error: the page says the feed cannot be read right now)
      if (!cache || Date.now() - cache.at > 120_000) return NextResponse.json({ at: Date.now(), SOL: null, BTC: null }, { headers: { "Cache-Control": "no-store" } });
    }
  }
  return NextResponse.json(cache, { headers: { "Cache-Control": "no-store" } });
}
