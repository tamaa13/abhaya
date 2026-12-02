// MOCK SOURCE (disclosed in the README): live SOL and BTC prices for the mock build, from Coinbase's public market data.
// One upstream read per second at most, shared by every visitor.
// Coinbase cannot be reached from every network. When it does not answer, the route reads the Pyth price accounts the
// devnet program itself reads (Config.assets[].oracle, through the server's RPC) for a minute, then tries Coinbase
// again. Those accounts carry a price and no 24-hour figures, and the answer says which source it came from.

import { NextResponse } from "next/server";
import type { PublicKey } from "@solana/web3.js";
import { configPda } from "@/lib/chain/program";
import { programFor, readOracle } from "@/lib/chain/read";
import { connection } from "@/lib/server/solana";

export const runtime = "nodejs";

type Tick = { price: number; open24h: number | null; high24h: number | null; low24h: number | null };
type Body = { at: number; source: "coinbase" | "oracle"; SOL: Tick; BTC: Tick };

let cache: Body | null = null;
let pending: Promise<Body> | null = null;
/** Coinbase is not asked again before this time (ms) */
let coinbaseAfter = 0;
let oracles: Promise<PublicKey[]> | null = null;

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

async function fromOracle(): Promise<Body> {
  const c = connection();
  oracles ??= programFor(c)
    .account.config.fetch(configPda())
    .then((cfg) => (cfg.assets as { oracle: PublicKey }[]).slice(0, 2).map((a) => a.oracle));
  let keys: PublicKey[];
  try {
    keys = await oracles;
  } catch (e) {
    oracles = null;
    throw e;
  }
  const infos = await c.getMultipleAccountsInfo(keys);
  const read = (i: number): Tick => {
    const o = infos[i] ? readOracle(infos[i]!.data) : null;
    if (!o || Date.now() / 1000 - o.publishTime > 600) throw new Error("oracle price missing or old");
    return { price: o.price, open24h: null, high24h: null, low24h: null };
  };
  return { at: Date.now(), source: "oracle", SOL: read(0), BTC: read(1) };
}

async function read(): Promise<Body> {
  if (Date.now() >= coinbaseAfter) {
    try {
      const [SOL, BTC] = await Promise.all([one("SOL-USD"), one("BTC-USD")]);
      return { at: Date.now(), source: "coinbase", SOL, BTC };
    } catch {
      coinbaseAfter = Date.now() + 60_000;
    }
  }
  return fromOracle();
}

export async function GET() {
  // (the oracle publishes every half minute or so: no need to read it every second)
  if (!cache || Date.now() - cache.at > (cache.source === "oracle" ? 2500 : 1000)) {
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
