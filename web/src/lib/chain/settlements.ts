// What became of a contract once its market settled, read from the chain's own history so that it is there whether
// or not this browser was open at the time, and after the keeper has closed the market account (E2E run 2, R2-3):
//   Claimed   in the transaction that paid the account out (it touches the account, so the account's history has it):
//             the market and what was paid
//   Settled   in the transaction that settled the market: the price, when that price was published, which side won,
//             and whether the program marked it late
// A closed market's terms (asset, side, strike) are in neither. But a market's address is derived from exactly those
// and its expiry, so they can be found again by trying the strikes near the price it settled on (recoverTerms).

import { BorshCoder, EventParser, type Idl } from "@anchor-lang/core";
import type { Asset } from "@/lib/engine/params";
import { IDL, PROGRAM_ID, SIDE, USDC, marketPda } from "./program";

export type SettleEvent =
  | { kind: "claimed"; market: string; user: string; payout: number }
  | { kind: "settled"; market: string; price: number; publishTime: number; expiry: number; yes: boolean; late: boolean };

const num = (v: unknown): number => Number((v as { toString(): string }).toString());
const key = (v: unknown): string => (v as { toBase58(): string }).toBase58();
let parser: EventParser | null = null;

/** the Claimed and Settled events in a transaction's logs */
export function settleEvents(logs: readonly string[] | null | undefined): SettleEvent[] {
  if (!logs?.length) return [];
  parser ??= new EventParser(PROGRAM_ID, new BorshCoder(IDL as Idl));
  const out: SettleEvent[] = [];
  let events: Iterable<{ name: string; data: unknown }>;
  try {
    // (the parser reads a whole transaction's logs and refuses anything else: lines that are not that hold no event)
    events = [...parser.parseLogs([...logs])];
  } catch {
    return [];
  }
  for (const e of events) {
    // (a coder built from the IDL as published keeps its snake_case field names; one built by Program has camelCase)
    const raw = e.data as Record<string, unknown>;
    const d = (camel: string, snake: string) => raw[camel] ?? raw[snake];
    const name = e.name.toLowerCase();
    if (name === "claimed") out.push({ kind: "claimed", market: key(d("market", "market")), user: key(d("user", "user")), payout: num(d("payoutE6", "payout_e6")) / USDC });
    else if (name === "settled")
      out.push({
        kind: "settled",
        market: key(d("market", "market")),
        price: num(d("priceE6", "price_e6")) / USDC,
        publishTime: num(d("publishTime", "publish_time")),
        expiry: num(d("expiryTs", "expiry_ts")),
        // (Market.outcome: 1 YES, 2 NO)
        yes: num(d("outcome", "outcome")) === 1,
        late: Boolean(d("late", "late")),
      });
  }
  return out;
}

export type Terms = { asset: Asset; side: "above" | "below"; strike: number; expiry: number };

/**
 * The strikes a market that settled on `price` may have had, nearest first. Strikes are listed on round steps (the
 * keeper's ladders: a quarter of a percent of the price rounded to 1, 2 or 5 of a power of ten; hourly ones coarser),
 * so every multiple of half the power of ten under that step, within 22% of the price, covers them.
 */
export function strikeCandidates(price: number): number[] {
  const unit = 10 ** Math.floor(Math.log10(price * 0.0025)) / 2;
  const lo = Math.ceil((price * 0.78) / unit);
  const hi = Math.floor((price * 1.22) / unit);
  const out: number[] = [];
  for (let k = lo; k <= hi; k += 1) out.push(Math.round(k * unit * 1e6) / 1e6);
  return out.sort((a, b) => Math.abs(a - price) - Math.abs(b - price));
}

/**
 * The terms of a market from its address, its expiry and the price it settled on. Tries the candidates a slice at a
 * time and lets the page breathe in between (each try is a hash and a curve check). null when none matches.
 */
export async function recoverTerms(market: string, expiry: number, price: number, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<Terms | null> {
  // (the two assets trade three orders of magnitude apart: the price says which one it was)
  const asset: Asset = price < 5000 ? "SOL" : "BTC";
  const code = asset === "SOL" ? 0 : 1;
  let n = 0;
  for (const strike of strikeCandidates(price)) {
    for (const side of ["above", "below"] as const) {
      if (marketPda(code, SIDE[side], BigInt(Math.round(strike * 1e6)), BigInt(expiry)).toBase58() === market) return { asset, side, strike, expiry };
    }
    n += 1;
    if (n % 48 === 0) await pause();
  }
  return null;
}

export type Settlement = {
  terms: Terms | null;
  /** the price it settled on, how many seconds after its time that price was published, and the program's late mark */
  settle: { price: number; lag: number; late: boolean } | null;
  /** what the account held: contracts, positive for Yes and negative for No (null when that is not known) */
  held: number | null;
  payout: number;
};

/** One line of history for a settled contract. Says only what is known. */
export function settledLine(s: Settlement, f: { price(asset: Asset, v: number): string; usd(v: number): string; when(ms: number): string }): string {
  const name = s.terms ? `${s.terms.asset} ${s.terms.side} ${f.price(s.terms.asset, s.terms.strike)} at ${f.when(s.terms.expiry * 1000)}` : "a contract";
  const lag = s.settle ? Math.max(0, Math.round(s.settle.lag)) : 0;
  const on = s.settle ? ` It settled on ${s.terms ? f.price(s.terms.asset, s.settle.price) : s.settle.price}, a price published ${lag} s after its time${s.settle.late ? " (marked late: over 120 s)" : ""}.` : "";
  const held = s.held ? `You held ${Math.abs(s.held)} ${s.held > 0 ? "Yes" : "No"}: ` : "";
  const paid = s.payout > 0 ? `${held ? "paid" : "Paid"} ${f.usd(s.payout)}.` : `${held ? "nothing paid" : "Nothing paid"}.`;
  return `Settled: ${name}.${on} ${held}${paid}`;
}
