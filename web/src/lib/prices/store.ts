"use client";
// Live prices for the whole app: one poll loop, shared.

import { useSyncExternalStore } from "react";
import type { Asset } from "@/lib/engine/params";

export type Tick = { price: number; open24h: number; high24h: number; low24h: number };
export type Prices = {
  /** "live": from the price route · "none": nothing read yet */
  mode: "live" | "none";
  at: number;
  SOL: Tick | null;
  BTC: Tick | null;
  /** recent [time, price] points per asset, oldest first */
  trail: Record<Asset, [number, number][]>;
  stale: boolean;
};

const EMPTY: Prices = { mode: "none", at: 0, SOL: null, BTC: null, trail: { SOL: [], BTC: [] }, stale: false };
let state: Prices = EMPTY;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
const TRAIL_MAX = 720;

const emit = () => subs.forEach((f) => f());

function push(trail: [number, number][], at: number, p: number): [number, number][] {
  const next = trail.length >= TRAIL_MAX ? trail.slice(trail.length - TRAIL_MAX + 1) : trail.slice();
  next.push([at, p]);
  return next;
}

async function seed(asset: Asset) {
  try {
    const r = await fetch(`/api/prices/history?asset=${asset}`);
    const j = (await r.json()) as { points: [number, number][] };
    if (!j.points.length) return;
    const first = state.trail[asset][0]?.[0] ?? Infinity;
    state = { ...state, trail: { ...state.trail, [asset]: [...j.points.filter((p) => p[0] < first), ...state.trail[asset]] } };
    emit();
  } catch {}
}

async function poll() {
  try {
    const r = await fetch("/api/prices", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { at: number; SOL: Tick; BTC: Tick };
    const at = Date.now();
    state = {
      mode: "live",
      at,
      SOL: j.SOL,
      BTC: j.BTC,
      trail: { SOL: push(state.trail.SOL, at, j.SOL.price), BTC: push(state.trail.BTC, at, j.BTC.price) },
      stale: false,
    };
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
