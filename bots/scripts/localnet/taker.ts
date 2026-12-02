/**
 * LOCALNET ONLY: a test user opens a protected long in ONE transaction (place_protected:
 * outcome leg first, then the perp, one margin check), taking the MM's quotes.
 *
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/taker.ts <outcomeMarketId> <perpLots> <contracts>
 */
import { join } from 'node:path';
import { AnchorProvider, BN, BorshCoder, EventParser, Program, Wallet } from '@anchor-lang/core';
import { ComputeBudgetProgram, PublicKey, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import type { AccountMeta } from '@solana/web3.js';
import idlJson from '../../src/chain/idl/abhaya.json' with { type: 'json' };
import type { Abhaya } from '../../src/chain/idl/abhaya.ts';
import { configPda, decodeUserAccount, perpMarketPda, userPda, vaultPda, PROGRAM_ID, fromE6 } from '../../src/chain/layout.ts';
import { decodeAccount } from '../../src/chain/zc.ts';
import { connectGuarded, keysDir, loadKeypair } from '../../src/lib/cluster.ts';
import { sponsoredFeedAddress } from '../../src/lib/sponsored.ts';

const [outcomeId, perpLotsArg, contractsArg] = process.argv.slice(2);
if (!outcomeId) throw new Error('usage: taker.ts <outcomeMarketId> <perpLots> <contracts>');
const { conn, cluster } = await connectGuarded();
if (cluster !== 'localnet') throw new Error('localnet only');
const owner = loadKeypair(join(keysDir(), 'localnet-user.json'));
const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(owner), { commitment: 'confirmed' }));
const config = configPda();
const user = userPda(owner.publicKey, 0);
const cfg = decodeAccount<Record<string, unknown>>('Config', (await conn.getAccountInfo(config))!.data);
const mint = cfg.usdc_mint as PublicKey;
const ata = PublicKey.findProgramAddressSync(
  [owner.publicKey.toBuffer(), new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA').toBuffer(), mint.toBuffer()],
  new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
)[0];
const send = async (ixs: Awaited<ReturnType<ReturnType<typeof program.methods.deposit>['instruction']>>[]) => {
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ...ixs);
  tx.feePayer = owner.publicKey;
  return sendAndConfirmTransaction(conn, tx, [owner], { commitment: 'confirmed' });
};

if (!(await conn.getAccountInfo(user))) {
  const amt = new BN(1_000_000_000); // 1,000 USDC
  console.log(
    'user funded',
    await send([
      await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: owner.publicKey, user }).instruction(),
      await program.methods.faucet(amt).accountsPartial({ owner: owner.publicKey, payer: owner.publicKey, config, usdcMint: mint, ownerUsdc: ata }).instruction(),
      await program.methods.deposit(amt).accountsPartial({ owner: owner.publicKey, config, user, ownerUsdc: ata, vault: vaultPda() }).instruction(),
    ]),
  );
}

const outcome = new PublicKey(outcomeId);
const om = decodeAccount<Record<string, unknown>>('Market', (await conn.getAccountInfo(outcome))!.data);
const asset = (om.asset as number) === 0 ? 'SOL' : 'BTC';
const perp = perpMarketPda(asset);
const pm = decodeAccount<Record<string, unknown>>('Market', (await conn.getAccountInfo(perp))!.data);
const bestAsk = (m: Record<string, unknown>) => (m.asks as Array<Record<string, unknown>>).slice(0, m.ask_count as number);
const pAsks = bestAsk(pm);
const oAsks = bestAsk(om);
if (!pAsks.length || !oAsks.length) throw new Error('no asks to take on the perp or the outcome book');
const makers = new Map<string, AccountMeta>();
for (const o of [...pAsks, ...oAsks]) makers.set((o.user as PublicKey).toBase58(), { pubkey: o.user as PublicKey, isSigner: false, isWritable: true });
const oracle = sponsoredFeedAddress(asset);
// Margin check needs every Market the sub-account already holds a leg in (INTERFACE §5).
const existingLegs: AccountMeta[] = decodeUserAccount((await conn.getAccountInfo(user))!.data).legs.map((l) => ({ pubkey: l.market, isSigner: false, isWritable: false }));
const perpLots = BigInt(perpLotsArg ?? '5000');
const contracts = BigInt(contractsArg ?? '50');
const ix = await program.methods
  .placeProtected(
    { side: 0, priceTicks: new BN(((pAsks[0]!.price_ticks as bigint) * 1002n) / 1000n), qtyLots: new BN(perpLots.toString()), orderType: 1, clientOrderId: new BN(1), reduceOnly: false },
    { side: 0, priceTicks: new BN(Math.min(99, Number(oAsks[0]!.price_ticks) + 2)), qtyLots: new BN(contracts.toString()), orderType: 1, clientOrderId: new BN(2), reduceOnly: false },
  )
  .accountsPartial({ owner: owner.publicKey, config, user, perpMarket: perp, outcomeMarket: outcome })
  .remainingAccounts([{ pubkey: oracle, isSigner: false, isWritable: false }, ...existingLegs, ...makers.values()])
  .instruction();
const sig = await send([ix]);
console.log('place_protected', sig);
const tx = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
const parser = new EventParser(PROGRAM_ID, new BorshCoder(idlJson as unknown as Abhaya));
for (const ev of parser.parseLogs(tx?.meta?.logMessages ?? [])) {
  const data = Object.fromEntries(Object.entries(ev.data as Record<string, unknown>).map(([k, v]) => [k, v instanceof PublicKey ? v.toBase58().slice(0, 8) : BN.isBN(v) ? (v as BN).toString() : v]));
  console.log(`event ${ev.name}`, JSON.stringify(data));
}
console.log('compute units', tx?.meta?.computeUnitsConsumed);
const u = decodeUserAccount((await conn.getAccountInfo(user))!.data);
console.log(`user ${user.toBase58()}: collateral ${fromE6(u.collateralE6)} locked ${fromE6(u.lockedE6)} perp lots ${u.perps.map((p) => p.baseLots).join('/')} legs ${u.legs.map((l) => `${l.market.toBase58().slice(0, 6)}:${l.qty}`).join(' ')}`);
