/**
 * LOCALNET ONLY: simulate a price move by repointing an asset's oracle (admin set_asset) to the
 * synthetic crash account written by oracle-accounts.ts (CRASH_PCT). `--restore` points it back.
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/crash.ts SOL [--restore]
 */
import { AnchorProvider, BN, Program, Wallet } from '@anchor-lang/core';
import { ComputeBudgetProgram, Transaction } from '@solana/web3.js';
import { signAndSendIdempotent } from '../../src/lib/send.ts';
import type { Asset } from '@abhaya/shared';
import { PYTH_FEED_IDS } from '@abhaya/shared';
import idlJson from '../../src/chain/idl/abhaya.json' with { type: 'json' };
import type { Abhaya } from '../../src/chain/idl/abhaya.ts';
import { configPda } from '../../src/chain/layout.ts';
import { decodeAccount } from '../../src/chain/zc.ts';
import { connectGuarded } from '../../src/lib/cluster.ts';
import { readPriceUpdate, sponsoredFeedAddress } from '../../src/lib/sponsored.ts';
import { crashOracleAddress, localKey } from './common.ts';

const asset = (process.argv[2] ?? 'SOL') as Asset;
const restore = process.argv.includes('--restore');
const { conn, cluster } = await connectGuarded();
if (cluster !== 'localnet') throw new Error('localnet only');
const admin = localKey('localnet-admin');
const program = new Program<Abhaya>(idlJson as unknown as Abhaya, new AnchorProvider(conn, new Wallet(admin), { commitment: 'confirmed' }));
const config = configPda();
const id = asset === 'SOL' ? 0 : 1;
const cur = (decodeAccount<Record<string, unknown>>('Config', (await conn.getAccountInfo(config))!.data).assets as Array<Record<string, unknown>>)[id]!;
const oracle = restore ? sponsoredFeedAddress(asset) : crashOracleAddress(asset);
const ix = await program.methods
  .setAsset(id, {
    oracle,
    feedId: Array.from(Buffer.from(PYTH_FEED_IDS[asset].slice(2), 'hex')),
    lotsPerUnit: new BN((cur.lots_per_unit as bigint).toString()),
    tickE6: new BN((cur.tick_e6 as bigint).toString()),
    sigmaBps: cur.sigma_bps as number,
    rangeBps: cur.range_bps as number,
    bufferBps: cur.buffer_bps as number,
    floorBps: cur.floor_bps as number,
    haircutBps: cur.haircut_bps as number,
    strikeEpsBps: cur.strike_eps_bps as number,
    maxOracleAgeSec: cur.max_oracle_age_sec as number,
    fundingCapPpm: cur.funding_cap_ppm as number,
    gridN: cur.grid_n as number,
  })
  .accountsPartial({ admin: admin.publicKey, config, oracle })
  .instruction();
const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix);
tx.feePayer = admin.publicKey;
const sig = await signAndSendIdempotent(tx, [admin], conn);
const px = (await readPriceUpdate(conn, asset, oracle)).price;
console.log(`${asset} oracle -> ${oracle.toBase58()} (price ${px})`, sig);
