/**
 * Cluster guard. The bots only ever run on devnet or a local validator; this refuses
 * mainnet-beta (and testnet) by genesis hash, so a mistyped RPC URL cannot spend real money.
 */
import { Connection, Keypair } from '@solana/web3.js';
import { existsSync, readFileSync } from 'node:fs';
import { registerSecret } from './log.ts';
import { sponsoredFeedAddress } from './sponsored.ts';
import { configPda } from '../chain/layout.ts';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type BotRole = 'keeper' | 'mm';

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

/**
 * Optional separate RPC for SENDING transactions (Helius, PM decision 2 Dec 2026): reads and
 * confirmations stay on SOLANA_RPC_URL (public, no credits); sends go here. The URL contains an
 * API key: it is read from SOLANA_SEND_RPC_URL or ~/.config/abhaya/helius-devnet-rpc-url, never
 * logged (registered as a secret), never committed.
 */
export function sendRpcUrl(): string | undefined {
  const env = process.env.SOLANA_SEND_RPC_URL?.trim();
  const file = process.env.SOLANA_SEND_RPC_URL_FILE ?? join(homedir(), '.config', 'abhaya', 'helius-devnet-rpc-url');
  const url = env || (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  if (!url || process.env.NO_SEND_RPC === '1') return undefined;
  registerSecret(url);
  return url;
}

/**
 * A read that the public RPC refuses with 429 is sent once more to the send RPC (Helius, 1 credit)
 * instead of web3.js backing off for up to 7.5 s (3 Dec: settlements landed 50 s late at 05:30Z,
 * and an MM tick skipped books, on public-RPC 429s). A quiet public RPC costs nothing extra.
 */
/**
 * Which 429'd reads may be retried on Helius (PM cut (a), 3 Dec): critical reads, i.e. those that
 * touch the Pyth price feeds or the program Config (MM pricing, settlement, liquidation pricing),
 * under a generous per-minute cap; other point reads under a small cap; never program scans or
 * history calls (getProgramAccounts costs 10 credits; boundary discovery has its own path).
 */
export const NO_FALLBACK_METHODS: ReadonlySet<string> = new Set(['getProgramAccounts', 'getSignaturesForAddress', 'getTransaction', 'getParsedTokenAccountsByOwner', 'getTokenAccountsByOwner']);
export interface FallbackPolicy {
  critical: readonly string[];
  capPerMin: number;
  criticalCapPerMin: number;
}
export function fallbackKind(method: string | undefined, body: string, p: FallbackPolicy, used: { normal: number; critical: number }): 'critical' | 'normal' | null {
  if (!method || NO_FALLBACK_METHODS.has(method)) return null;
  // Batched reads are critical too (4 Dec 06:11Z): one getMultipleAccounts (1 credit, up to 100
  // accounts) keeps the MM's view fresh; refused, it turned into ~110 single reads per tick.
  // The blockhash too (4 Dec 06:21:46Z: 32 sends failed on 'failed to get recent blockhash'); it is cached 20 s.
  if (method === 'getMultipleAccounts' || method === 'getLatestBlockhash' || p.critical.some((a) => body.includes(a))) return used.critical < p.criticalCapPerMin ? 'critical' : null;
  return used.normal < p.capPerMin ? 'normal' : null;
}

export function fallbackOn429(fallbackUrl: string, onFallback: (method?: string) => void, f: typeof fetch = fetch, policy?: FallbackPolicy, nowMs: () => number = Date.now): typeof fetch {
  const used = { normal: 0, critical: 0, minute: 0 };
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const r = await f(input, init);
    if (r.status !== 429) return r;
    const body = typeof init?.body === 'string' ? init.body : '';
    let method: string | undefined;
    try {
      method = body ? (JSON.parse(body) as { method?: string }).method : undefined;
    } catch {
      method = undefined;
    }
    if (policy) {
      const minute = Math.floor(nowMs() / 60_000);
      if (minute !== used.minute) Object.assign(used, { normal: 0, critical: 0, minute });
      const kind = fallbackKind(method, body, policy, used);
      if (!kind) return r; // web3.js backs off and retries on the public RPC
      used[kind]++;
    }
    onFallback(method);
    return f(fallbackUrl, init);
  }) as typeof fetch;
}

/** Helius credits per call (getProgramAccounts 10, standard calls 1). */
export const HELIUS_CREDITS: Readonly<Record<string, number>> = { getProgramAccounts: 10 };
let fallbacks = 0;
const byMethod = new Map<string, number>();
function countFallback(method?: string): void {
  const m = method ?? '?';
  byMethod.set(m, (byMethod.get(m) ?? 0) + 1);
  if (fallbacks++ === 0) {
    // one line a minute while it happens, with the methods and the Helius credits they cost
    setTimeout(() => {
      const n = fallbacks;
      const methods = Object.fromEntries(byMethod);
      const credits = [...byMethod].reduce((s, [k, v]) => s + v * (HELIUS_CREDITS[k] ?? 1), 0);
      fallbacks = 0;
      byMethod.clear();
      process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), svc: process.env.SVC_NAME ?? 'bots', level: 'info', msg: 'read RPC 429s served by the send RPC (last minute)', count: n, credits, methods })}\n`);
    }, 60_000).unref?.();
  }
}

/**
 * failFastReads (the MM, PM 4 Dec): a read the public RPC refuses with 429 and the fallback policy
 * declines throws at once instead of web3.js backing off (500 ms + 1 + 2 + 4 s): after cut (a) one MM
 * tick took 213 s that way. The MM falls back to its last inventory and skips the book for the tick.
 */
export async function connectGuarded(url = rpcUrl(), opts: { failFastReads?: boolean } = {}): Promise<{ conn: Connection; cluster: 'devnet' | 'localnet'; sendConn?: Connection }> {
  let conn = new Connection(url, 'confirmed');
  const hash = await conn.getGenesisHash();
  const cluster = classifyGenesis(hash, url);
  if (cluster === 'forbidden') throw new Error(`refusing to run: ${url} has genesis ${hash}, which is not devnet or a local validator`);
  if (cluster !== 'devnet') return { conn, cluster };
  const s = sendRpcUrl();
  if (!s) return { conn, cluster };
  const sendConn = new Connection(s, 'confirmed');
  const sendHash = await sendConn.getGenesisHash();
  if (sendHash !== hash) throw new Error('refusing to run: the send RPC is not on the same cluster as SOLANA_RPC_URL (URL not shown: it holds an API key)');
  // services only (under the supervisor): one-off scripts keep the plain public reads
  if (process.env.SVC_NAME && process.env.NO_READ_FALLBACK !== '1') {
    const policy: FallbackPolicy = {
      critical: [sponsoredFeedAddress('SOL').toBase58(), sponsoredFeedAddress('BTC').toBase58(), configPda().toBase58()],
      capPerMin: Number(process.env.READ_FALLBACK_PER_MIN ?? 4),
      criticalCapPerMin: Number(process.env.READ_FALLBACK_CRITICAL_PER_MIN ?? 20),
    };
    conn = new Connection(url, { commitment: 'confirmed', fetch: fallbackOn429(s, countFallback, fetch, policy), ...(opts.failFastReads ? { disableRetryOnRateLimit: true } : {}) });
  }
  return { conn, cluster, sendConn };
}

export function loadKeypair(path: string): Keypair {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}
