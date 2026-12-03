// The chart's history: candles of one asset in one of the chart's candle sizes, from the first source that answers.
//   GET /api/prices/history?asset=SOL&tf=15m            the newest 300 or so candles, reaching the present
//   GET /api/prices/history?asset=SOL&tf=15m&before=MS  the page before that time (the reader went back in the chart)
// The sources are in lib/server/candles.ts: Coinbase and Binance (its API and its public mirror) for candles, then
// CoinGecko and DefiLlama for prices that candles are drawn from. Exchange APIs cannot be reached from every network
// (on the machine this was built on, Coinbase and Binance's own API are refused while the mirror, CoinGecko and
// DefiLlama answer), hence the chain. The exchanges are asked together and the first good answer wins; the price
// feeds only if none of them has one. An answer is kept: 60 s for the newest page (20 s for 1-minute candles), six
// hours for an older page, which no longer changes. A source that failed is skipped for five minutes; every failure
// is logged with what the upstream said. The answer names its source and says whether it is candles or prices.
// Live candles come from elsewhere (the price route, or on devnet the on-chain oracle): see lib/prices/store.ts.

import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_TF, bucket, isTf, minutesOf, type Candle, type Tf } from "@/lib/prices/timeframes";
import { candleSources, usable, type HistoryAsset, type Kind, type Source } from "@/lib/server/candles";

type Body = { at: number; source: string; kind: Kind | null; minutes: number; candles: Candle[]; /** false: nothing older than this page */ more: boolean };

const cache = new Map<string, Body>();
const pending = new Map<string, Promise<Body | null>>();
const skipUntil = new Map<string, number>();

async function get(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": "generic-client", accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const SOURCES = candleSources(get);
/** exchange candles first (asked together: the first to answer wins, so one that hangs costs nothing), then the price feeds */
const TIERS = [SOURCES.exchanges, SOURCES.feeds];
const skipKey = (s: Source, asset: HistoryAsset, tf: Tf, before: number | null) => `${s.name}:${asset}:${tf}:${before === null ? "new" : "old"}`;

/** one source: its candles if they are usable, else a failure that is logged and remembered for five minutes */
async function one(s: Source, asset: HistoryAsset, tf: Tf, before: number | null): Promise<Body> {
  const raw = await s.read(asset, tf, before).catch((e: unknown) => e);
  // (a source that simply has no such page is not a failure, and is not remembered)
  if (raw === null) throw new Error("not offered");
  try {
    if (!Array.isArray(raw)) throw raw;
    const now = Date.now();
    const candles = usable(raw, tf, before, now);
    return { at: now, source: s.name, kind: s.kind, minutes: minutesOf(tf), candles, more: candles.length > 0 };
  } catch (e) {
    skipUntil.set(skipKey(s, asset, tf, before), Date.now() + 300_000);
    console.warn(`[prices/history] ${asset} ${tf}${before === null ? "" : " before " + new Date(before).toISOString()} from ${s.name} failed: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}

async function load(asset: HistoryAsset, tf: Tf, before: number | null): Promise<Body | null> {
  for (const tier of TIERS) {
    const ask = tier.filter((s) => Date.now() >= (skipUntil.get(skipKey(s, asset, tf, before)) ?? 0));
    if (!ask.length) continue;
    try {
      return await Promise.any(ask.map((s) => one(s, asset, tf, before)));
    } catch {
      // every source of this tier failed: on to the next
    }
  }
  return null;
}

const json = (body: Body) => NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const asset: HistoryAsset = q.get("asset") === "BTC" ? "BTC" : "SOL";
  const asked = q.get("tf");
  // (no size named: five minutes, as before the chart had sizes)
  const tf: Tf = isTf(asked) ? asked : asked === null ? "5m" : DEFAULT_TF;
  const minutes = minutesOf(tf);
  const b = Number(q.get("before"));
  // (an older page is asked for by the time of the chart's first candle: on the candle clock, so everyone shares it)
  const before = q.has("before") && Number.isFinite(b) && b > 0 ? bucket(b, minutes) : null;
  const key = `${asset}:${tf}:${before ?? "new"}`;
  const ttl = before !== null ? 6 * 3600_000 : tf === "1m" ? 20_000 : 60_000;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return json(hit);
  let p = pending.get(key);
  if (!p) {
    p = load(asset, tf, before).finally(() => pending.delete(key));
    pending.set(key, p);
  }
  const body = await p;
  if (body) {
    cache.delete(key);
    cache.set(key, body);
    // (the oldest answers go once there are many: older pages are kept for hours)
    while (cache.size > 400) cache.delete(cache.keys().next().value as string);
  }
  // An older answer is better than none. With none at all the page says so: the newest page then draws from the live
  // price alone, and an older page may be asked for again (`more` stays true).
  return json(body ?? hit ?? { at: Date.now(), source: "none", kind: null, minutes, candles: [], more: before !== null });
}
