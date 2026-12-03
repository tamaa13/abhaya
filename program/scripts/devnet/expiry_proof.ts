// Devnet proof for v0.5 order time in force: an expired order is never filled.
// A fresh maker rests a 0.01 SOL ask inside the SOL-PERP spread with expires_at = cluster clock + 8 s.
// After the cluster clock passes expires_at, a fresh taker sends an IOC bid at exactly that price
// (passing the maker): the program must cancel the order (OrderCancelled reason 3) and fill nothing.
//   node --experimental-strip-types scripts/devnet/expiry_proof.ts
import { EventParser } from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { setup, configPda, mintPda, vaultPda, userPda, marketPda, ata, record, PYTH_SOL, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";

const { admin, connection, program } = setup();
const meta = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
const solPerp = marketPda(0, 0, 0n, 0n);
const parser = new EventParser(program.programId, program.coder);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = async () => Number((await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed"))!.data.readBigInt64LE(32));

async function fresh(usdc: number) {
  const owner = Keypair.generate();
  const user = userPda(owner.publicKey, 0);
  await program.methods.initUser(0).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, user, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
  await program.methods.faucet(new BN(usdc * 1e6)).accountsPartial({ owner: owner.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(owner.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId }).signers([owner]).rpc();
  await program.methods.deposit(new BN(usdc * 1e6)).accountsPartial({ owner: owner.publicKey, config: configPda(), user, ownerUsdc: ata(owner.publicKey), vault: vaultPda(), tokenProgram: TOKEN_PROGRAM }).signers([owner]).rpc();
  return { owner, user };
}
async function events(sig: string) {
  const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  return [...parser.parseLogs(tx?.meta?.logMessages ?? [])].map((e) => ({ name: e.name, data: e.data as any }));
}

const maker = await fresh(20);
const taker = await fresh(20);
for (let attempt = 1; attempt <= 3; attempt++) {
  const now = await clock();
  const m: any = await program.account.market.fetch(solPerp);
  const live = (os: any[], n: number) => os.slice(0, n).filter((o: any) => o.expiresAt === 0 || o.expiresAt > now);
  const bids = live(m.bids, m.bidCount), asks = live(m.asks, m.askCount);
  const bb = bids.length ? bids[0].priceTicks.toNumber() : 0;
  const ba = asks.length ? asks[0].priceTicks.toNumber() : 0;
  const spot = Math.round(Number((await connection.getAccountInfo(PYTH_SOL))!.data.readBigInt64LE(8 + 32 + 1 + 32)) / 1e5); // ticks ($0.001)
  // inside the spread, nearer the bid side of the oracle so nobody else's order crosses it soon
  const lo = Math.max(bb + 1, Math.floor(spot * 0.998)), hi = ba ? ba - 1 : Math.ceil(spot * 1.002);
  if (lo > hi) { console.log(`attempt ${attempt}: spread too tight (${bb}/${ba}), retrying`); await sleep(5000); continue; }
  const px = Math.floor((lo + hi) / 2);
  const expiresAt = now + 8;
  const sigPlace = await program.methods.placeOrdersWithExpiry([{ side: 1, priceTicks: new BN(px), qtyLots: new BN(10), orderType: 2, clientOrderId: new BN(4242), reduceOnly: false }], new BN(expiresAt))
    .accountsPartial({ owner: maker.owner.publicKey, config: configPda(), user: maker.user, market: solPerp })
    .remainingAccounts([meta(solPerp), meta(PYTH_SOL)]).signers([maker.owner]).rpc();
  const placed = (await events(sigPlace)).find((e) => e.name === "orderPlaced" || e.name === "OrderPlaced")?.data;
  console.log(`placed ask 0.01 SOL @ $${px / 1000} expiring at ${expiresAt} (cluster clock ${now}); event expires_at=${placed?.expiresAt ?? placed?.expires_at}  tx ${sigPlace}`);
  while ((await clock()) < expiresAt) await sleep(2000);
  const still: any = await program.account.market.fetch(solPerp);
  const mine = still.asks.slice(0, still.askCount).find((o: any) => o.user.equals(maker.user));
  const better = still.asks.slice(0, still.askCount).filter((o: any) => !o.user.equals(maker.user) && o.priceTicks.toNumber() <= px && (o.expiresAt === 0 || o.expiresAt > now));
  if (!mine || better.length) { console.log(`attempt ${attempt}: book changed before expiry (mine=${!!mine}, better live asks=${better.length}), retrying`); continue; }
  console.log(`cluster clock ${await clock()} >= expires_at ${expiresAt}; order still in the book (expiresAt=${mine.expiresAt}); taker sends IOC bid @ $${px / 1000}`);
  const sigMatch = await program.methods.placeOrder({ side: 0, priceTicks: new BN(px), qtyLots: new BN(10), orderType: 1, clientOrderId: new BN(1), reduceOnly: false })
    .accountsPartial({ owner: taker.owner.publicKey, config: configPda(), user: taker.user, market: solPerp })
    .remainingAccounts([meta(solPerp), meta(PYTH_SOL), meta(maker.user, true)]).signers([taker.owner]).rpc();
  const ev = await events(sigMatch);
  const fills = ev.filter((e) => /fill/i.test(e.name));
  const cancels = ev.filter((e) => /orderCancelled/i.test(e.name)).map((e) => e.data);
  const mk: any = await program.account.userAccount.fetch(maker.user);
  const tk: any = await program.account.userAccount.fetch(taker.user);
  console.log(`match tx ${sigMatch}: fills ${fills.length}, cancels ${JSON.stringify(cancels.map((c: any) => ({ user: c.user.toBase58(), reason: c.reason, remaining: c.remainingLots.toString() })))}`);
  console.log(`maker open_ask_lots ${mk.perps[0].openAskLots.toString()}, base ${mk.perps[0].baseLots.toString()}; taker base ${tk.perps[0].baseLots.toString()}`);
  const ok = fills.length === 0 && cancels.length === 1 && cancels[0].reason === 3 && cancels[0].user.equals(maker.user) && mk.perps[0].openAskLots.toNumber() === 0 && tk.perps[0].baseLots.toNumber() === 0;
  record("v05_expiring_ask_placed", sigPlace, { priceTicks: px, lots: 10, expiresAt });
  record("v05_expired_ask_cancelled_not_filled", sigMatch, { fills: fills.length, cancelReason: cancels[0]?.reason, ok });
  console.log(ok ? "PASS: expired order cancelled (reason 3), nothing filled, reservation released" : "FAIL");
  process.exit(ok ? 0 : 1);
}
console.log("gave up after 3 attempts");
process.exit(1);
