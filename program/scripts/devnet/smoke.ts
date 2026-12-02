// Devnet smoke test: a fresh owner with 0 SOL (fee payer = admin wallet, like the web relay):
// init_user -> faucet -> deposit -> resting PostOnly bid on SOL-PERP -> cancel_all -> withdraw.
//   source scripts/env.sh && node scripts/devnet/smoke.ts
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import type { AccountMeta } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const owner = Keypair.generate();
// keep the throwaway owner outside the repo (scratch path from env, default /tmp)
const keep = process.env.SMOKE_KEYPAIR_OUT ?? `/tmp/abhaya-smoke-owner-${owner.publicKey.toBase58().slice(0, 6)}.json`;
writeFileSync(keep, JSON.stringify(Array.from(owner.secretKey)), { mode: 0o600 });
console.log("smoke owner", owner.publicKey.toBase58(), "SOL balance", await connection.getBalance(owner.publicKey));
const user = userPda(owner.publicKey, 0);
const perp = marketPda(0, 0, 0n, 0n);
const ctx: AccountMeta[] = [
  { pubkey: perp, isSigner: false, isWritable: false },
  { pubkey: PYTH_SOL, isSigner: false, isWritable: false },
];

let sig = await program.methods.initUser(0)
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
record("smoke_init_user", sig, { owner: owner.publicKey.toBase58(), user: user.toBase58() });

sig = await program.methods.faucet(new BN(1_000_000_000))
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
record("smoke_faucet_1000_usdc", sig);

sig = await program.methods.deposit(new BN(500_000_000))
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
  .signers([owner]).rpc();
record("smoke_deposit_500_usdc", sig);

// resting PostOnly bid: 1 SOL at half the current oracle price (never fills)
const pu = await connection.getAccountInfo(PYTH_SOL);
const price = pu!.data.readBigInt64LE(8 + 32 + 1 + 32); // expo -8
const halfTicks = Number(price / 100n / 1000n / 2n); // e8 -> e6 -> $0.001 ticks, /2
sig = await program.methods
  .placeOrder({ side: 0, priceTicks: new BN(halfTicks), qtyLots: new BN(1_000), orderType: 2, clientOrderId: new BN(42), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: perp })
  .remainingAccounts(ctx).signers([owner]).rpc();
record("smoke_place_postonly_bid", sig, { priceTicks: halfTicks });

let m: any = await program.account.market.fetch(perp);
const mine = m.bids.slice(0, m.bidCount).filter((o: any) => o.user.equals(user));
console.log("resting bids from smoke user:", mine.length, "clientOrderId", mine[0]?.clientOrderId.toString());

sig = await program.methods.cancelAll().accountsPartial({ owner: owner.publicKey, user, market: perp }).signers([owner]).rpc();
record("smoke_cancel_all", sig);

// open + close a tiny position (0.01 SOL). If the book has liquidity (the ab-bots MM), cross it,
// passing every maker on that side; otherwise quote from a maker sub-account of the admin wallet.
const makersOf = (orders: any[], n: number) =>
  [...new Set(orders.slice(0, n).map((o: any) => o.user.toBase58()))].map((k) => ({ pubkey: new PublicKey(k), isSigner: false, isWritable: true }));
let book: any = await program.account.market.fetch(perp);
const px = await connection.getAccountInfo(PYTH_SOL);
const oracleTicks = Number(px!.data.readBigInt64LE(8 + 32 + 1 + 32) / 100n / 1000n);
const makerSub = 7;
const maker = userPda(admin.publicKey, makerSub);
async function ensureMaker() {
  if (!(await connection.getAccountInfo(maker))) {
    sig = await program.methods.initUser(makerSub)
      .accountsPartial({ owner: admin.publicKey, payer: admin.publicKey, user: maker, systemProgram: SystemProgram.programId }).rpc();
    record("smoke_maker_init_user", sig, { user: maker.toBase58() });
  }
  const mu: any = await program.account.userAccount.fetch(maker);
  if (mu.collateralE6.toNumber() < 100_000_000) {
    await program.methods.faucet(new BN(500_000_000))
      .accountsPartial({ owner: admin.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(admin.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId }).rpc();
    await program.methods.deposit(new BN(300_000_000))
      .accountsPartial({ owner: admin.publicKey, config: configPda(), user: maker, ownerUsdc: ata(admin.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM }).rpc();
  }
}
let buyLimit: number, buyMakers: any[];
if (book.askCount > 0) {
  buyLimit = book.asks[0].priceTicks.toNumber();
  buyMakers = makersOf(book.asks, book.askCount);
} else {
  await ensureMaker();
  buyLimit = Math.floor(oracleTicks * 1.002);
  sig = await program.methods.placeOrder({ side: 1, priceTicks: new BN(buyLimit), qtyLots: new BN(10), orderType: 2, clientOrderId: new BN(1), reduceOnly: false })
    .accountsPartial({ owner: admin.publicKey, config: configPda(), user: maker, market: perp }).remainingAccounts(ctx).rpc();
  record("smoke_maker_ask", sig, { priceTicks: buyLimit });
  buyMakers = [{ pubkey: maker, isSigner: false, isWritable: true }];
}
sig = await program.methods.placeOrder({ side: 0, priceTicks: new BN(buyLimit), qtyLots: new BN(10), orderType: 1, clientOrderId: new BN(2), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: perp })
  .remainingAccounts([...ctx, ...buyMakers]).signers([owner]).rpc();
record("smoke_open_0.01_sol_long", sig, { priceTicks: buyLimit });
let pos: any = await program.account.userAccount.fetch(user);
console.log("position after open (lots):", pos.perps[0].baseLots.toString(), "quote:", pos.perps[0].quoteE6.toString());
book = await program.account.market.fetch(perp);
let sellLimit: number, sellMakers: any[];
if (book.bidCount > 0) {
  sellLimit = book.bids[0].priceTicks.toNumber();
  sellMakers = makersOf(book.bids, book.bidCount);
} else {
  await ensureMaker();
  sellLimit = Math.floor(oracleTicks * 0.998);
  sig = await program.methods.placeOrder({ side: 0, priceTicks: new BN(sellLimit), qtyLots: new BN(10), orderType: 2, clientOrderId: new BN(3), reduceOnly: false })
    .accountsPartial({ owner: admin.publicKey, config: configPda(), user: maker, market: perp }).remainingAccounts(ctx).rpc();
  record("smoke_maker_bid", sig, { priceTicks: sellLimit });
  sellMakers = [{ pubkey: maker, isSigner: false, isWritable: true }];
}
sig = await program.methods.placeOrder({ side: 1, priceTicks: new BN(sellLimit), qtyLots: new BN(10), orderType: 1, clientOrderId: new BN(4), reduceOnly: true })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: perp })
  .remainingAccounts([...ctx, ...sellMakers]).signers([owner]).rpc();
record("smoke_close_reduce_only", sig, { priceTicks: sellLimit });
pos = await program.account.userAccount.fetch(user);
console.log("position after close (lots):", pos.perps[0].baseLots.toString(), "realized PnL e6:", pos.perps[0].realizedPnlE6.toString());

sig = await program.methods.withdraw(new BN(100_000_000))
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
  .remainingAccounts(ctx).signers([owner]).rpc();
record("smoke_withdraw_100_usdc", sig);

const u: any = await program.account.userAccount.fetch(user);
console.log("collateral (micro-USDC):", u.collateralE6.toString(), "owner SOL balance (should be 0):", await connection.getBalance(owner.publicKey));

// web3.js keeps a websocket open; exit explicitly
process.exit(0);
