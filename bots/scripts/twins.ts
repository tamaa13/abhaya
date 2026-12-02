/**
 * "Twins" run on a real cluster (devnet or localnet), REAL prices only (never touches the oracle):
 *   A = perp only, withdrawn down to just above its initial margin
 *   B = the same perp + protection, same net cash as A
 * The keeper liquidates whichever account the market makes liquidatable. This script only opens,
 * withdraws and observes.
 *
 *   node scripts/twins.ts setup <tag>                       keys devnet-twin-<tag>-{a,b}, SOL for fees from the MM key
 *   node scripts/twins.ts open <tag> a <usdc> <perpLots> [--asset BTC] [--short]
 *   node scripts/twins.ts open <tag> b <usdc> <perpLots> <outcomeMarket> <contracts> [--short]
 *   node scripts/twins.ts protect <tag> <a|b> <outcomeMarket> <contracts>
 *   node scripts/twins.ts withdraw <tag> <a|b> <usdc>
 *   node scripts/twins.ts health <tag[,tag...]> [--log file.jsonl] [--every 60]
 */
import { svcStarted, svcState } from '../src/lib/svcState.ts';
import { appendFileSync } from 'node:fs';
import { AnchorProvider, BN, Program, Wallet } from '@anchor-lang/core';
import { ComputeBudgetProgram, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { signAndSendIdempotent } from '../src/lib/send.ts';
import { DEFAULT_MARGIN_PARAMS, margin } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import idlJson from '../src/chain/idl/abhaya.json' with { type: 'json' };
import type { Abhaya } from '../src/chain/idl/abhaya.ts';
import { anchorEngine } from '../src/chain/anchor.ts';
import { configPda, decodeUserAccount, fromE6, userPda, vaultPda } from '../src/chain/layout.ts';
import { decodeAccount } from '../src/chain/zc.ts';
import { accountHealth } from '../src/keeper/risk.ts';
import { connectGuarded, keyPath, loadKeypair } from '../src/lib/cluster.ts';
import { readPriceUpdate } from '../src/lib/sponsored.ts';
import { localKey } from './localnet/common.ts';
import { trade } from './localnet/trade.ts';

const [cmd, tagArg, ...rest] = process.argv.slice(2);
if (!cmd || !tagArg) throw new Error('usage: twins.ts <setup|open|withdraw|protect|health> <tag> ...');
const { conn, cluster } = await connectGuarded();
const tags = tagArg.split(',');
const tag = tags[0]!;
const keyFor = (t: string, w: string) => localKey(`${cluster}-twin-${t}-${w}`);
const A = keyFor(tag, 'a');
const B = keyFor(tag, 'b');
const pick = (w: string | undefined) => (w === 'a' ? A : w === 'b' ? B : (() => { throw new Error('twin must be a or b'); })());

if (cmd === 'setup') {
  const funder = loadKeypair(keyPath('mm'));
  for (const k of [A, B]) {
    const bal = await conn.getBalance(k.publicKey);
    if (bal < 0.015 * LAMPORTS_PER_SOL) {
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: k.publicKey, lamports: Math.round(0.03 * LAMPORTS_PER_SOL) - bal }));
      console.log('fund', k.publicKey.toBase58(), await signAndSendIdempotent(tx, [funder], conn));
    }
    console.log(`${k === A ? 'A' : 'B'} owner ${k.publicKey.toBase58()} user ${userPda(k.publicKey, 0).toBase58()}`);
  }
} else if (cmd === 'open') {
  const flags = rest.filter((x) => x.startsWith('--'));
  const pos = rest.filter((x, i) => !x.startsWith('--') && !(i > 0 && rest[i - 1] === '--asset'));
  const [who, usdc, lots, outcome, contracts] = pos;
  // Idempotency: a 429 during confirmation can hide a transaction that DID land; a blind retry
  // then doubles the position (it happened on btc1s B). Refuse if a perp is already open.
  const existing = await conn.getAccountInfo(userPda(pick(who).publicKey, 0));
  if (existing && decodeUserAccount(existing.data).perps.some((p) => p.baseLots !== 0n) && !flags.includes('--force')) {
    throw new Error('this twin already has a perp position: not opening again (use --force to override)');
  }
  const r = await trade(conn, pick(who), {
    usdc: Number(usdc),
    perpLots: BigInt(lots!),
    short: flags.includes('--short'),
    ...(rest.includes('--asset') ? { asset: rest[rest.indexOf('--asset') + 1] as 'SOL' | 'BTC' } : {}),
    ...(outcome ? { outcome: { market: new PublicKey(outcome), contracts: BigInt(contracts ?? '0') } } : {}),
  });
  console.log(JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
} else if (cmd === 'reduce') {
  // IOC reduce-only order on the twin's perp, for `lots` (e.g. to undo a doubled fill).
  const [who, lots] = rest;
  const owner = pick(who);
  const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(owner), { commitment: 'confirmed' }));
  const config = configPda();
  const user = userPda(owner.publicKey, 0);
  const cfg = decodeAccount<Record<string, unknown>>('Config', (await conn.getAccountInfo(config))!.data);
  const u = decodeUserAccount((await conn.getAccountInfo(user))!.data);
  const p = u.perps.find((x) => x.baseLots !== 0n);
  if (!p) throw new Error('no perp position');
  const A_ = cfg.assets as Array<Record<string, unknown>>;
  const mk = A_[p.assetId]!.perp_market as PublicKey;
  const m = decodeAccount<Record<string, unknown>>('Market', (await conn.getAccountInfo(mk))!.data);
  const buying = p.baseLots < 0n;
  const book = (m[buying ? 'asks' : 'bids'] as Array<Record<string, unknown>>).slice(0, m[buying ? 'ask_count' : 'bid_count'] as number);
  if (!book.length) throw new Error('no liquidity');
  const best = book[0]!.price_ticks as bigint;
  const limit = buying ? (best * 1003n) / 1000n : (best * 997n) / 1000n;
  const remaining = [
    ...u.legs.map((l) => ({ pubkey: l.market, isSigner: false, isWritable: false })),
    { pubkey: A_[p.assetId]!.oracle as PublicKey, isSigner: false, isWritable: false },
    ...[...new Map(book.map((x) => [(x.user as PublicKey).toBase58(), x.user as PublicKey])).values()].map((pk) => ({ pubkey: pk, isSigner: false, isWritable: true })),
  ];
  const ix = await program.methods
    .placeOrder({ side: buying ? 0 : 1, priceTicks: new BN(limit.toString()), qtyLots: new BN(lots!), orderType: 1, clientOrderId: new BN(4), reduceOnly: true })
    .accountsPartial({ owner: owner.publicKey, config, user, market: mk })
    .remainingAccounts(remaining)
    .instruction();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 }), ix);
  tx.feePayer = owner.publicKey;
  console.log('reduce', lots, await signAndSendIdempotent(tx, [owner], conn));
} else if (cmd === 'protect') {
  // Add protection to an open account: IOC buy YES on an outcome book (outcome only, no perp).
  const [who, market, contracts] = rest;
  const owner = pick(who);
  const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(owner), { commitment: 'confirmed' }));
  const config = configPda();
  const user = userPda(owner.publicKey, 0);
  const cfg = decodeAccount<Record<string, unknown>>('Config', (await conn.getAccountInfo(config))!.data);
  const mk = new PublicKey(market!);
  const m = decodeAccount<Record<string, unknown>>('Market', (await conn.getAccountInfo(mk))!.data);
  const asks = (m.asks as Array<Record<string, unknown>>).slice(0, m.ask_count as number);
  if (!asks.length) throw new Error('no asks on that outcome book');
  const u = decodeUserAccount((await conn.getAccountInfo(user))!.data);
  const assets = new Set<number>([m.asset as number, ...u.legs.map((l) => l.assetId), ...u.perps.filter((p) => p.baseLots !== 0n).map((p) => p.assetId)]);
  const A_ = cfg.assets as Array<Record<string, unknown>>;
  const remaining = [
    ...u.legs.map((l) => ({ pubkey: l.market, isSigner: false, isWritable: false })),
    ...[...assets].map((a) => ({ pubkey: A_[a]!.oracle as PublicKey, isSigner: false, isWritable: false })),
    ...[...assets].map((a) => ({ pubkey: A_[a]!.perp_market as PublicKey, isSigner: false, isWritable: false })),
    ...[...new Map(asks.map((x) => [(x.user as PublicKey).toBase58(), x.user as PublicKey])).values()].map((pk) => ({ pubkey: pk, isSigner: false, isWritable: true })),
  ];
  const limit = Math.min(99, Number(asks[0]!.price_ticks) + 2);
  const ix = await program.methods
    .placeOrder({ side: 0, priceTicks: new BN(limit), qtyLots: new BN(contracts!), orderType: 1, clientOrderId: new BN(3), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config, user, market: mk })
    .remainingAccounts(remaining)
    .instruction();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 }), ix);
  tx.feePayer = owner.publicKey;
  console.log('protect', contracts, 'limit ticks', limit, await signAndSendIdempotent(tx, [owner], conn));
} else if (cmd === 'withdraw') {
  const [who, usdc] = rest;
  const owner = pick(who);
  const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(owner), { commitment: 'confirmed' }));
  const config = configPda();
  const user = userPda(owner.publicKey, 0);
  const cfg = decodeAccount<Record<string, unknown>>('Config', (await conn.getAccountInfo(config))!.data);
  const mint = cfg.usdc_mint as PublicKey;
  const ata = PublicKey.findProgramAddressSync(
    [owner.publicKey.toBuffer(), new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA').toBuffer(), mint.toBuffer()],
    new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
  )[0];
  const u = decodeUserAccount((await conn.getAccountInfo(user))!.data);
  const assets = new Set<number>([...u.legs.map((l) => l.assetId), ...u.perps.filter((p) => p.baseLots !== 0n).map((p) => p.assetId)]);
  const remaining = [
    ...u.legs.map((l) => ({ pubkey: l.market, isSigner: false, isWritable: false })),
    ...[...assets].map((a) => ({ pubkey: (cfg.assets as Array<Record<string, unknown>>)[a]!.oracle as PublicKey, isSigner: false, isWritable: false })),
    ...[...assets].map((a) => ({ pubkey: (cfg.assets as Array<Record<string, unknown>>)[a]!.perp_market as PublicKey, isSigner: false, isWritable: false })),
  ];
  const ix = await program.methods
    .withdraw(new BN(Math.round(Number(usdc) * 1e6)))
    .accountsPartial({ owner: owner.publicKey, config, user, ownerUsdc: ata, vault: vaultPda() })
    .remainingAccounts(remaining)
    .instruction();
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ix);
  tx.feePayer = owner.publicKey;
  console.log('withdraw', usdc, await signAndSendIdempotent(tx, [owner], conn));
} else if (cmd === 'health') {
  const logFile = rest.includes('--log') ? rest[rest.indexOf('--log') + 1] : undefined;
  const every = rest.includes('--every') ? Number(rest[rest.indexOf('--every') + 1]) : 0;
  const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
  svcStarted();
  const once = async () => {
    const now = Math.floor(Date.now() / 1000);
    const markets = new Map((await engine.listMarkets()).map((m) => [m.id, m]));
    const spot = {} as Record<Asset, number>;
    const sigma = {} as Record<Asset, number>;
    for (const a of ['SOL', 'BTC'] as const) {
      const pu = await readPriceUpdate(conn, a, new PublicKey(await engine.oracleAccount(a)));
      spot[a] = pu.price;
      sigma[a] = await engine.getSigma(a);
    }
    const accounts = await engine.listAccounts();
    const row: Record<string, unknown> = { ts: new Date(now * 1000).toISOString(), SOL: spot.SOL, BTC: spot.BTC };
    const pairs = tags.flatMap((t) => [[`${t}:A`, keyFor(t, 'a')], [`${t}:B`, keyFor(t, 'b')]] as const);
    for (const [n, k] of pairs) {
      const addr = userPda(k.publicKey, 0).toBase58();
      const a = accounts.find((x) => x.address === addr);
      if (!a) {
        const raw = await conn.getAccountInfo(new PublicKey(addr));
        row[n] = raw ? { perp: 0, collateral: fromE6(decodeUserAccount(raw.data).collateralE6), note: 'no perp (liquidated or not opened)' } : { note: 'no account' };
        continue;
      }
      const h = accountHealth(a, { now, spot, sigma, markets });
      const im = a.perp ? margin({ collateral: a.collateral, locked: a.locked ?? 0, perpSize: a.perp.size, perpEntry: a.perp.entry, outcomes: [] }, spot[a.perp.asset], DEFAULT_MARGIN_PARAMS[a.perp.asset]).initialMargin : 0;
      row[n] = { perp: a.perp?.size, entry: a.perp?.entry, legs: a.outcomes.map((o) => o.yes - o.no), collateral: a.collateral, eMaint: h?.equity, mm: h?.maintenance, ratio: h && h.maintenance > 0 ? h.equity / h.maintenance : null, imPerpOnly: im };
    }
    console.log(JSON.stringify(row));
    if (logFile) appendFileSync(logFile, JSON.stringify(row) + '\n');
    svcState({ lastRowAt: now });
  };
  await once();
  while (every > 0) {
    await new Promise((r) => setTimeout(r, every * 1000));
    await once().catch((e) => console.error('health failed', e instanceof Error ? e.message : e));
  }
} else throw new Error(`unknown command ${cmd}`);
