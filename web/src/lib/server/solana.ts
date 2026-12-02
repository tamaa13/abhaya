import "server-only";
// Server-side Solana access: the RPC endpoint (its URL may carry an API key, so it never reaches the browser) and the
// relay's fee-payer keypair (read from a file outside the repo; never logged, never returned).

import { readFileSync } from "node:fs";
import { Connection, Keypair } from "@solana/web3.js";

export const rpcUrl = () => process.env.ABHAYA_RPC_URL || "https://api.devnet.solana.com";

let conn: Connection | null = null;
export const connection = () => (conn ??= new Connection(rpcUrl(), "confirmed"));

let payer: Keypair | null | undefined;
/** the relay's keypair, or null when ABHAYA_FEE_PAYER_PATH is not set or unreadable (the relay then answers 503) */
export function feePayer(): Keypair | null {
  if (payer !== undefined) return payer;
  try {
    const path = process.env.ABHAYA_FEE_PAYER_PATH;
    payer = path ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[])) : null;
  } catch {
    payer = null;
  }
  return payer;
}

/** a small fixed-window limiter per key (an IP, an owner). In memory: one server process, a devnet demo. */
const windows = new Map<string, { at: number; n: number }>();
export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const w = windows.get(key);
  if (!w || now - w.at > windowMs) {
    windows.set(key, { at: now, n: 1 });
    if (windows.size > 5000) for (const [k, v] of windows) if (now - v.at > windowMs) windows.delete(k);
    return true;
  }
  w.n += 1;
  return w.n <= max;
}

export const clientKey = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
