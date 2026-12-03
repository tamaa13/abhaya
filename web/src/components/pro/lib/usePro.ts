"use client";
// Pro's extra chain state, read through one hook. The devnet module (./proChain) pulls in the Solana libraries, so it
// is only loaded in the devnet build, the same way lib/client loads its chain client; the mock build gets an empty
// state and Pro shows what needs devnet as such.

import { useSyncExternalStore } from "react";
import type { ProState } from "./proChain";

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const pro: typeof import("./proChain") | null = process.env.NEXT_PUBLIC_ABHAYA_CLIENT === "devnet" ? (require("./proChain") as typeof import("./proChain")) : null;

export const EMPTY_PRO: ProState = { ready: false, owner: null, orders: [], fills: { SOL: [], BTC: [] }, funding: { SOL: [], BTC: [] }, units: {}, owedNow: {}, lastFunding: {}, scanned: { SOL: 0, BTC: 0 }, error: null };
const empty = () => EMPTY_PRO;
const noop = () => () => {};

export function usePro(): ProState {
  return useSyncExternalStore(pro ? pro.subscribePro : noop, pro ? pro.proState : empty, empty);
}
