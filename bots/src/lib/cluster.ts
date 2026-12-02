/**
 * Cluster guard. The bots only ever run on devnet or a local validator; this refuses
 * mainnet-beta (and testnet) by genesis hash, so a mistyped RPC URL cannot spend real money.
 */
import { Connection, Keypair } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type BotRole = 'keeper' | 'mm' | 'replay';

/** Keys live outside the repo: ~/.config/abhaya/bots/<role>.json (0600), or ABHAYA_KEYS_DIR. */
export function keysDir(): string {
  return process.env.ABHAYA_KEYS_DIR ?? join(homedir(), '.config', 'abhaya', 'bots');
}
export function keyPath(role: BotRole): string {
  return process.env[`${role.toUpperCase()}_KEYPAIR`] ?? join(keysDir(), `${role}.json`);
}

export const GENESIS = {
  mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
  devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  testnet: '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY',
} as const;

export function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';
}

export function classifyGenesis(hash: string, url: string): 'devnet' | 'localnet' | 'forbidden' {
  if (hash === GENESIS.devnet) return 'devnet';
  if (hash === GENESIS.mainnet || hash === GENESIS.testnet) return 'forbidden';
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' ? 'localnet' : 'forbidden';
}

export async function connectGuarded(url = rpcUrl()): Promise<{ conn: Connection; cluster: 'devnet' | 'localnet' }> {
  const conn = new Connection(url, 'confirmed');
  const hash = await conn.getGenesisHash();
  const cluster = classifyGenesis(hash, url);
  if (cluster === 'forbidden') throw new Error(`refusing to run: ${url} has genesis ${hash}, which is not devnet or a local validator`);
  return { conn, cluster };
}

export function loadKeypair(path: string): Keypair {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}
