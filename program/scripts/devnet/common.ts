// Shared helpers for devnet scripts. Never prints secret keys.
import { AnchorProvider, Program, Wallet, BN } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import idl from "../../client/src/idl/abhaya.json" with { type: "json" };

export const RPC = process.env.ABHAYA_RPC ?? "https://api.devnet.solana.com";
export const PROGRAM_ID = new PublicKey("VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK");
export const PYTH_SOL = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
export const PYTH_BTC = new PublicKey("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo");
export const SOL_FEED = Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex");
export const BTC_FEED = Buffer.from("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", "hex");
export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

export function setup() {
  const walletPath = process.env.ABHAYA_WALLET ?? `${process.env.HOME}/.config/solana/abhaya-devnet.json`;
  const admin = loadKeypair(walletPath);
  const connection = new Connection(RPC, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(admin), { commitment: "confirmed" });
  const program = new Program(idl as any, provider);
  return { admin, connection, provider, program };
}

const enc = (s: string) => Buffer.from(s);
export const pda = (seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
export const configPda = () => pda([enc("config")]);
export const mintPda = () => pda([enc("usdc_mint")]);
export const vaultPda = () => pda([enc("vault")]);
export const insurancePda = () => pda([enc("insurance")]);
export const userPda = (owner: PublicKey, sub = 0) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(sub);
  return pda([enc("user"), owner.toBuffer(), b]);
};
export const marketPda = (asset: number, side: number, strike: bigint, expiry: bigint) => {
  const s = Buffer.alloc(8);
  s.writeBigUInt64LE(strike);
  const e = Buffer.alloc(8);
  e.writeBigInt64LE(expiry);
  return pda([enc("market"), Buffer.from([asset]), Buffer.from([side]), s, e]);
};
export const ata = (owner: PublicKey) =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mintPda().toBuffer()], ATA_PROGRAM)[0];

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

/** Append a proof entry to deployments/devnet.json. */
export function record(step: string, sig: string, extra: Record<string, unknown> = {}) {
  const path = process.env.ABHAYA_RECORD ?? new URL("../../deployments/devnet.json", import.meta.url).pathname;
  const d = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { program: PROGRAM_ID.toBase58(), cluster: "devnet", steps: [] };
  d.steps.push({ step, sig, explorer: explorer(sig), at: new Date().toISOString(), ...extra });
  writeFileSync(path, JSON.stringify(d, null, 2) + "\n");
  console.log(`${step}: ${explorer(sig)}`);
}

export { BN };
