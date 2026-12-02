// Devnet auto-roll cycle.
//   setup: node scripts/devnet/roll_demo.ts setup <old_market> <contracts> <cap_usdc>
//     fresh owner (0 SOL, admin wallet pays): faucet, deposit, buy YES on <old_market> (IOC vs the
//     book), set_auto_roll(<old_market>, cap). Writes the owner keypair outside the repo.
//   roll:  ROLL_KEEPER_KEYPAIR=<path> node scripts/devnet/roll_demo.ts roll <user> <old_market> <new_market> [close_px] [open_px]
//     signs roll_protection with the keeper key (the keeper runs this; the key never leaves it).
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { setup, configPda, mintPda, vaultPda, userPda, ata, record, loadKeypair, PYTH_SOL, PYTH_BTC, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const [mode, ...rest] = process.argv.slice(2);
const meta = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
const makersOf = (orders: any[], n: number) => [...new Set(orders.slice(0, n).map((o: any) => o.user.toBase58()))].map((k) => meta(new PublicKey(k), true));

if (mode === "setup") {
  const old = new PublicKey(rest[0]);
  const contracts = Number(rest[1] ?? 10);
  const cap = Math.round(Number(rest[2] ?? 5) * 1e6);
  const m: any = await program.account.market.fetch(old);
  const oracle = m.asset === 0 ? PYTH_SOL : PYTH_BTC;
  const owner = Keypair.generate();
  const out = process.env.ROLL_OWNER_OUT ?? `/tmp/abhaya-roll-owner-${owner.publicKey.toBase58().slice(0, 6)}.json`;
  writeFileSync(out, JSON.stringify(Array.from(owner.secretKey)), { mode: 0o600 });
  const user = userPda(owner.publicKey, 0);
  let sig = await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
  record("roll_user_init", sig, { owner: owner.publicKey.toBase58(), user: user.toBase58() });
  sig = await program.methods.faucet(new BN(200_000_000))
    .accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId })
    .signers([owner]).rpc();
  sig = await program.methods.deposit(new BN(100_000_000))
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM })
    .signers([owner]).rpc();
  record("roll_user_deposit_100", sig);
  const ask = m.asks[0].priceTicks.toNumber();
  sig = await program.methods.placeOrder({ side: 0, priceTicks: new BN(ask), qtyLots: new BN(contracts), orderType: 1, clientOrderId: new BN(7), reduceOnly: false })
    .accountsPartial({ owner: owner.publicKey, config: configPda(), user, market: old })
    .remainingAccounts([meta(old), meta(oracle), ...makersOf(m.asks, m.askCount)]).signers([owner]).rpc();
  record("roll_user_buy_protection", sig, { market: old.toBase58(), priceTicks: ask, contracts });
  sig = await program.methods.setAutoRoll(new BN(cap)).accountsPartial({ owner: owner.publicKey, user, market: old }).signers([owner]).rpc();
  record("roll_user_set_auto_roll", sig, { capE6: cap });
  const u: any = await program.account.userAccount.fetch(user);
  const leg = u.legs.find((l: any) => l.market.equals(old));
  console.log("user", user.toBase58(), "leg qty", leg.qty.toString(), "roll cap", leg.rollMaxPremiumE6.toString());
} else if (mode === "roll") {
  const keeper = loadKeypair(process.env.ROLL_KEEPER_KEYPAIR!);
  const [user, old, nw] = rest.slice(0, 3).map((s) => new PublicKey(s));
  const closePx = Number(rest[3] ?? 1);
  const openPx = Number(rest[4] ?? 99);
  const mo: any = await program.account.market.fetch(old);
  const mn: any = await program.account.market.fetch(nw);
  const oracle = mo.asset === 0 ? PYTH_SOL : PYTH_BTC;
  const u: any = await program.account.userAccount.fetch(user);
  const legMarkets = u.legs.filter((l: any) => !l.market.equals(PublicKey.default)).map((l: any) => meta(l.market));
  const makers = [...makersOf(mo.bids, mo.bidCount), ...makersOf(mo.asks, mo.askCount), ...makersOf(mn.bids, mn.bidCount), ...makersOf(mn.asks, mn.askCount)]
    .filter((x, i, a) => a.findIndex((y) => y.pubkey.equals(x.pubkey)) === i && !x.pubkey.equals(user));
  const sig = await program.methods.rollProtection({ closePriceTicks: new BN(closePx), openPriceTicks: new BN(openPx), contracts: new BN(0) })
    .accountsPartial({ keeper: keeper.publicKey, config: configPda(), user, oldMarket: old, newMarket: nw })
    .remainingAccounts([...legMarkets, meta(nw), meta(oracle), ...makers]).signers([keeper]).rpc();
  record("roll_protection", sig, { user: user.toBase58(), old: old.toBase58(), new: nw.toBase58() });
  const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  for (const l of tx?.meta?.logMessages ?? []) if (l.startsWith("Program data:") || l.includes("consumed")) console.log(l.slice(0, 120));
  const after: any = await program.account.userAccount.fetch(user);
  console.log("legs after:", after.legs.filter((l: any) => !l.market.equals(PublicKey.default)).map((l: any) => `${l.market.toBase58().slice(0, 6)} qty ${l.qty} cap ${l.rollMaxPremiumE6}`));
}
process.exit(0);
