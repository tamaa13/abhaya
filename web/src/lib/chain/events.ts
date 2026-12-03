// The keeper's renewal of a protection leg, read from the program's own events (INTERFACE 5.1):
//   ProtectionRolled  the old leg was closed and the same strike opened at the next expiry, within the owner's cap
//   RollSkipped       the transaction succeeded without trading: over the cap (1), not fillable (2), not enough free
//                     cash (3). The keeper tries again every tick until five minutes before the leg ends.
// Parsed with Anchor's EventParser from a transaction's logs; tested against two real devnet transactions.

import { BorshCoder, EventParser, type Idl } from "@anchor-lang/core";
import { IDL, PROGRAM_ID, USDC } from "./program";

export type RollEvent =
  | { kind: "rolled"; user: string; oldMarket: string; newMarket: string; closed: number; opened: number; premium: number }
  | { kind: "skipped"; user: string; oldMarket: string; newMarket: string; reason: 1 | 2 | 3; est: number; cap: number };

/** what the page keeps about the latest skipped renewal of a leg */
export type Skipped = { reason: 1 | 2 | 3; est: number; cap: number; at: number };

const num = (v: unknown): number => Number((v as { toString(): string }).toString());
const key = (v: unknown): string => (v as { toBase58(): string }).toBase58();
let parser: EventParser | null = null;

export function rollEvents(logs: readonly string[] | null | undefined): RollEvent[] {
  if (!logs?.length) return [];
  parser ??= new EventParser(PROGRAM_ID, new BorshCoder(IDL as Idl));
  const out: RollEvent[] = [];
  for (const e of parser.parseLogs([...logs])) {
    // (a coder built from the IDL as published keeps its snake_case field names; one built by Program has camelCase)
    const raw = e.data as Record<string, unknown>;
    const d = (camel: string, snake: string) => raw[camel] ?? raw[snake];
    const name = e.name.toLowerCase();
    if (name !== "protectionrolled" && name !== "rollskipped") continue; // fills and the rest are not ours to read here
    const who = { user: key(d("user", "user")), oldMarket: key(d("oldMarket", "old_market")), newMarket: key(d("newMarket", "new_market")) };
    if (name === "protectionrolled")
      out.push({ kind: "rolled", ...who, closed: num(d("closedContracts", "closed_contracts")), opened: num(d("openedContracts", "opened_contracts")), premium: num(d("premiumE6", "premium_e6")) / USDC });
    else {
      const reason = num(d("reason", "reason"));
      out.push({ kind: "skipped", ...who, reason: reason === 2 ? 2 : reason === 3 ? 3 : 1, est: num(d("estPremiumE6", "est_premium_e6")) / USDC, cap: num(d("maxPremiumE6", "max_premium_e6")) / USDC });
    }
  }
  return out;
}
