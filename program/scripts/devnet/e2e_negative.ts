// E2E F10 guard rails on devnet: each action must be refused with the listed error and change
// nothing. Refusals are sent with skipPreflight so they land on-chain as proof.
//   node --experimental-strip-types scripts/devnet/e2e_negative.ts
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, PYTH_BTC, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const errs = (program.idl as any).errors;
const meta = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
const makersOf = (os: any[], n: number) => [...new Set(os.slice(0, n).map((o: any) => o.user.toBase58()))].map((k) => meta(new PublicKey(k as string), true));
const owner = Keypair.generate();
const user = userPda(owner.publicKey, 0);
const solPerp = marketPda(0, 0, 0n, 0n);
const results: string[] = [];

async function landed(label: string, ix: TransactionInstruction, expect: string) {
  const tx = new Transaction().add(ix);
  tx.feePayer = admin.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(admin, owner);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction(sig, "confirmed");
  const r = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const code = (r?.meta?.err as any)?.InstructionError?.[1]?.Custom;
  const name = r?.meta?.err ? errs.find((e: any) => e.code === code)?.name ?? JSON.stringify(r?.meta?.err) : "ACCEPTED";
  const ok = name.toLowerCase() === expect.toLowerCase();
  results.push(`${ok ? "PASS" : "FAIL"}  ${label}: expected ${expect}, got ${name}  tx ${sig}`);
  record(`e2e_f10_${label}`, sig, { expected: expect, got: name });
}

// setup: fresh 0-SOL owner, 200 USDC, a small SOL long (crossing the live book)
await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
await program.methods.faucet(new BN(200_000_000)).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
await program.methods.deposit(new BN(200_000_000)).accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM }).signers([owner]).rpc();
const spot = Number((await connection.getAccountInfo(PYTH_SOL))!.data.readBigInt64LE(8 + 32 + 1 + 32)) / 1e8;
const pm: any = await program.account.market.fetch(solPerp);
await program.methods.placeOrder({ side: 0, priceTicks: new BN(Math.floor(spot * 1.004 * 1000)), qtyLots: new BN(10_000), orderType: 1, clientOrderId: new BN(1), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: solPerp })
  .remainingAccounts([meta(solPerp), meta(PYTH_SOL), ...makersOf(pm.asks, pm.askCount)]).signers([owner]).rpc();
const u1: any = await program.account.userAccount.fetch(user);
const lots = u1.perps[0].baseLots.toNumber();
if (lots < 1_000) throw new Error(`setup: only ${lots} lots filled; need >= 1 SOL for the over-withdraw case`);
console.log(`setup: long ${lots / 1000} SOL @ <= $${(spot * 1.004).toFixed(3)}, collateral ${u1.collateralE6.toNumber() / 1e6}`);

// 1. perp limit order outside the ±5% band -> BadPrice
await landed("out_of_band_limit", await program.methods
  .placeOrder({ side: 0, priceTicks: new BN(Math.floor(spot * 1.08 * 1000)), qtyLots: new BN(10), orderType: 2, clientOrderId: new BN(2), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: solPerp })
  .remainingAccounts([meta(solPerp), meta(PYTH_SOL)]).instruction(), "BadPrice");

// 2. withdraw all but 1 USDC while holding >= 1 SOL long (IM >= ~$7): cash stays >= 0, so the
//    refusal is the margin check -> InsufficientMargin
await landed("over_withdraw", await program.methods.withdraw(new BN(u1.collateralE6.toNumber() - 1_000_000))
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
  .remainingAccounts([meta(solPerp), meta(PYTH_SOL)]).instruction(), "InsufficientMargin");

// 3. trade an outcome market that is already settled -> MarketNotActive (a market past T but
//    not yet settled returns MarketExpired; the keeper settles within seconds, so we use settled)
const all = await program.account.market.all();
const settled = all.find((m: any) => m.account.side !== 0 && m.account.status === 2);
if (settled) {
  await landed("trade_settled_outcome", await program.methods
    .placeOrder({ side: 0, priceTicks: new BN(50), qtyLots: new BN(1), orderType: 1, clientOrderId: new BN(3), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: settled.publicKey })
    .remainingAccounts([meta(solPerp), meta(PYTH_SOL), meta(PYTH_BTC)]).instruction(), "MarketNotActive");
} else {
  results.push("SKIP  trade_settled_outcome: no settled-but-unclosed market on devnet right now");
}

// 4. a 9th outcome position in one sub-account -> LegSlotsFull
const now = Date.now() / 1000;
const open = all.filter((m: any) => m.account.side !== 0 && m.account.status === 0 && m.account.askCount > 0 && m.account.expiryTs.toNumber() > now + 900)
  .sort((a: any, b: any) => a.account.asks[0].priceTicks.toNumber() - b.account.asks[0].priceTicks.toNumber());
if (open.length < 9) throw new Error(`need 9 open outcome markets with asks, found ${open.length}`);
const legs: PublicKey[] = [];
for (const m of open.slice(0, 8)) {
  await program.methods.placeOrder({ side: 0, priceTicks: m.account.asks[0].priceTicks, qtyLots: new BN(1), orderType: 1, clientOrderId: new BN(4), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: m.publicKey })
    .remainingAccounts([meta(solPerp), meta(PYTH_SOL), meta(PYTH_BTC), ...legs.map((k) => meta(k)), ...makersOf(m.account.asks, m.account.askCount)]).signers([owner]).rpc();
  legs.push(m.publicKey);
}
const ninth = open[8];
await landed("ninth_leg", await program.methods
  .placeOrder({ side: 0, priceTicks: ninth.account.asks[0].priceTicks, qtyLots: new BN(1), orderType: 1, clientOrderId: new BN(5), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: ninth.publicKey })
  .remainingAccounts([meta(solPerp), meta(PYTH_SOL), meta(PYTH_BTC), ...legs.map((k) => meta(k)), ...makersOf(ninth.account.asks, ninth.account.askCount)]).instruction(), "LegSlotsFull");

// tidy up: close the perp (legs are left to settle; the account is a throwaway)
const pb: any = await program.account.market.fetch(solPerp);
await program.methods.placeOrder({ side: 1, priceTicks: new BN(Math.ceil(spot * 0.996 * 1000)), qtyLots: new BN(lots), orderType: 1, clientOrderId: new BN(9), reduceOnly: true })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: solPerp })
  .remainingAccounts([meta(solPerp), meta(PYTH_SOL), meta(PYTH_BTC), ...legs.map((k) => meta(k)), ...makersOf(pb.bids, pb.bidCount)]).signers([owner]).rpc()
  .catch((e: any) => results.push(`NOTE  closing the perp failed: ${String(e?.message ?? e).slice(0, 120)}`));
results.push("LITESVM  stale sigma (> 6 h) -> SigmaStale: tests/e2e.rs::stale_sigma_pauses_new_risk_but_not_liquidation (devnet σ is refreshed hourly)");
console.log(`owner ${owner.publicKey.toBase58()}\n` + results.join("\n"));
process.exit(0);
