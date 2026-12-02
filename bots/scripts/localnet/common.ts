/** Shared helpers for the LOCALNET-only scripts. */
import { join } from 'node:path';
import { existsSync, writeFileSync } from 'node:fs';
import { Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';
import type { Connection, PublicKey } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { keysDir, loadKeypair } from '../../src/lib/cluster.ts';

/** Deterministic address for the localnet crash price account of an asset. */
export function crashOracleAddress(asset: Asset): PublicKey {
  return Keypair.fromSeed(Buffer.from(`abhaya-localnet-crash-oracle-${asset}`.padEnd(32, '.').slice(0, 32))).publicKey;
}

/** A localnet-only keypair in the keys dir (created on first use). */
export function localKey(name: string): Keypair {
  const p = join(keysDir(), `${name}.json`);
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return loadKeypair(p);
}

export async function airdrop(conn: Connection, k: Keypair, sol: number): Promise<void> {
  if ((await conn.getBalance(k.publicKey)) >= sol * LAMPORTS_PER_SOL * 0.5) return;
  const sig = await conn.requestAirdrop(k.publicKey, sol * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, 'confirmed');
}
