"use client";
// MOCK (disclosed in the README): the margin account, kept in this browser's localStorage and run by the engine
// mirror in lib/engine. Orders fill at the shown price, "signatures" are labelled mock, and a tick loop does the
// keeper's work (settle protection, roll it, liquidate). Replaced by the program's TS client when it is published.

import { useSyncExternalStore } from "react";
import { DAY_MS, MARKETS, type Asset } from "@/lib/engine/params";
import { equity, initialMargin, liquidationPrice, maintenanceMargin, type Book, type Cover } from "@/lib/engine/margin";
import { askPrice, protectionKind } from "@/lib/engine/quote";
import { clock, price as fmtPrice, usd } from "@/lib/format";
import { getPrices, subscribePrices } from "@/lib/prices/store";
import type { Account, AccountEvent, EventKind, OpenOrder, Position, Prediction, Protection, Receipt } from "./types";

const KEY = "abhaya-mock-v1";
export const EMPTY: Account = { usdc: 0, positions: {}, protections: [], predictions: [], events: [] };
export const FAUCET_AMOUNT = 1000;

let state: Account = EMPTY;
let loaded = false;
const subs = new Set<() => void>();
let unsubPrices: (() => void) | null = null;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) state = { ...EMPTY, ...(JSON.parse(raw) as Account) };
  } catch {}
}
function set(next: Account) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  subs.forEach((f) => f());
}

const rid = () => Math.random().toString(36).slice(2, 10);
const mockSig = () => "mock:" + Array.from({ length: 4 }, rid).join("");
const ev = (kind: EventKind, text: string, at: number, sig?: string): AccountEvent => ({ id: rid(), at, kind, text, sig });
const withEvents = (a: Account, ...e: AccountEvent[]): Account => ({ ...a, events: [...e.reverse(), ...a.events].slice(0, 200) });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const coversOf = (a: Account, asset: Asset): Cover[] => a.protections.filter((p) => p.asset === asset);

/** one asset's slice of the account as the engine sees it. `collateral` is what backs it. */
export function bookOf(a: Account, asset: Asset, collateral: number): Book {
  const p = a.positions[asset];
  return { collateral, perp: p ? { side: p.side, size: p.size, entry: p.entry } : null, covers: coversOf(a, asset) };
}

export type Summary = {
  equity: number;
  marginUsed: number;
  free: number;
  /** per asset: liquidation price holding the other market still */
  liquidation: Partial<Record<Asset, number | null>>;
  pnl: Partial<Record<Asset, number>>;
};

const ASSETS: Asset[] = ["SOL", "BTC"];

export function summarize(a: Account, prices: Partial<Record<Asset, number>>, now: number): Summary {
  let eq = a.usdc;
  let used = 0;
  const part: Partial<Record<Asset, { e: number; mm: number }>> = {};
  const pnl: Summary["pnl"] = {};
  for (const asset of ASSETS) {
    const px = prices[asset];
    if (!px) continue;
    const b = bookOf(a, asset, 0);
    const e = equity(b, px, MARKETS[asset], now);
    eq += e;
    used += initialMargin(b, px, MARKETS[asset], now);
    part[asset] = { e, mm: maintenanceMargin(b, px, MARKETS[asset], now) };
    const p = a.positions[asset];
    if (p) pnl[asset] = (p.side === "long" ? 1 : -1) * p.size * (px - p.entry);
  }
  const liquidation: Summary["liquidation"] = {};
  for (const asset of ASSETS) {
    const px = prices[asset];
    if (!px || !a.positions[asset]) continue;
    const other = ASSETS.find((x) => x !== asset)!;
    const o = part[other];
    liquidation[asset] = liquidationPrice(bookOf(a, asset, a.usdc + (o ? o.e - o.mm : 0)), px, MARKETS[asset], now);
  }
  return { equity: eq, marginUsed: used, free: eq - used, liquidation, pnl };
}

const livePrices = (): Partial<Record<Asset, number>> => {
  const p = getPrices();
  return { SOL: p.SOL?.price, BTC: p.BTC?.price };
};
/** the clock the account runs on: wall time, or the tape's time during a replay */
const nowOf = () => {
  const p = getPrices();
  return p.mode === "replay" ? p.at : Date.now();
};

// ── actions ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function faucet(): Promise<Receipt> {
  await wait(650);
  const sig = mockSig();
  set(withEvents({ ...state, usdc: state.usdc + FAUCET_AMOUNT }, ev("faucet", `Received ${usd(FAUCET_AMOUNT)} test USDC from the faucet.`, nowOf(), sig)));
  return { sig, text: `${usd(FAUCET_AMOUNT)} test USDC added` };
}

