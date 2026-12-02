// Bootstrap the devnet deployment: config (mock USDC, vault, insurance), SOL/BTC assets with
// the Pyth sponsored feeds, both perp markets, then hand the keeper role to ab-bots.
// Idempotent: skips steps whose accounts already exist.
//   source scripts/env.sh && node scripts/devnet/bootstrap.ts
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { setup, configPda, mintPda, vaultPda, insurancePda, marketPda, record, PYTH_SOL, PYTH_BTC, SOL_FEED, BTC_FEED, TOKEN_PROGRAM, BN } from "./common.ts";

const BOTS_KEEPER = new PublicKey(process.env.BOTS_KEEPER ?? "FgUUbMqLRokuyZbHjTyHyBNADuSRd8KSLQrarkFzoXNJ");
const { admin, connection, program } = setup();
const exists = async (k: PublicKey) => (await connection.getAccountInfo(k)) !== null;

if (!(await exists(configPda()))) {
  const sig = await program.methods
    .initConfig({ keeper: admin.publicKey, takerFeeBps: 5, liqFeeBps: 100 })
    .accountsPartial({
      admin: admin.publicKey,
      payer: admin.publicKey,
      config: configPda(),
      usdcMint: mintPda(),
      vault: vaultPda(),
      insurance: insurancePda(),
      tokenProgram: TOKEN_PROGRAM,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  record("init_config", sig, { config: configPda().toBase58(), usdcMint: mintPda().toBase58() });
}

// Constants: INTERFACE.md §4 (SOL 10x/20x, BTC 20x/40x).
const assets = [
  { id: 0, oracle: PYTH_SOL, feed: SOL_FEED, lots: 1_000, tick: 1_000, sigma: 6000, range: 750, buf: 250, age: 90 },
  { id: 1, oracle: PYTH_BTC, feed: BTC_FEED, lots: 10_000, tick: 100_000, sigma: 4000, range: 375, buf: 125, age: 120 },
];
const cfg: any = await program.account.config.fetch(configPda());
for (const a of assets) {
  if (cfg.assets[a.id].enabled !== 1) {
    const sig = await program.methods
      .setAsset(a.id, {
        oracle: a.oracle,
        feedId: Array.from(a.feed),
        lotsPerUnit: new BN(a.lots),
        tickE6: new BN(a.tick),
        sigmaBps: a.sigma,
        rangeBps: a.range,
        bufferBps: a.buf,
        floorBps: a.buf,
        haircutBps: 1000,
        strikeEpsBps: 5,
        maxOracleAgeSec: a.age,
        fundingCapPpm: 500,
        gridN: 13,
      })
      .accountsPartial({ admin: admin.publicKey, config: configPda(), oracle: a.oracle })
      .rpc();
    record(`set_asset_${a.id}`, sig);
  }
  const perp = marketPda(a.id, 0, 0n, 0n);
  if (!(await exists(perp))) {
    const sig = await program.methods
      .initMarket({ asset: a.id, side: 0, strikeE6: new BN(0), expiryTs: new BN(0), series: 0, sigmaOverrideBps: 0 })
      .accountsPartial({ keeper: admin.publicKey, payer: admin.publicKey, config: configPda(), market: perp, systemProgram: SystemProgram.programId })
      .rpc();
    record(`init_perp_${a.id}`, sig, { market: perp.toBase58() });
  }
}

const cfg2: any = await program.account.config.fetch(configPda());
if (process.env.SKIP_SET_KEEPER !== "1" && !cfg2.keeper.equals(BOTS_KEEPER)) {
  const sig = await program.methods.setKeeper(BOTS_KEEPER).accountsPartial({ admin: admin.publicKey, config: configPda() }).rpc();
  record("set_keeper", sig, { keeper: BOTS_KEEPER.toBase58() });
}
console.log("bootstrap done; config", configPda().toBase58());

// web3.js keeps a websocket open; exit explicitly
process.exit(0);
