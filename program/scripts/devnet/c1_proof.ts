// Devnet proof that the C1 path is refused (no drain reproduction): a fresh account tries to rest
// a perp bid far outside the oracle band. Sent with skipPreflight so the refused tx is on-chain.
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";
const { admin, connection, program } = setup();
const owner = Keypair.generate();
const user = userPda(owner.publicKey, 0);
const perp = marketPda(0, 0, 0n, 0n);
await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
await program.methods.faucet(new BN(100_000_000)).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
await program.methods.deposit(new BN(50_000_000)).accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM }).signers([owner]).rpc();
const errs = (program.idl as any).errors;
for (const [label, ticks] of [["c1_refused_bid_u32max_ticks", 4_294_967_295], ["c1_refused_bid_10pct_above_oracle", 0]] as [string, number][]) {
  let px = ticks;
  if (px === 0) {
    const pu = await connection.getAccountInfo(PYTH_SOL);
    px = Number((pu!.data.readBigInt64LE(8 + 32 + 1 + 32) / 100n / 1000n) * 110n / 100n);
  }
  const tx: Transaction = await program.methods.placeOrder({ side: 0, priceTicks: new BN(px), qtyLots: new BN(1_000), orderType: 2, clientOrderId: new BN(1), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: perp })
    .remainingAccounts([{ pubkey: perp, isSigner: false, isWritable: false }, { pubkey: PYTH_SOL, isSigner: false, isWritable: false }]).transaction();
  tx.feePayer = admin.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(admin, owner);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction(sig, "confirmed");
  const r = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const code = (r?.meta?.err as any)?.InstructionError?.[1]?.Custom;
  const name = errs.find((e: any) => e.code === code)?.name ?? String(r?.meta?.err);
  console.log(`${label} (priceTicks ${px}): ${r?.meta?.err ? "refused " + name : "ACCEPTED (unexpected)"}`);
  record(label, sig, { priceTicks: px, outcome: r?.meta?.err ? `refused: ${name}` : "accepted" });
}
const u: any = await program.account.userAccount.fetch(user);
console.log("resting bids:", u.perps[0].openBidLots.toString(), "collateral:", u.collateralE6.toString());
process.exit(0);
