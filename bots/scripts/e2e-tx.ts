/**
 * Read-only: the program events of one transaction (Fill, ProtectedOpened, Liquidated, …), for E2E checks.
 *   node scripts/e2e-tx.ts <signature>
 */
import { BorshCoder, BN, EventParser } from '@anchor-lang/core';
import { Connection, PublicKey } from '@solana/web3.js';
import { idlJson } from '../src/chain/idl/select.ts';
const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const tx = await conn.getTransaction(process.argv[2]!, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
const parser = new EventParser(new PublicKey('VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK'), new BorshCoder(idlJson as never));
const fmt = (v: unknown): unknown => (v instanceof PublicKey ? v.toBase58().slice(0, 8) : BN.isBN(v) ? (v as BN).toString() : Array.isArray(v) ? v.map(fmt) : v);
console.log('err', JSON.stringify(tx?.meta?.err), 'cu', tx?.meta?.computeUnitsConsumed);
for (const ev of parser.parseLogs(tx?.meta?.logMessages ?? [])) console.log(ev.name, JSON.stringify(Object.fromEntries(Object.entries(ev.data as Record<string, unknown>).map(([k, v]) => [k, fmt(v)]))));
