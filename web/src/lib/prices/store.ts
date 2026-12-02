"use client";
// Prices for the whole app: one poll loop, shared. It keeps five-minute candles per asset: a little over a day of
// history from the history route (which tries several keyless sources in turn), then each live price folded into the
// current five minutes. The live price is the chain's oracle on devnet (feed(), called by the devnet client on every
// read) and the price route in the mock build. The 24-hour figures are computed from these same candles, so they
// always agree with the chart; they are absent until the candles cover a day.

import { useSyncExternalStore } from "react";
import type { Asset } from "@/lib/engine/params";

/** (the price route's own 24-hour figures are no longer shown: the page computes them from the candles) */
export type Tick = { price: number; open24h: number | null; high24h: number | null; low24h: number | null };
/** [time ms (start of its five minutes), open, high, low, close] */
export type Candle = [number, number, number, number, number];
/** minutes per candle in `candles` */
export const CANDLE_MINUTES = 5;
/** the last 24 hours: where the price was a day ago, and the highest and lowest since */
export type Day = { open: number; high: number; low: number };
export type Prices = {
  /** "live": from the price route · "none": nothing read yet */
  mode: "live" | "none";
  at: number;
  SOL: Tick | null;
  BTC: Tick | null;
  /** five-minute candles per asset, oldest first */
  candles: Record<Asset, Candle[]>;
  /** null until the candles cover a day */
  day: Record<Asset, Day | null>;
  /** the history: still being read, here, or not available from any source (the chart then draws from the live price only) */
  history: Record<Asset, "loading" | "ok" | "none">;
  stale: boolean;
};

const EMPTY: Prices = { mode: "none", at: 0, SOL: null, BTC: null, candles: { SOL: [], BTC: [] }, day: { SOL: null, BTC: null }, history: { SOL: "loading", BTC: "loading" }, stale: false };
let state: Prices = EMPTY;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
const STEP = CANDLE_MINUTES * 60_000;
const MAX = 330; // 27.5 hours
const DAY = 24 * 3600_000;

const emit = () => subs.forEach((f) => f());

/** fold a price into the five minutes it falls in */
export function fold(candles: readonly Candle[], at: number, p: number): Candle[] {
  const t = Math.floor(at / STEP) * STEP;
  const last = candles[candles.length - 1];
  if (last && last[0] === t) return [...candles.slice(0, -1), [t, last[1], Math.max(last[2], p), Math.min(last[3], p), p]];
  if (last && last[0] > t) return candles as Candle[]; // (a price older than the newest candle changes nothing)
  const open = last ? last[4] : p;
  const next: Candle[] = [...candles, [t, open, Math.max(open, p), Math.min(open, p), p]];
  return next.length > MAX ? next.slice(next.length - MAX) : next;
}

/** history under the live candles: older candles from the history, and where the two meet the same five minutes, one candle that opens where the history's did */
export function merge(history: readonly Candle[], live: readonly Candle[]): Candle[] {
  if (!live.length) return history.slice(-MAX) as Candle[];
  const first = live[0];
  const older = history.filter((c) => c[0] < first[0]);
  const same = history.find((c) => c[0] === first[0]);
  // (the live candles began with nothing before them, so the first one opened at its own first price: give it the
  //  open the history knows, from the candle it shares or the one just before it)
  const open = same ? same[1] : older.length ? older[older.length - 1][4] : first[1];
  const head: Candle = [first[0], open, Math.max(first[2], open, same?.[2] ?? -Infinity), Math.min(first[3], open, same?.[3] ?? Infinity), first[4]];
  const out = [...older, head, ...live.slice(1)];
  return out.length > MAX ? out.slice(out.length - MAX) : out;
}

/** the last 24 hours of a candle series, or null if it does not reach back a day yet */
export function dayOf(candles: readonly Candle[], now: number): Day | null {
  if (!candles.length || candles[0][0] > now - DAY + 2 * STEP) return null;
  const within = candles.filter((c) => c[0] + STEP > now - DAY);
  if (!within.length) return null;
  return { open: within[0][1], high: Math.max(...within.map((c) => c[2])), low: Math.min(...within.map((c) => c[3])) };
}

function setCandles(asset: Asset, candles: Candle[], extra: Partial<Prices> = {}) {
  state = { ...state, ...extra, candles: { ...state.candles, [asset]: candles }, day: { ...state.day, [asset]: dayOf(candles, Date.now()) } };
}

/** set once feed() has been called: the candles then follow the chain's oracle, not the price route */
let fed = false;

/**
 * A price read from the chain's oracle (the devnet client calls this on every read). The chart then builds from the
 * same price the program uses, and keeps drawing when the outside price sources cannot be reached.
 */
export function feed(asset: Asset, price: number, at: number = Date.now()) {
  if (!(price > 0)) return;
  fed = true;
  setCandles(asset, fold(state.candles[asset], at, price));
  emit();
}

async function seed(asset: Asset) {
  try {
    const r = await fetch(`/api/prices/history?asset=${asset}`);
    const j = (await r.json()) as { candles: Candle[] };
    if (!j.candles?.length) throw new Error("no history");
    setCandles(asset, merge(j.candles, state.candles[asset]), { history: { ...state.history, [asset]: "ok" } });
  } catch {
    state = { ...state, history: { ...state.history, [asset]: "none" } };
  }
  emit();
}

let polls = 0;
async function poll() {
  polls += 1;
  // (a history that could not be read is asked for again every minute: its sources come and go)
  if (polls % 30 === 0) for (const a of ["SOL", "BTC"] as const) if (state.history[a] === "none") void seed(a);
  try {
    const r = await fetch("/api/prices", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { at: number; SOL: Tick; BTC: Tick };
    const at = Date.now();
    state = { ...state, mode: "live", at, SOL: j.SOL, BTC: j.BTC, stale: false };
    // (when the chain's oracle feeds the candles, this route's price is not folded in as well)
    if (!fed) {
      setCandles("SOL", fold(state.candles.SOL, at, j.SOL.price));
      setCandles("BTC", fold(state.candles.BTC, at, j.BTC.price));
    }
  } catch {
    state = { ...state, stale: true };
  }
  emit();
}

function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) {
    void poll();
    void seed("SOL");
    void seed("BTC");
    timer = setInterval(poll, 2000);
  }
  return () => {
    subs.delete(f);
    if (!subs.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export const usePrices = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);
export const getPrices = () => state;
export const subscribePrices = subscribe;
