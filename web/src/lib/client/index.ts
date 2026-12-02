"use client";
// Which client the pages use, and the two hooks they read through. Switching to devnet is this one setting:
//   NEXT_PUBLIC_ABHAYA_CLIENT=devnet   the program, through ./chain.ts
//   (anything else)                    the browser mock, ./mock.ts

import { useMemo, useSyncExternalStore } from "react";
import { useNow } from "@/lib/now";
import { usePrices } from "@/lib/prices/store";
import { mockVenue } from "@/lib/venue/mock";
import { useSigma } from "@/lib/venue/sigma";
import { mockClient } from "./mock";
import { EMPTY_ACCOUNT, type AbhayaClient, type AccountState, type Venue } from "./types";

export const CLIENT_MODE: "mock" | "devnet" = process.env.NEXT_PUBLIC_ABHAYA_CLIENT === "devnet" ? "devnet" : "mock";

/** the client in force. (The devnet client is not wired to a wallet yet: ./chain.ts says what exists.) */
export const client: AbhayaClient = mockClient;

const emptyAccount = () => EMPTY_ACCOUNT;
export const useAccount = (): AccountState => useSyncExternalStore(client.subscribe, client.account, emptyAccount);

/** the venue, rebuilt when a price, σ or the second changes */
export function useVenue(): Venue {
  const prices = usePrices();
  const sigma = useSigma();
  const now = useNow();
  const sol = prices.SOL?.price ?? null;
  const btc = prices.BTC?.price ?? null;
  const sec = Math.floor(now / 1000);
  return useMemo(() => mockVenue({ SOL: sol, BTC: btc }, sigma, sec), [sol, btc, sigma, sec]);
}

export * from "./types";
export { summarize, protectionOf, protectiveSide, type Summary } from "./view";
