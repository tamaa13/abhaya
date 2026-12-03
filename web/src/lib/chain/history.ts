// An account's history, read back from the chain (E2E run 3, F6/F7/F3): every transaction that touched the margin
// account (the owner's own from any browser, Simple or Pro; the relay's on their behalf; the keeper's renewals, claims
// and liquidations) or the owner's USDC account (the faucet), decoded into plain facts about that account.
//   from the program's events (the transaction's logs): deposits, withdrawals, fills on either side, protected opens,
//     renewals and skipped renewals, liquidations, claims and settlements, resting orders placed and cancelled
//   from the program's instructions, for what no event says: auto-renew switched on (with its cap) or off, the
//     faucet's amount, the account's creation, and whether the owner asked for a cancel
// Pure: a transaction in, facts out. Tested against real devnet transactions (fixtures/history-logs.json).

import { BorshCoder, EventParser, utils, type Idl } from "@anchor-lang/core";
import { IDL, PROGRAM_ID, USDC } from "./program";

/** one of the program's instructions in a transaction: its accounts and its data (base58) */
export type RawIx = { program: string; accounts: string[]; data: string };
/** a transaction as the history keeps it before decoding */
export type ChainTx = { sig: string; slot: number; at: number; logs: readonly string[]; ixs: readonly RawIx[] };

export type Fact =
  | { k: "created" }
  | { k: "faucet"; amount: number }
  | { k: "deposit"; amount: number }
  | { k: "withdraw"; amount: number }
  /** a trade the account was part of. `buy`: the account's side. `maker`: its resting order was met by someone else */
  | { k: "fill"; market: string; buy: boolean; ticks: number; lots: number; fee: number; maker: boolean }
  | { k: "protected"; perp: string; outcome: string; lots: number; contracts: number }
  /** auto-renew set on a leg: the most one renewal may cost (0: off) */
  | { k: "autoroll"; market: string; cap: number }
  | { k: "rolled"; old: string; next: string; closed: number; opened: number; premium: number }
  | { k: "skipped"; old: string; next: string; reason: 1 | 2 | 3; est: number; cap: number }
  /** `lots`: the position closed, with its sign (positive: a long) */
  | { k: "liquidated"; asset: 0 | 1; lots: number; price: number }
  | { k: "claimed"; market: string; payout: number }
  | { k: "settled"; market: string; price: number; publishTime: number; expiry: number; yes: boolean; late: boolean }
  | { k: "placed"; market: string; id: string; buy: boolean; ticks: number; lots: number; expires: number }
  /** `byOwner`: the owner asked for it (cancel_order / cancel_all in the same transaction), not an expiry or a sweep */
  | { k: "cancelled"; market: string; id: string; left: number; byOwner: boolean };

const num = (v: unknown): number => Number((v as { toString(): string }).toString());
const key = (v: unknown): string => (v as { toBase58(): string }).toBase58();
let coder: BorshCoder | null = null;
let parser: EventParser | null = null;
const PROGRAM = PROGRAM_ID.toBase58();

