import "server-only";
// Server-side Solana access: the RPC endpoint (its URL may carry an API key, so it never reaches the browser) and the
// relay's fee-payer keypair (from a file outside the repo, or on a host without files from an environment variable:
// lib/server/payer.ts; never logged, never returned).

import { readFileSync } from "node:fs";
import { Connection, type Keypair } from "@solana/web3.js";
import { feePayerFrom } from "./payer";

export const rpcUrl = () => process.env.ABHAYA_RPC_URL || "https://api.devnet.solana.com";

let conn: Connection | null = null;
export const connection = () => (conn ??= new Connection(rpcUrl(), "confirmed"));

let payer: Keypair | null | undefined;
/**
 * The relay's keypair: the file named by ABHAYA_FEE_PAYER_PATH, or when that is not set the keypair in
 * ABHAYA_FEE_PAYER_SECRET (a JSON array of its 64 bytes). null when neither is set or what is there is not a keypair
 * (the relay then answers 503). Looked up once per process. What is logged on a failure is the reason only.
 */
export function feePayer(): Keypair | null {
  if (payer !== undefined) return payer;
  const r = feePayerFrom({ ABHAYA_FEE_PAYER_PATH: process.env.ABHAYA_FEE_PAYER_PATH, ABHAYA_FEE_PAYER_SECRET: process.env.ABHAYA_FEE_PAYER_SECRET }, (path) => readFileSync(path, "utf8"));
  if (r.problem) console.warn(`[relay] no fee payer: ${r.problem}`);
  payer = r.keypair;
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
