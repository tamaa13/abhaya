// The chart's history: candles of one asset in one of the chart's candle sizes, from the first source that answers.
//   GET /api/prices/history?asset=SOL&tf=15m            the newest 300 or so candles, reaching the present
//   GET /api/prices/history?asset=SOL&tf=15m&before=MS  the page before that time (the reader went back in the chart)
// The sources are in lib/server/candles.ts: Coinbase and Binance (its API and its public mirror) for candles, then
// CoinGecko and DefiLlama for prices that candles are drawn from. Exchange APIs cannot be reached from every network
// (on the machine this was built on, Coinbase and Binance's own API are refused while the mirror, CoinGecko and
// DefiLlama answer), hence the chain. The exchanges are asked together and the first good answer wins; the price
// feeds are asked if none of them has one, or after 1.2 s without an answer from them (a source that hangs does not
// hold the others back: each has four and a half seconds, and they do sometimes take most of that). A good answer is kept: 60 s for the newest page (20 s for 1-minute candles),
// six hours for an older page, which no longer changes (five minutes if it came back empty: that may be the start of
// the history, or an upstream's bad moment). A failed or empty answer for the newest page is never kept.
// A source that failed is set aside for 45 s: for every size if it could not be reached at all (its network or its
// refusal is the same whatever is asked; asking it again for each new size only makes each size wait for it), for
// the one page asked if its answer was merely unfit. But a size is never left with nobody to ask: when every other
// source has failed or does not have that size, the set-aside ones are asked after all. (Before 3 Dec 2026 a failure set a
// source aside for five minutes: with Coinbase the only source that had 1-minute candles where the app is hosted,
// one refused request left that size empty for five minutes, and the chart had no way to say so.) Every failure is
// logged with what the upstream said. The answer names its source, says whether it is candles or prices, and repeats
// what was asked (asset, size, before), so the page can tell it is the answer to its own question.
// Live candles come from elsewhere (the price route, or on devnet the on-chain oracle): see lib/prices/store.ts.

import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_TF, bucket, isTf, minutesOf, type Candle, type Tf } from "@/lib/prices/timeframes";
import { SET_ASIDE_MS, askOrder, candleSources, firstAnswer, usable, type HistoryAsset, type Kind, type Source } from "@/lib/server/candles";

type Body = { at: number; asset: HistoryAsset; tf: Tf; before: number | null; source: string; kind: Kind | null; minutes: number; candles: Candle[]; /** false: nothing older than this page */ more: boolean };

const cache = new Map<string, Body>();
const pending = new Map<string, Promise<Body | null>>();
const skipUntil = new Map<string, number>();

async function get(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "User-Agent": "generic-client", accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(4500) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const SOURCES = candleSources(get);
/** exchange candles first (asked together: the first to answer wins, so one that hangs costs nothing), then the price feeds */
const TIERS = [SOURCES.exchanges, SOURCES.feeds];
const skipKey = (s: Source, asset: HistoryAsset, tf: Tf, before: number | null) => `${s.name}:${asset}:${tf}:${before === null ? "new" : "old"}`;
/** is this source set aside right now: as a whole (it could not be reached), or for this page (its answer was unfit) */
const setAside = (s: Source, asset: HistoryAsset, tf: Tf, before: number | null, now: number) => now < Math.max(skipUntil.get(s.name) ?? 0, skipUntil.get(skipKey(s, asset, tf, before)) ?? 0);

/** one source: its candles if they are usable, else a failure that is logged and sets the source aside for a while */
async function one(s: Source, asset: HistoryAsset, tf: Tf, before: number | null): Promise<Body> {
  const raw = await s.read(asset, tf, before).catch((e: unknown) => e);
  // (a source that simply has no such page is not a failure, and is not remembered)
  if (raw === null) throw new Error("not offered");
  try {
    if (!Array.isArray(raw)) throw raw;
    const now = Date.now();
    const candles = usable(raw, tf, before, now);
    return { at: now, asset, tf, before, source: s.name, kind: s.kind, minutes: minutesOf(tf), candles, more: candles.length > 0 };
  } catch (e) {
    // (not reached, or refused: the source as a whole. An answer that was read but is unfit: this page only.)
    skipUntil.set(Array.isArray(raw) ? skipKey(s, asset, tf, before) : s.name, Date.now() + SET_ASIDE_MS);
    console.warn(`[prices/history] ${asset} ${tf}${before === null ? "" : " before " + new Date(before).toISOString()} from ${s.name} failed: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}

/** how long a group of sources may go without an answer before the next group is asked as well */
const HEDGE_MS = 1200;

function load(asset: HistoryAsset, tf: Tf, before: number | null): Promise<Body | null> {
  const now = Date.now();
  // (the sources set aside are asked last, not never: see askOrder)
  const groups = askOrder(TIERS, (s) => setAside(s, asset, tf, before, now));
  return firstAnswer(groups, (s) => one(s, asset, tf, before), HEDGE_MS);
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
  const hit = cache.get(key);
  // (prices that candles were drawn from are kept only 20 s: an exchange's own candles are asked for again soon)
  const ttl = before !== null ? (hit && !hit.candles.length ? 300_000 : 6 * 3600_000) : tf === "1m" || hit?.kind === "prices" ? 20_000 : 60_000;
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
  // An older answer is better than none, while it is not too old to join the present (ten minutes for the newest
  // page). With none at all the answer says so, and is not kept: the page shows that, and asks again.
  const old = hit && (before !== null || Date.now() - hit.at < 600_000) ? hit : null;
  return json(body ?? old ?? { at: Date.now(), asset, tf, before, source: "none", kind: null, minutes, candles: [], more: before !== null });
}