export async function open(o: OpenOrder): Promise<Receipt> {
  await wait(900);
  const now = nowOf();
  const px = livePrices()[o.asset];
  if (!px) throw new Error("No price yet. Try again in a moment.");
  const m = MARKETS[o.asset];
  const cur = state.positions[o.asset];
  if (cur && cur.side !== o.side) throw new Error(`You have a ${o.asset} ${cur.side} open. Close it before opening a ${o.side}.`);
  const add = o.notional / px;
  const size = (cur?.size ?? 0) + add;
  const entry = cur ? (cur.entry * cur.size + px * add) / size : px;
  let next: Account = { ...state };
  const events: AccountEvent[] = [];
  const sig = mockSig();
  let cost = 0;
  if (o.protect) {
    const kind = protectionKind(o.side);
    cost = o.protect.contracts * askPrice(o.asset, kind, px, o.protect.strike, o.protect.expiry, now);
    const prot: Protection = { id: rid(), asset: o.asset, kind, strike: o.protect.strike, expiry: o.protect.expiry, term: o.protect.term, contracts: o.protect.contracts, cost, autoRoll: o.protect.autoRoll };
    next = { ...next, usdc: next.usdc - cost, protections: [...next.protections, prot] };
  }
  const pos: Position = { asset: o.asset, side: o.side, size, entry, openedAt: cur?.openedAt ?? now, bareLiquidation: null };
  next = { ...next, positions: { ...next.positions, [o.asset]: pos } };
  const s = summarize(next, { ...livePrices(), [o.asset]: px }, now);
  if (s.free < -1e-6) throw new Error(`Not enough margin: this order needs ${usd(-s.free + 0.01, true)} more. Lower the size or add USDC.`);
  // where it would be liquidated with the same account and no protection: the line "saved" is judged against
  pos.bareLiquidation = liquidationPrice({ ...bookOf(next, o.asset, next.usdc), covers: [] }, px, m, now);
  const what = `${o.side === "long" ? "Long" : "Short"} ${o.asset} ${usd(o.notional)} at ${fmtPrice(o.asset, px)}`;
  events.push(ev("open", o.protect ? `${what}, opened with protection in one transaction.` : `${what} opened.`, now, sig));
  if (o.protect) events.push(ev("protect", `Protection on: pays if ${o.asset} is ${o.side === "long" ? "below" : "above"} ${fmtPrice(o.asset, o.protect.strike)} at ${clock(o.protect.expiry)}. Cost ${usd(cost, true)}.`, now, sig));
  set(withEvents(next, ...events));
  return { sig, text: o.protect ? "Position and protection opened" : "Position opened" };
}

export async function close(asset: Asset): Promise<Receipt> {
  await wait(700);
  const now = nowOf();
  const p = state.positions[asset];
  const px = livePrices()[asset];
  if (!p || !px) throw new Error("Nothing to close.");
  const pnl = (p.side === "long" ? 1 : -1) * p.size * (px - p.entry);
  const positions = { ...state.positions };
  delete positions[asset];
  const sig = mockSig();
  set(withEvents({ ...state, usdc: state.usdc + pnl, positions }, ev("close", `${asset} ${p.side} closed at ${fmtPrice(asset, px)}. Result ${usd(pnl, true)}.`, now, sig)));
  return { sig, text: "Position closed" };
}

export function setAutoRoll(id: string, on: boolean) {
  set({ ...state, protections: state.protections.map((p) => (p.id === id ? { ...p, autoRoll: on } : p)) });
}

export async function predict(p: Omit<Prediction, "id">): Promise<Receipt> {
  await wait(700);
  const now = nowOf();
  const cost = p.contracts * p.paid;
  const s = summarize(state, livePrices(), now);
  if (cost > s.free + 1e-6) throw new Error(`Not enough free USDC: this costs ${usd(cost, true)} and you have ${usd(Math.max(0, s.free), true)} free.`);
  const sig = mockSig();
  set(
    withEvents(
      { ...state, usdc: state.usdc - cost, predictions: [...state.predictions, { ...p, id: rid() }] },
      ev("predict", `Bought ${p.contracts} ${p.pick === "yes" ? "Yes" : "No"} on ${p.asset} above ${fmtPrice(p.asset, p.strike)} at ${clock(p.expiry)} for ${usd(cost, true)}.`, now, sig),
    ),
  );
  return { sig, text: "Order filled" };
}

export function reset() {
  set(EMPTY);
}

// ── the keeper's work, on every price tick ──────────────────────────────────────────────────────────────────────────

