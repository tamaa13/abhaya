/**
 * LOCALNET ONLY: fund a test user and take the MM's quotes.
 *   - perp only:        place_order IOC buy
 *   - perp + protection: place_protected (outcome leg first, then the perp, ONE margin check)
 *
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/trade.ts <userName> <usdc> <perpLots> [outcomeMarketId contracts]
 */
import { AnchorProvider, BN, BorshCoder, EventParser, Program, Wallet } from '@anchor-lang/core';
import { ComputeBudgetProgram, PublicKey, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import type { AccountMeta, Connection, Keypair, TransactionInstruction } from '@solana/web3.js';
import idlJson from '../../src/chain/idl/abhaya.json' with { type: 'json' };
import type { Abhaya } from '../../src/chain/idl/abhaya.ts';
import { PROGRAM_ID, configPda, decodeUserAccount, fromE6, perpMarketPda, userPda, vaultPda } from '../../src/chain/layout.ts';
import { decodeAccount } from '../../src/chain/zc.ts';
import { connectGuarded } from '../../src/lib/cluster.ts';
import { airdrop, localKey } from './common.ts';

type Rec = Record<string, unknown>;

export async function trade(conn: Connection, owner: Keypair, o: { usdc: number; perpLots: bigint; outcome?: { market: PublicKey; contracts: bigint } }) {
  const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(owner), { commitment: 'confirmed' }));
  const config = configPda();
  const user = userPda(owner.publicKey, 0);
  const cfg = decodeAccount<Rec>('Config', (await conn.getAccountInfo(config))!.data);
  const mint = cfg.usdc_mint as PublicKey;
  const ata = PublicKey.findProgramAddressSync(
    [owner.publicKey.toBuffer(), new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA').toBuffer(), mint.toBuffer()],
    new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'),
  )[0];
  const send = (ixs: TransactionInstruction[]) => {
    const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ...ixs);
    tx.feePayer = owner.publicKey;
    return sendAndConfirmTransaction(conn, tx, [owner], { commitment: 'confirmed' });
  };
  if (!(await conn.getAccountInfo(user))) {
    const amt = new BN(Math.round(o.usdc * 1e6));
    await send([
      await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: owner.publicKey, user }).instruction(),
      await program.methods.faucet(amt).accountsPartial({ owner: owner.publicKey, payer: owner.publicKey, config, usdcMint: mint, ownerUsdc: ata }).instruction(),
      await program.methods.deposit(amt).accountsPartial({ owner: owner.publicKey, config, user, ownerUsdc: ata, vault: vaultPda() }).instruction(),
    ]);
  }
  const perpAsset = o.outcome ? (decodeAccount<Rec>('Market', (await conn.getAccountInfo(o.outcome.market))!.data).asset as number) : 0;
  const perp = perpMarketPda(perpAsset === 0 ? 'SOL' : 'BTC');
  const asks = async (pk: PublicKey) => {
    const m = decodeAccount<Rec>('Market', (await conn.getAccountInfo(pk))!.data);
    return (m.asks as Rec[]).slice(0, m.ask_count as number);
  };
  const pAsks = await asks(perp);
  const oAsks = o.outcome ? await asks(o.outcome.market) : [];
  if (!pAsks.length || (o.outcome && !oAsks.length)) throw new Error('no asks to take');
  const makers = new Map<string, AccountMeta>();
  for (const x of [...pAsks, ...oAsks]) makers.set((x.user as PublicKey).toBase58(), { pubkey: x.user as PublicKey, isSigner: false, isWritable: true });
  const oracle = (cfg.assets as Rec[])[perpAsset]!.oracle as PublicKey;
  const legs: AccountMeta[] = decodeUserAccount((await conn.getAccountInfo(user))!.data).legs.map((l) => ({ pubkey: l.market, isSigner: false, isWritable: false }));
  const remaining = [{ pubkey: oracle, isSigner: false, isWritable: false }, ...legs, ...makers.values()];
  const perpArgs = { side: 0, priceTicks: new BN((((pAsks[0]!.price_ticks as bigint) * 1003n) / 1000n).toString()), qtyLots: new BN(o.perpLots.toString()), orderType: 1, clientOrderId: new BN(1), reduceOnly: false };
  const ix = o.outcome
    ? await program.methods
        .placeProtected(perpArgs, { side: 0, priceTicks: new BN(Math.min(99, Number(oAsks[0]!.price_ticks) + 2)), qtyLots: new BN(o.outcome.contracts.toString()), orderType: 1, clientOrderId: new BN(2), reduceOnly: false })
        .accountsPartial({ owner: owner.publicKey, config, user, perpMarket: perp, outcomeMarket: o.outcome.market })
        .remainingAccounts(remaining)
        .instruction()
    : await program.methods.placeOrder(perpArgs).accountsPartial({ owner: owner.publicKey, config, user, market: perp }).remainingAccounts(remaining).instruction();
  const sig = await send([ix]);
  const tx = await conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  const parser = new EventParser(PROGRAM_ID, new BorshCoder(idlJson as unknown as Abhaya));
  const events = [...parser.parseLogs(tx?.meta?.logMessages ?? [])].map((ev) => ({
    name: ev.name,
    data: Object.fromEntries(Object.entries(ev.data as Rec).map(([k, v]) => [k, v instanceof PublicKey ? v.toBase58().slice(0, 8) : BN.isBN(v) ? (v as BN).toString() : v])),
  }));
  const u = decodeUserAccount((await conn.getAccountInfo(user))!.data);
  return { sig, user, cu: tx?.meta?.computeUnitsConsumed, events, collateral: fromE6(u.collateralE6), perpLots: u.perps.map((p) => p.baseLots), legs: u.legs.map((l) => [l.market.toBase58(), l.qty]) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [name, usdc, perpLots, outcomeId, contracts] = process.argv.slice(2);
  if (!name || !usdc || !perpLots) throw new Error('usage: trade.ts <userName> <usdc> <perpLots> [outcomeMarketId contracts]');
  const { conn, cluster } = await connectGuarded();
  if (cluster !== 'localnet') throw new Error('localnet only');
  const owner = localKey(name);
  await airdrop(conn, owner, 10);
  const r = await trade(conn, owner, { usdc: Number(usdc), perpLots: BigInt(perpLots), ...(outcomeId ? { outcome: { market: new PublicKey(outcomeId), contracts: BigInt(contracts ?? '0') } } : {}) });
  console.log(JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 1));
}
