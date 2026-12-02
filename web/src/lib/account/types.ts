// The shape the pages read and the actions they call. Today a browser mock implements it (lib/account/mock.ts); the
// program's TS client will implement the same interface, so no page changes when it lands.

import type { Asset } from "@/lib/engine/params";
import type { OutcomeKind } from "@/lib/engine/model";
import type { Side } from "@/lib/engine/margin";

export type Position = {
  asset: Asset;
  side: Side;
  size: number;
  entry: number;
  openedAt: number;
  /** where this position would be liquidated with no protection, fixed when it was opened or last changed */
  bareLiquidation: number | null;
  /** when protection first kept it open past that price */
  savedAt?: number;
};

export type Protection = {
  id: string;
  asset: Asset;
  kind: OutcomeKind;
  strike: number;
  expiry: number;
  /** the term bought (a day, a week, or ten minutes in demo mode): what auto-roll buys again */
  term: number;
  contracts: number;
  cost: number;
  autoRoll: boolean;
};

export type Prediction = {
  id: string;
  asset: Asset;
  strike: number;
  expiry: number;
  /** yes: the price ends above the strike */
  pick: "yes" | "no";
  contracts: number;
  /** USDC paid per contract */
  paid: number;
};

export type EventKind = "faucet" | "open" | "close" | "protect" | "paid" | "expired" | "rolled" | "saved" | "liquidated" | "predict" | "won" | "lost";

export type AccountEvent = {
  id: string;
  at: number;
  kind: EventKind;
  /** one plain sentence */
  text: string;
  /** a transaction signature, when there is one ("mock:…" from the mock) */
  sig?: string;
};

export type Account = {
  /** USDC in the margin account */
  usdc: number;
  positions: Partial<Record<Asset, Position>>;
  protections: Protection[];
  predictions: Prediction[];
  events: AccountEvent[];
};

export type OpenOrder = {
  asset: Asset;
  side: Side;
  notional: number;
  leverage: number;
  protect: { strike: number; expiry: number; term: number; contracts: number; autoRoll: boolean } | null;
};

export type Receipt = { sig: string; text: string };
