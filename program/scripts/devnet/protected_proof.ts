// Devnet proof of the headline flow: one signature opens a perp AND its protection, and the
// program reports margin without vs with protection (ProtectedOpened event).
//   node scripts/devnet/protected_proof.ts <deposit_usdc> <perp_lots>
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const deposit = Number(process.argv[2] ?? 100);
const lots = Number(process.argv[3] ?? 15_000);
const owner = Keypair.generate();
writeFileSync(process.env.PROOF_OWNER_OUT ?? "/tmp/abhaya-proof-owner.json", JSON.stringify(Array.from(owner.secretKey)), { mode: 0o600 });
const user = userPda(owner.publicKey, 0);
const perp = marketPda(0, 0, 0n, 0n);
const meta = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
const makersOf = (os: any[], n: number) =>
  [...new Set(os.slice(0, n).map((o: any) => o.user.toBase58()))].map((k) => meta(new PublicKey(k), true));

await program.methods.initUser(0)
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
await program.methods.faucet(new BN(deposit * 1e6))
  .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId })
  .signers([owner]).rpc();
await program.methods.deposit(new BN(deposit * 1e6))
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
  .signers([owner]).rpc();

// nearest-expiry "SOL below K" market with K 2-10% below spot and a quoted ask
const pu = await connection.getAccountInfo(PYTH_SOL);
const spot = Number(pu!.data.readBigInt64LE(8 + 32 + 1 + 32)) / 1e8;
const now = Date.now() / 1000;
const all = await program.account.market.all();
const outs = all
  .filter((m: any) => m.account.asset === 0 && m.account.side === 2 && m.account.status === 0 && m.account.askCount > 0 && m.account.expiryTs.toNumber() > now + 3600)
  .map((m: any) => ({ m, k: m.account.strikeE6.toNumber() / 1e6 }))
  .filter((x: any) => x.k < spot * 0.98 && x.k > spot * 0.9)
  .sort((a: any, b: any) => a.m.account.expiryTs.toNumber() - b.m.account.expiryTs.toNumber() || b.k - a.k);
if (!outs.length) throw new Error("no suitable protection market");
const out = outs[0].m;
const pm: any = await program.account.market.fetch(perp);
const askPx = pm.asks[0].priceTicks.toNumber();
const protPx = out.account.asks[0].priceTicks.toNumber();
const contracts = Math.ceil((lots / 1000) * (spot - outs[0].k) * 1.3); // cover the loss down to K, with margin

const sig = await program.methods
  .placeProtected(
    { side: 0, priceTicks: new BN(askPx), qtyLots: new BN(lots), orderType: 1, clientOrderId: new BN(1), reduceOnly: false },
    { side: 0, priceTicks: new BN(protPx), qtyLots: new BN(contracts), orderType: 1, clientOrderId: new BN(2), reduceOnly: false },
  )
  .accountsPartial({ owner: owner.publicKey, config: configPda(), user, perpMarket: perp, outcomeMarket: out.publicKey })
  .remainingAccounts([meta(PYTH_SOL), ...makersOf(pm.asks, pm.askCount), ...makersOf(out.account.asks, out.account.askCount)])
  .signers([owner]).rpc();

const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
let ev: any = null;
for (const l of tx?.meta?.logMessages ?? []) {
  if (!l.startsWith("Program data: ")) continue;
  const e = program.coder.events.decode(l.slice(14));
  if (e?.name === "protectedOpened") ev = e.data;
}
const notional = (lots / 1000) * (askPx / 1000);
console.log(`spot ${spot.toFixed(3)}  perp ${lots / 1000} SOL @ ${askPx / 1000} (notional $${notional.toFixed(2)})  protection ${contracts} x "SOL below ${outs[0].k}" @ $${protPx / 100}  T=${new Date(out.account.expiryTs.toNumber() * 1000).toISOString()}`);
console.log(`IM without ${Number(ev.imWithoutE6) / 1e6}  with ${Number(ev.imWithE6) / 1e6}  leverage on deposit ${(notional / deposit).toFixed(1)}x  CU ${tx?.meta?.computeUnitsConsumed}  owner SOL ${await connection.getBalance(owner.publicKey)}`);
record("proof_place_protected_one_signature", sig, {
  owner: owner.publicKey.toBase58(), market: out.publicKey.toBase58(), perpLots: lots, contracts,
  imWithoutE6: ev.imWithoutE6.toString(), imWithE6: ev.imWithE6.toString(), depositUsdc: deposit,
});
process.exit(0);
