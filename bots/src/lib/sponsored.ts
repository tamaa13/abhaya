/**
 * Read Pyth-sponsored push-feed accounts (PriceUpdateV2) on Solana. No Pyth API key needed:
 * Pyth keeps these accounts updated on devnet and mainnet.
 *
 * Address = PDA of the Pyth push-oracle program with seeds [shard_id: u16 LE, feed_id: [u8; 32]].
 * Account owner = Pyth Solana Receiver (rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ).
 * Layout (Anchor): disc[8] | write_authority[32] | verification_level (Partial{u8}=2B | Full=1B)
 *   | feed_id[32] | price i64 | conf u64 | exponent i32 | publish_time i64 | prev_publish_time i64
 *   | ema_price i64 | ema_conf u64 | posted_slot u64
 */
import { Connection, PublicKey } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { PYTH_FEED_IDS } from '@abhaya/shared';

export const PYTH_PUSH_ORACLE = new PublicKey('pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT');
export const PYTH_RECEIVER = new PublicKey('rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ');

export function sponsoredFeedAddress(asset: Asset, shard = 0): PublicKey {
  const s = Buffer.alloc(2);
  s.writeUInt16LE(shard);
  const id = Buffer.from(PYTH_FEED_IDS[asset].slice(2), 'hex');
  return PublicKey.findProgramAddressSync([s, id], PYTH_PUSH_ORACLE)[0];
}

export interface PriceUpdateV2 {
  feedId: string;
  verification: 'full' | 'partial';
  price: number;
  conf: number;
  expo: number;
  publishTime: number;
  prevPublishTime: number;
  emaPrice: number;
  postedSlot: bigint;
}

export function decodePriceUpdateV2(data: Buffer): PriceUpdateV2 {
  let o = 8 + 32;
  const tag = data.readUInt8(o);
  o += tag === 0 ? 2 : 1;
  const feedId = `0x${data.subarray(o, o + 32).toString('hex')}`;
  o += 32;
  const price = data.readBigInt64LE(o);
  const conf = data.readBigUInt64LE(o + 8);
  const expo = data.readInt32LE(o + 16);
  const publishTime = Number(data.readBigInt64LE(o + 20));
  const prevPublishTime = Number(data.readBigInt64LE(o + 28));
  const emaPrice = data.readBigInt64LE(o + 36);
  const postedSlot = data.readBigUInt64LE(o + 52);
  const scale = 10 ** expo;
  return {
    feedId,
    verification: tag === 0 ? 'partial' : 'full',
    price: Number(price) * scale,
    conf: Number(conf) * scale,
    expo,
    publishTime,
    prevPublishTime,
    emaPrice: Number(emaPrice) * scale,
    postedSlot,
  };
}

export async function readSponsoredFeed(conn: Connection, asset: Asset): Promise<PriceUpdateV2> {
  return readPriceUpdate(conn, asset, sponsoredFeedAddress(asset));
}

/** Read any receiver-owned PriceUpdateV2 for `asset` (e.g. the account Config points to). */
export async function readPriceUpdate(conn: Connection, asset: Asset, addr: PublicKey): Promise<PriceUpdateV2> {
  const info = await conn.getAccountInfo(addr, 'confirmed');
  if (!info) throw new Error(`price account ${asset} ${addr.toBase58()} not found on this cluster`);
  if (!info.owner.equals(PYTH_RECEIVER)) throw new Error(`${addr.toBase58()} owner is ${info.owner.toBase58()}, not the Pyth receiver`);
  const u = decodePriceUpdateV2(info.data);
  if (u.feedId !== PYTH_FEED_IDS[asset]) throw new Error(`${addr.toBase58()} holds feed ${u.feedId}, expected ${PYTH_FEED_IDS[asset]}`);
  return u;
}
