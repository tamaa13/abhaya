// Devnet proof for close_market (v0.2.1). Run by the KEEPER (its key signs and pays):
//   CLOSE_KEEPER_KEYPAIR=<path> ABHAYA_RPC=<rpc> node scripts/devnet/close_demo.ts
// 1. close a market with open interest  -> refused (MarketHasHolders), tx lands with skipPreflight
// 2. close a market with resting orders -> refused (MarketHasHolders)
// 3. list a fresh far-strike market, close it while empty -> success, MarketClosed, rent back
import { AnchorProvider, Program, Wallet, BN } from "@anchor-lang/core";
import { Connection, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import idl from "../../client/src/idl/abhaya.json" with { type: "json" };
import { RPC, configPda, marketPda, loadKeypair, record } from "./common.ts";

const keeper = loadKeypair(process.env.CLOSE_KEEPER_KEYPAIR!);
const connection = new Connection(RPC, "confirmed");
const provider = new AnchorProvider(connection, new Wallet(keeper), { commitment: "confirmed" });
const program = new Program(idl as any, provider);
const errName = (code: number) => (idl as any).errors.find((e: any) => e.code === code)?.name ?? `code ${code}`;

async function sendClose(market: PublicKey, label: string, expectOk: boolean) {
  const tx: Transaction = await program.methods.closeMarket()
    .accountsPartial({ keeper: keeper.publicKey, config: configPda(), market, rentReceiver: keeper.publicKey }).transaction();
  tx.feePayer = keeper.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(keeper);
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await connection.confirmTransaction(sig, "confirmed");
  const r = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const err: any = r?.meta?.err;
  const code = err?.InstructionError?.[1]?.Custom;
  const outcome = err ? `refused: ${errName(code)}` : "closed";
  console.log(`${label}: ${outcome} (expected ${expectOk ? "closed" : "refused"})`);
  record(label, sig, { market: market.toBase58(), outcome });
  if (!!err === expectOk) throw new Error(`unexpected outcome for ${label}`);
}

const now = Math.floor(Date.now() / 1000);
const all = await program.account.market.all();
const live = all.filter((x: any) => x.account.side !== 0 && x.account.status === 0 && x.account.expiryTs.toNumber() > now + 600);
const withOi = live.find((x: any) => x.account.openPairs.toNumber() > 0);
const withOrders = live.find((x: any) => x.account.openPairs.toNumber() === 0 && x.account.bidCount + x.account.askCount > 0);
if (!withOi || !withOrders) throw new Error("no suitable markets found");
await sendClose(withOi.publicKey, "close_refused_open_interest", false);
await sendClose(withOrders.publicKey, "close_refused_resting_orders", false);

// a fresh, empty, far-strike market (odd expiry second so no ladder quotes it)
const expiry = BigInt(now + 3 * 86_400 + 17);
const strike = 10_000_000n; // SOL below $10
const fresh = marketPda(0, 2, strike, expiry);
const sigInit = await program.methods
  .initMarket({ asset: 0, side: 2, strikeE6: new BN(strike.toString()), expiryTs: new BN(expiry.toString()), series: 3, sigmaOverrideBps: 0 })
  .accountsPartial({ keeper: keeper.publicKey, payer: keeper.publicKey, config: configPda(), market: fresh, systemProgram: SystemProgram.programId })
  .rpc();
record("close_demo_list_empty_market", sigInit, { market: fresh.toBase58() });
const rent = (await connection.getAccountInfo(fresh))!.lamports;
const before = await connection.getBalance(keeper.publicKey);
await sendClose(fresh, "close_empty_market", true);
console.log("rent returned to keeper (lamports):", rent, "keeper delta (incl. fee):", (await connection.getBalance(keeper.publicKey)) - before);
process.exit(0);
