"use client";
// Live prices for the whole app: one poll loop, shared. It keeps one-minute candles per asset: three hours of history
// from the price route, then each live tick folded into the current minute.

import { useSyncExternalStore } from "react";
import type { Asset } from "@/lib/engine/params";

/** (the 24-hour figures are null when the price came from the oracle fallback, which has none) */
export type Tick = { price: number; open24h: number | null; high24h: number | null; low24h: number | null };
/** [time ms (start of the minute), open, high, low, close] */
export type Candle = [number, number, number, number, number];
export type Prices = {
  /** "live": from the price route · "none": nothing read yet */
  mode: "live" | "none";
  at: number;
  SOL: Tick | null;
  BTC: Tick | null;
  /** one-minute candles per asset, oldest first */
  candles: Record<Asset, Candle[]>;
  stale: boolean;
};

const EMPTY: Prices = { mode: "none", at: 0, SOL: null, BTC: null, candles: { SOL: [], BTC: [] }, stale: false };
let state: Prices = EMPTY;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
const MAX = 360;
const MINUTE = 60_000;

const emit = () => subs.forEach((f) => f());

/** fold a tick into the minute it falls in */
function fold(candles: Candle[], at: number, p: number): Candle[] {
  const t = Math.floor(at / MINUTE) * MINUTE;
  const last = candles[candles.length - 1];
  if (last && last[0] === t) return [...candles.slice(0, -1), [t, last[1], Math.max(last[2], p), Math.min(last[3], p), p]];
  const open = last ? last[4] : p;
  const next: Candle[] = [...candles, [t, open, Math.max(open, p), Math.min(open, p), p]];
  return next.length > MAX ? next.slice(next.length - MAX) : next;
}

/** set once feed() has been called: the candles then follow the chain's oracle, not the price route */
let fed = false;

/**
 * A price read from the chain's oracle (the devnet client calls this on every read). The chart then builds from the
 * same price the program uses, and keeps drawing when the outside price source cannot be reached.
 */
export function feed(asset: Asset, price: number, at: number = Date.now()) {
  if (!(price > 0)) return;
  fed = true;
  state = { ...state, candles: { ...state.candles, [asset]: fold(state.candles[asset], at, price) } };
  emit();
}

async function seed(asset: Asset) {
  try {
    const r = await fetch(`/api/prices/history?asset=${asset}`);
    const j = (await r.json()) as { candles: Candle[] };
    if (!j.candles?.length) return;
    const first = state.candles[asset][0]?.[0] ?? Infinity;
    state = { ...state, candles: { ...state.candles, [asset]: [...j.candles.filter((c) => c[0] < first), ...state.candles[asset]] } };
    emit();
  } catch {}
}

async function poll() {
  try {
    const r = await fetch("/api/prices", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { at: number; SOL: Tick; BTC: Tick };
    const at = Date.now();
    // (when the chain's oracle feeds the candles, this route only supplies the 24-hour figures)
    const candles = fed ? state.candles : { SOL: fold(state.candles.SOL, at, j.SOL.price), BTC: fold(state.candles.BTC, at, j.BTC.price) };
    state = { mode: "live", at, SOL: j.SOL, BTC: j.BTC, candles, stale: false };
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
