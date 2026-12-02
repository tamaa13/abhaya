/**
 * LOCALNET ONLY. Writes synthetic Pyth PriceUpdateV2 accounts for solana-test-validator
 * (`--account <address> <file>`), at the same addresses as the devnet sponsored feeds.
 *
 * Why synthetic: on a local validator nothing updates these accounts, and posting fresh
 * signed updates needs a Pyth API key (see bots/README.md). So we copy the real devnet bytes
 * (same owner = Pyth receiver, same feed id, Full verification) and patch only price,
 * publish_time and prev_publish_time. Never used on devnet.
 *
 *   node scripts/localnet/oracle-accounts.ts <outDir> <publishTimeUnix> [solPrice] [btcPrice]
 *
 * With CRASH_PCT set (e.g. -0.08) it also writes a second "crash" account per asset at a
 * deterministic address (crashOracleAddress), same feed, price × (1 + CRASH_PCT). The localnet
 * admin can repoint an asset to it with set_asset to simulate a price drop (scripts/localnet/crash.ts).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Connection } from '@solana/web3.js';
import type { PublicKey } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { readSponsoredFeed, sponsoredFeedAddress } from '../../src/lib/sponsored.ts';
import { crashOracleAddress } from './common.ts';

const [outDir, publishArg, solArg, btcArg] = process.argv.slice(2);
const crashPct = process.env.CRASH_PCT ? Number(process.env.CRASH_PCT) : null;
if (!outDir || !publishArg) throw new Error('usage: oracle-accounts.ts <outDir> <publishTimeUnix> [solPrice] [btcPrice]');
const publishTime = BigInt(publishArg);
const devnet = new Connection('https://api.devnet.solana.com', 'confirmed');

// PriceUpdateV2 (Full verification): disc 8 | write_authority 32 | tag 1 | feed_id 32 | price i64 @73
// | conf u64 @81 | expo i32 @89 | publish_time i64 @93 | prev_publish_time i64 @101 | ema_price i64 @109 ...
for (const asset of ['SOL', 'BTC'] as Asset[]) {
  const addr = sponsoredFeedAddress(asset);
  const info = await devnet.getAccountInfo(addr, 'confirmed');
  if (!info) throw new Error(`devnet ${asset} feed missing`);
  const live = await readSponsoredFeed(devnet, asset);
  if (live.verification !== 'full') throw new Error('expected Full verification layout');
  const write = (name: string, address: PublicKey, px: number) => {
    const d = Buffer.from(info.data);
    const expo = d.readInt32LE(89);
    const raw = BigInt(Math.round(px / 10 ** expo));
    d.writeBigInt64LE(raw, 73);
    d.writeBigInt64LE(publishTime, 93);
    d.writeBigInt64LE(publishTime - 1n, 101);
    d.writeBigInt64LE(raw, 109);
    const file = join(outDir, name);
    writeFileSync(
      file,
      JSON.stringify({
        pubkey: address.toBase58(),
        account: { lamports: info.lamports, data: [d.toString('base64'), 'base64'], owner: info.owner.toBase58(), executable: false, rentEpoch: 0, space: d.length },
      }),
    );
    console.log(`${asset} ${address.toBase58()} price ${px} publish_time ${publishTime} -> ${file}`);
  };
  const price = Number((asset === 'SOL' ? solArg : btcArg) ?? live.price);
  write(`pyth-${asset.toLowerCase()}.json`, addr, price);
  if (crashPct !== null) write(`pyth-${asset.toLowerCase()}-crash.json`, crashOracleAddress(asset), Number((price * (1 + crashPct)).toFixed(6)));
}