function tick() {
  if (!loaded) return;
  const now = nowOf();
  const prices = livePrices();
  let a = state;
  const events: AccountEvent[] = [];

  // settle protection that has expired, and roll it when asked to
  for (const pr of a.protections.filter((p) => p.expiry <= now)) {
    const px = prices[pr.asset];
    if (!px) continue;
    const hit = pr.kind === "below" ? px < pr.strike : px > pr.strike;
    let usdc = a.usdc + (hit ? pr.contracts : 0);
    let protections = a.protections.filter((p) => p.id !== pr.id);
    events.push(
      hit
        ? ev("paid", `Protection paid ${usd(pr.contracts)} at ${clock(pr.expiry)}: ${pr.asset} settled ${pr.kind} ${fmtPrice(pr.asset, pr.strike)}.`, now, mockSig())
        : ev("expired", `Protection ended at ${clock(pr.expiry)} unused: ${pr.asset} stayed ${pr.kind === "below" ? "above" : "below"} ${fmtPrice(pr.asset, pr.strike)}.`, now),
    );
    const pos = a.positions[pr.asset];
    if (pr.autoRoll && pos) {
      const m = MARKETS[pr.asset];
      // the same distance from the price as a fresh default: one step beyond where it would be liquidated bare
      const bare = liquidationPrice({ ...bookOf({ ...a, usdc, protections }, pr.asset, usdc), covers: [] }, px, m, now);
      const strike = roundStrike(bare ?? px * (1 + (pr.kind === "below" ? -1 : 1) * m.range * 0.7), px, m.strikeStep);
      const expiry = now + pr.term;
      const cost = pr.contracts * askPrice(pr.asset, pr.kind, px, strike, expiry, now);
      if (cost < usdc) {
        usdc -= cost;
        protections = [...protections, { ...pr, id: rid(), strike, expiry, cost }];
        events.push(ev("rolled", `Protection renewed automatically until ${clock(expiry)} at ${fmtPrice(pr.asset, strike)}. Cost ${usd(cost, true)}.`, now, mockSig()));
      }
    }
    a = { ...a, usdc, protections };
  }

  // settle hourly outcome markets
  for (const pd of a.predictions.filter((p) => p.expiry <= now)) {
    const px = prices[pd.asset];
    if (!px) continue;
    const won = (px > pd.strike) === (pd.pick === "yes");
    a = { ...a, usdc: a.usdc + (won ? pd.contracts : 0), predictions: a.predictions.filter((p) => p.id !== pd.id) };
    const q = `${pd.asset} above ${fmtPrice(pd.asset, pd.strike)} at ${clock(pd.expiry)}`;
    events.push(won ? ev("won", `${q}: you were right. Paid ${usd(pd.contracts)}.`, now, mockSig()) : ev("lost", `${q}: it settled the other way. Nothing paid.`, now));
  }

  // positions: was one kept open by its protection, or is one below maintenance margin
  const s = summarize(a, prices, now);
  for (const asset of ASSETS) {
    const p = a.positions[asset];
    const px = prices[asset];
    if (!p || !px) continue;
    const liq = s.liquidation[asset];
    if (liq !== null && liq !== undefined && (p.side === "long" ? px <= liq : px >= liq)) {
      const pnl = (p.side === "long" ? 1 : -1) * p.size * (px - p.entry);
      const positions = { ...a.positions };
      delete positions[asset];
      a = { ...a, usdc: Math.max(0, a.usdc + pnl), positions };
      events.push(ev("liquidated", `${asset} ${p.side} liquidated at ${fmtPrice(asset, px)}.`, now, mockSig()));
      continue;
    }
    const bare = p.bareLiquidation;
    if (!p.savedAt && bare !== null && coversOf(a, asset).length && (p.side === "long" ? px <= bare : px >= bare)) {
      a = { ...a, positions: { ...a.positions, [asset]: { ...p, savedAt: now } } };
      events.push(ev("saved", `Protection saved your ${asset} ${p.side} at ${clock(now)}. Without it, the position was liquidated at ${fmtPrice(asset, bare)}.`, now));
    }
  }
  if (a !== state) set(withEvents(a, ...events));
}

function roundStrike(target: number, px: number, step: number) {
  const raw = px * step;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const s = (f < 1.5 ? 1 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * pow;
  return +(Math.round(target / s) * s).toFixed(6);
}

function subscribe(f: () => void) {
  load();
  subs.add(f);
  unsubPrices ??= subscribePrices(tick);
  return () => {
    subs.delete(f);
    if (!subs.size && unsubPrices) {
      unsubPrices();
      unsubPrices = null;
    }
  };
}

export const useAccount = () =>
  useSyncExternalStore(
    subscribe,
    () => (load(), state),
    () => EMPTY,
  );

export const TERMS = { demo: 10 * 60_000, day: DAY_MS, week: 7 * DAY_MS } as const;