/** the facts about one margin account (`account`, owned by `owner`) in one transaction, in the order they happened */
export function factsOf(tx: Pick<ChainTx, "logs" | "ixs">, account: string, owner: string): Fact[] {
  coder ??= new BorshCoder(IDL as Idl);
  parser ??= new EventParser(PROGRAM_ID, coder);
  const out: Fact[] = [];

  // the instructions first: what the owner asked for in this transaction
  let cancelAsked = false;
  for (const ix of tx.ixs) {
    if (ix.program !== PROGRAM) continue;
    let dec: { name: string; data: unknown } | null = null;
    try {
      dec = coder.instruction.decode(ix.data, "base58");
    } catch {
      dec = null;
    }
    if (!dec) continue;
    const raw = dec.data as Record<string, unknown>;
    const d = (camel: string, snake: string) => raw[camel] ?? raw[snake];
    const name = dec.name.replace(/_/g, "").toLowerCase();
    if (name === "inituser" && ix.accounts[2] === account) out.push({ k: "created" });
    else if (name === "faucet" && ix.accounts[0] === owner) out.push({ k: "faucet", amount: num(d("amountE6", "amount_e6")) / USDC });
    else if (name === "setautoroll" && ix.accounts[1] === account) out.push({ k: "autoroll", market: ix.accounts[2], cap: num(d("maxPremiumE6", "max_premium_e6")) / USDC });
    else if ((name === "cancelorder" || name === "cancelall") && ix.accounts.includes(account)) cancelAsked = true;
  }

  // then the program's events
  let events: { name: string; data: unknown }[];
  try {
    events = [...parser.parseLogs([...tx.logs])];
  } catch {
    events = [];
  }
  for (const e of events) {
    // (a coder built from the IDL as published keeps its snake_case field names; one built by Program has camelCase)
    const raw = e.data as Record<string, unknown>;
    const d = (camel: string, snake: string) => raw[camel] ?? raw[snake];
    const name = e.name.toLowerCase();
    const mine = (camel: string, snake: string) => key(d(camel, snake)) === account;
    switch (name) {
      case "deposited":
        if (mine("user", "user")) out.push({ k: "deposit", amount: num(d("amountE6", "amount_e6")) / USDC });
        break;
      case "withdrawn":
        if (mine("user", "user")) out.push({ k: "withdraw", amount: num(d("amountE6", "amount_e6")) / USDC });
        break;
      case "fill": {
        const taker = mine("taker", "taker");
        const maker = mine("maker", "maker");
        if (!taker && !maker) break;
        // (Fill.taker_side: 0 the taker bought, 1 it sold; a maker was on the other side)
        const takerBuys = num(d("takerSide", "taker_side")) === 0;
        out.push({
          k: "fill",
          market: key(d("market", "market")),
          buy: taker ? takerBuys : !takerBuys,
          ticks: num(d("priceTicks", "price_ticks")),
          lots: num(d("qtyLots", "qty_lots")),
          fee: taker ? num(d("takerFeeE6", "taker_fee_e6")) / USDC : 0,
          maker: !taker,
        });
        break;
      }
      case "protectedopened":
        if (mine("user", "user"))
          out.push({ k: "protected", perp: key(d("perpMarket", "perp_market")), outcome: key(d("outcomeMarket", "outcome_market")), lots: num(d("perpLots", "perp_lots")), contracts: num(d("contracts", "contracts")) });
        break;
      case "protectionrolled":
        if (mine("user", "user"))
          out.push({
            k: "rolled",
            old: key(d("oldMarket", "old_market")),
            next: key(d("newMarket", "new_market")),
            closed: num(d("closedContracts", "closed_contracts")),
            opened: num(d("openedContracts", "opened_contracts")),
            premium: num(d("premiumE6", "premium_e6")) / USDC,
          });
        break;
      case "rollskipped":
        if (mine("user", "user")) {
          const r = num(d("reason", "reason"));
          out.push({ k: "skipped", old: key(d("oldMarket", "old_market")), next: key(d("newMarket", "new_market")), reason: r === 2 ? 2 : r === 3 ? 3 : 1, est: num(d("estPremiumE6", "est_premium_e6")) / USDC, cap: num(d("maxPremiumE6", "max_premium_e6")) / USDC });
        }
        break;
      case "liquidated":
        if (mine("user", "user")) out.push({ k: "liquidated", asset: num(d("asset", "asset")) === 1 ? 1 : 0, lots: num(d("lots", "lots")), price: num(d("priceE6", "price_e6")) / USDC });
        break;
      case "claimed":
        if (mine("user", "user")) out.push({ k: "claimed", market: key(d("market", "market")), payout: num(d("payoutE6", "payout_e6")) / USDC });
        break;
      case "settled":
        out.push({
          k: "settled",
          market: key(d("market", "market")),
          price: num(d("priceE6", "price_e6")) / USDC,
          publishTime: num(d("publishTime", "publish_time")),
          expiry: num(d("expiryTs", "expiry_ts")),
          // (Market.outcome: 1 YES, 2 NO)
          yes: num(d("outcome", "outcome")) === 1,
          late: Boolean(d("late", "late")),
        });
        break;
      case "orderplaced":
        if (mine("user", "user"))
          out.push({ k: "placed", market: key(d("market", "market")), id: String(num(d("orderId", "order_id"))), buy: num(d("side", "side")) === 0, ticks: num(d("priceTicks", "price_ticks")), lots: num(d("qtyLots", "qty_lots")), expires: num(d("expiresAt", "expires_at")) });
        break;
      case "ordercancelled":
        if (mine("user", "user")) out.push({ k: "cancelled", market: key(d("market", "market")), id: String(num(d("orderId", "order_id"))), left: num(d("remainingLots", "remaining_lots")), byOwner: cancelAsked });
        break;
    }
  }
  return out;
}

/** a transaction response's program instructions, in the form the history keeps (and the fixtures hold) */
export function programIxs(keys: { get(i: number): { toBase58(): string } | undefined }, ixs: readonly { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }[]): RawIx[] {
  const out: RawIx[] = [];
  for (const ix of ixs) {
    const program = keys.get(ix.programIdIndex)?.toBase58();
    if (program !== PROGRAM) continue;
    out.push({ program, accounts: ix.accountKeyIndexes.map((i) => keys.get(i)?.toBase58() ?? ""), data: utils.bytes.bs58.encode(ix.data) });
  }
  return out;
}
