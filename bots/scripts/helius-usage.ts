/**
 * Helius credits used by the bots over a window (PM, 4 Dec: the free plan must last through 31 Dec).
 *   node scripts/helius-usage.ts <fromISO> <toISO>
 * Sends: transactions signed by the keeper and MM keys (1 credit each), counted on chain.
 * Reads: the services' per-minute "read RPC 429s served by the send RPC" log lines (credits field;
 * getProgramAccounts 10, others 1) plus listing-boundary scans sent via the send RPC (10 each).
 * Not included: the web's /api/rpc and /api/relay (same key; ab-web logs them as "rpc-call").
 */
import { Connection, Keypair } from '@solana/web3.js';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sendRpcUrl } from '../src/lib/cluster.ts';

const [fromIso, toIso] = process.argv.slice(2);
if (!fromIso || !toIso) throw new Error('usage: helius-usage.ts <fromISO> <toISO>');
const from = Date.parse(fromIso) / 1000, to = Date.parse(toIso) / 1000, hours = (to - from) / 3600;
const conn = new Connection(sendRpcUrl() ?? process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const pk = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), '.config/abhaya/bots', `${n}.json`), 'utf8')))).publicKey;
const sends: Record<string, number> = {};
for (const name of ['keeper', 'mm']) {
  let before: string | undefined, n = 0;
  for (;;) {
    const page = await conn.getSignaturesForAddress(pk(name), { limit: 1000, ...(before ? { before } : {}) });
    if (!page.length) break;
    for (const s of page) if ((s.blockTime ?? 0) >= from && (s.blockTime ?? 0) < to) n++;
    before = page.at(-1)!.signature;
    if ((page.at(-1)!.blockTime ?? 0) < from) break;
  }
  sends[name] = n;
}
const logs = join(import.meta.dirname, '..', 'logs');
let fallback = 0, boundary = 0;
for (const f of readdirSync(logs).filter((x) => x.endsWith('.log'))) {
  for (const l of readFileSync(join(logs, f), 'utf8').split('\n')) {
    if (!l.includes('"ts":"')) continue;
    const ts = Date.parse(l.slice(l.indexOf('"ts":"') + 6, l.indexOf('"ts":"') + 30).split('"')[0]!) / 1000;
    if (!(ts >= from && ts < to)) continue;
    if (l.includes('read RPC 429s served by the send RPC')) { const d = JSON.parse(l); fallback += d.credits ?? d.count ?? 0; }
    if (l.includes('at a listing boundary: one scan via the send RPC')) boundary += 10;
  }
}
const total = sends.keeper! + sends.mm! + fallback + boundary;
const perDay = (x: number) => Math.round((x / hours) * 24);
console.log(JSON.stringify({ window: [fromIso, toIso], hours: +hours.toFixed(2), sendsKeeper: sends.keeper, sendsMm: sends.mm, fallbackCredits: fallback, boundaryScanCredits: boundary, creditsPerDay: perDay(total), parts: { mmSends: perDay(sends.mm!), keeperSends: perDay(sends.keeper!), fallback: perDay(fallback), boundary: perDay(boundary) } }));
