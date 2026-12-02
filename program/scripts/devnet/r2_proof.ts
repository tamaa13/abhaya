// Devnet proof for review finding R2 (v0.4): a resting perp order must be backed by free CASH.
// A fresh account with 10 USDC of cash plus outcome-leg credit tries to rest a 0.02 BTC bid
// (needs ~90 USDC of cash at unprotected IM + band). Sent with skipPreflight so the refusal is
// on-chain. Then a cash-backed 0.001 BTC bid is accepted and cancelled.
//   node --experimental-strip-types scripts/devnet/r2_proof.ts
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, PYTH_BTC, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const errs = (program.idl as any).errors;
const meta = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
const owner = Keypair.generate();
const user = userPda(owner.publicKey, 0);
const btcPerp = marketPda(1, 0, 0n, 0n);

await program.methods.initUser(0)
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
await program.methods.faucet(new BN(100_000_000))
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
await program.methods.deposit(new BN(100_000_000))
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
  .signers([owner]).rpc();

// spend ~90 USDC on SOL outcome YES (leg credit), leaving ~10 USDC of free cash
const now = Date.now() / 1000;
const outs = (await program.account.market.all())
  .filter((m: any) => m.account.asset === 0 && m.account.side !== 0 && m.account.status === 0 && m.account.askCount > 0 && m.account.expiryTs.toNumber() > now + 1800)
  .sort((a: any, b: any) => b.account.asks[0].priceTicks.toNumber() - a.account.asks[0].priceTicks.toNumber());
const out = outs[0];
const askTicks = out.account.asks[0].priceTicks.toNumber();
const contracts = Math.min(Math.floor(90 / (askTicks / 100)), out.account.asks[0].qtyLots.toNumber());
const makers = [...new Set(out.account.asks.slice(0, out.account.askCount).map((o: any) => o.user.toBase58()))].map((k) => meta(new PublicKey(k as string), true));
await program.methods.placeOrder({ side: 0, priceTicks: new BN(askTicks), qtyLots: new BN(contracts), orderType: 1, clientOrderId: new BN(1), reduceOnly: false })
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: out.publicKey })
  .remainingAccounts([meta(PYTH_SOL), ...makers]).signers([owner]).rpc();
const u0: any = await program.account.userAccount.fetch(user);
console.log(`bought ${contracts} YES @ $${askTicks / 100}; free cash now ${(u0.collateralE6.toNumber() - u0.lockedE6.toNumber()) / 1e6} USDC`);

const legMarkets = u0.legs.filter((l: any) => !l.market.equals(PublicKey.default)).map((l: any) => meta(l.market));
const btc = Number((await connection.getAccountInfo(PYTH_BTC))!.data.readBigInt64LE(8 + 32 + 1 + 32)) / 1e8;
const bidTicks = Math.floor(btc * 0.995 * 10); // $0.10 ticks, 0.5% below oracle (inside the band)
const ctx = [meta(btcPerp), meta(PYTH_BTC), meta(PYTH_SOL), ...legMarkets];

async function sendRaw(label: string, lots: number) {
  const tx: Transaction = await program.methods
    .placeOrder({ side: 0, priceTicks: new BN(bidTicks), qtyLots: new BN(lots), orderType: 2, clientOrderId: new BN(lots), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: btcPerp })
    .remainingAccounts(ctx).transaction();
  tx.feePayer = admin.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(admin, owner);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction(sig, "confirmed");
  const r = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const code = (r?.meta?.err as any)?.InstructionError?.[1]?.Custom;
  const outcome = r?.meta?.err ? `refused: ${errs.find((e: any) => e.code === code)?.name ?? JSON.stringify(r?.meta?.err)}` : "accepted";
  console.log(`${label}: ${outcome}`);
  record(label, sig, { btcBidTicks: bidTicks, lots, outcome });
  return outcome;
}
// 0.02 BTC resting bid: needs ~0.02 x BTC x 7.5% ≈ 90 USDC of free cash; only ~10 available
const a = await sendRaw("r2_refused_unbacked_resting_bid_0.02btc", 200);
// 0.001 BTC: needs ~4.5 USDC of cash: accepted (then cancelled)
const b = await sendRaw("r2_accepted_cash_backed_bid_0.001btc", 10);
if (b === "accepted") {
  await program.methods.cancelAll().accountsPartial({ owner: owner.publicKey, user, market: btcPerp }).signers([owner]).rpc();
}
if (!a.startsWith("refused: insufficientCollateral") && !a.startsWith("refused: InsufficientCollateral")) throw new Error(`unexpected: ${a}`);
process.exit(0);
