// The Abhaya program as web/ needs it: the IDL (imported from program/client, the source of truth), and the few
// PDA seeds, enum codes and unit rules of program/INTERFACE.md v0.1 that are not in the IDL. No signing, no network.
// program/client/src/index.ts holds the same seeds and codes; program.test.ts fails if the two drift apart.

import { PublicKey } from "@solana/web3.js";
import type { Abhaya } from "@abhaya/program/idl";
import idlJson from "@abhaya/program/idl.json" with { type: "json" };
import type { Asset } from "@/lib/engine/params";

export type { Abhaya };
export const IDL = idlJson as unknown as Abhaya;
export const PROGRAM_ID = new PublicKey(idlJson.address);

export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const COMPUTE_BUDGET_PROGRAM = new PublicKey("ComputeBudget111111111111111111111111111111");

// ── codes (u8 on-chain) ─────────────────────────────────────────────────────────────────────────────────────────────
export const ASSET_ID: Readonly<Record<Asset, number>> = { SOL: 0, BTC: 1 };
export const ASSET_OF: readonly Asset[] = ["SOL", "BTC"];
export const SIDE = { perp: 0, above: 1, below: 2 } as const;
/** Market.series by code */
export const SERIES = ["perp", "predict-hourly", "protect-daily", "protect-weekly", "demo-10m"] as const;
export const STATUS = { active: 0, paused: 1, settled: 2 } as const;
export const ORDER_SIDE = { bid: 0, ask: 1 } as const;
export const ORDER_TYPE = { limit: 0, ioc: 1, postOnly: 2 } as const;

// ── units ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export const USDC = 1_000_000;
/** outcome books: tick 0.01 USDC, prices 1..=99 ticks in YES terms, 1 lot = 1 contract */
export const OUTCOME_TICK = 0.01;
export const OUTCOME_MAX_TICKS = 99;
export const USER_ACCOUNT_SIZE = 1024;
export const MARKET_SIZE = 8 + 216 + 64 * 2 * 64;
/** the Market account's header: everything before the book */
export const MARKET_HEADER_SIZE = 8 + 216;

// ── PDAs (INTERFACE.md §2) ──────────────────────────────────────────────────────────────────────────────────────────
const enc = (s: string) => new TextEncoder().encode(s);
const u16le = (n: number) => {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
};
const u64le = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};
const i64le = (n: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, n, true);
  return b;
};
const pda = (seeds: Uint8Array[], program = PROGRAM_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];

export const configPda = () => pda([enc("config")]);
export const usdcMintPda = () => pda([enc("usdc_mint")]);
export const vaultPda = () => pda([enc("vault")]);
/** the margin account. Users trade from sub-account 0: the perp and its protection must share one. */
export const userPda = (owner: PublicKey, subId = 0) => pda([enc("user"), owner.toBytes(), u16le(subId)]);
/** a market. Perp: side 0, strike 0, expiry 0. */
export const marketPda = (asset: number, side: number, strikeE6: bigint, expiryTs: bigint) => pda([enc("market"), Uint8Array.of(asset), Uint8Array.of(side), u64le(strikeE6), i64le(expiryTs)]);
export const perpMarketPda = (asset: number) => marketPda(asset, SIDE.perp, 0n, 0n);
/** the owner's token account for the mock USDC (the faucet creates it) */
export const usdcAccountOf = (owner: PublicKey) => PublicKey.findProgramAddressSync([owner.toBytes(), TOKEN_PROGRAM.toBytes(), usdcMintPda().toBytes()], ATA_PROGRAM)[0];

// ── instructions by discriminator (for the relay's allowlist and for reading errors) ─────────────────────────────────
type IdlIx = { name: string; discriminator: number[]; accounts: { name: string; signer?: boolean; writable?: boolean }[] };
export const INSTRUCTIONS: readonly IdlIx[] = idlJson.instructions as IdlIx[];
const hex = (b: ArrayLike<number>) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const BY_DISCRIMINATOR = new Map(INSTRUCTIONS.map((ix) => [hex(ix.discriminator), ix]));
/** which instruction this data starts with, or undefined */
export const instructionOf = (data: Uint8Array) => (data.length >= 8 ? BY_DISCRIMINATOR.get(hex(data.subarray(0, 8))) : undefined);

type IdlError = { code: number; name: string; msg?: string };
export const ERRORS: readonly IdlError[] = idlJson.errors as IdlError[];
export const errorByCode = (code: number) => ERRORS.find((e) => e.code === code);
