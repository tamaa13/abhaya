/**
 * LOCALNET ONLY: what the program admin does on devnet, so the bots can run end to end
 * against a local validator: init_config (keeper = our keeper key), set_asset for SOL/BTC
 * (oracle = the sponsored-feed addresses, INTERFACE v0.1 §4 constants), the two perp markets,
 * and SOL for admin/keeper/mm/test-user from the local faucet. Idempotent.
 *
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/bootstrap.ts
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnchorProvider, BN, Program, Wallet } from '@anchor-lang/core';
import { ComputeBudgetProgram, Keypair, LAMPORTS_PER_SOL, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import type { Connection, TransactionInstruction } from '@solana/web3.js';
import { PYTH_FEED_IDS } from '@abhaya/shared';
import idlJson from '../../src/chain/idl/abhaya.json' with { type: 'json' };
import type { Abhaya } from '../../src/chain/idl/abhaya.ts';
import { configPda, perpMarketPda } from '../../src/chain/layout.ts';
import { sponsoredFeedAddress } from '../../src/lib/sponsored.ts';
import { connectGuarded, keyPath, keysDir, loadKeypair } from '../../src/lib/cluster.ts';

const { conn, cluster } = await connectGuarded();
if (cluster !== 'localnet') throw new Error(`bootstrap is for a local validator only (got ${cluster})`);

function localKey(name: string): Keypair {
  const p = join(keysDir(), `${name}.json`);
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return loadKeypair(p);
}
const admin = localKey('localnet-admin');
const user = localKey('localnet-user');
const keeper = loadKeypair(keyPath('keeper'));
const mm = loadKeypair(keyPath('mm'));

async function airdrop(c: Connection, k: Keypair, sol: number) {
  if ((await c.getBalance(k.publicKey)) >= sol * LAMPORTS_PER_SOL * 0.5) return;
  const sig = await c.requestAirdrop(k.publicKey, sol * LAMPORTS_PER_SOL);
  await c.confirmTransaction(sig, 'confirmed');
}
for (const k of [admin, keeper, mm, user]) await airdrop(conn, k, 100);

const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(admin), { commitment: 'confirmed' }));
const send = (ixs: TransactionInstruction[], signers: Keypair[]) => {
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ...ixs);
  tx.feePayer = signers[0]!.publicKey;
  return sendAndConfirmTransaction(conn, tx, signers, { commitment: 'confirmed' });
};
const config = configPda();

if (!(await conn.getAccountInfo(config))) {
  const ix = await program.methods.initConfig({ keeper: keeper.publicKey, takerFeeBps: 5, liqFeeBps: 100 }).accountsPartial({ admin: admin.publicKey, payer: admin.publicKey, config }).instruction();
  console.log('init_config', await send([ix], [admin]));
}

const PARAMS = {
  SOL: { id: 0, lotsPerUnit: 1000, tickE6: 1000, sigmaBps: 6000, rangeBps: 750, bufferBps: 250, floorBps: 250, maxOracleAgeSec: 90 },
  BTC: { id: 1, lotsPerUnit: 10_000, tickE6: 100_000, sigmaBps: 4000, rangeBps: 375, bufferBps: 125, floorBps: 125, maxOracleAgeSec: 120 },
} as const;
for (const asset of ['SOL', 'BTC'] as const) {
  const p = PARAMS[asset];
  const oracle = sponsoredFeedAddress(asset);
  const ix = await program.methods
    .setAsset(p.id, {
      oracle,
      feedId: Array.from(Buffer.from(PYTH_FEED_IDS[asset].slice(2), 'hex')),
      lotsPerUnit: new BN(p.lotsPerUnit),
      tickE6: new BN(p.tickE6),
      sigmaBps: p.sigmaBps,
      rangeBps: p.rangeBps,
      bufferBps: p.bufferBps,
      floorBps: p.floorBps,
      haircutBps: 1000,
      strikeEpsBps: 5,
      maxOracleAgeSec: p.maxOracleAgeSec,
      fundingCapPpm: 500,
      gridN: 13,
    })
    .accountsPartial({ admin: admin.publicKey, config, oracle })
    .instruction();
  console.log(`set_asset ${asset}`, await send([ix], [admin]));
  const market = perpMarketPda(asset);
  if (!(await conn.getAccountInfo(market))) {
    const im = await program.methods
      .initMarket({ asset: p.id, side: 0, strikeE6: new BN(0), expiryTs: new BN(0), series: 0, sigmaOverrideBps: 0 })
      .accountsPartial({ keeper: keeper.publicKey, payer: keeper.publicKey, config, market })
      .instruction();
    console.log(`init perp ${asset} ${market.toBase58()}`, await send([im], [keeper]));
  }
}
console.log(`admin ${admin.publicKey.toBase58()} keeper ${keeper.publicKey.toBase58()} mm ${mm.publicKey.toBase58()} user ${user.publicKey.toBase58()}`);
