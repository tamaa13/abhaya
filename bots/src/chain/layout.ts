/**
 * Program layout per program/INTERFACE.md v0 (2 Dec 2026): PDAs, enum codes, units, and
 * the UserAccount decoder (fixed offsets, used with getProgramAccounts memcmp filters).
 * The Market header decoder waits for the committed IDL (offsets "will be in the IDL").
 */
import { PublicKey } from '@solana/web3.js';
import type { Asset, ExpirySeries, OutcomeSide } from '@abhaya/shared';

export const PROGRAM_ID = new PublicKey(process.env.ABHAYA_PROGRAM_ID ?? 'VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK');

// ---------- enum codes ----------
export function assetId(asset: Asset, replay: boolean): number {
  return (asset === 'SOL' ? 0 : 1) + (replay ? 2 : 0);
}
export function assetFromId(id: number): { asset: Asset; replay: boolean } {
  if (id < 0 || id > 3) throw new RangeError(`bad asset id ${id}`);
  return { asset: id % 2 === 0 ? 'SOL' : 'BTC', replay: id >= 2 };
}
export const SIDE_CODE = { perp: 0, above: 1, below: 2 } as const;
export function sideFromCode(c: number): OutcomeSide | 'perp' {
  if (c === 0) return 'perp';
  if (c === 1) return 'above';
  if (c === 2) return 'below';
  throw new RangeError(`bad side code ${c}`);
}
export const SERIES_CODE: Readonly<Record<ExpirySeries | 'replay' | 'perp', number>> = {
  perp: 0,
  'predict-hourly': 1,
  'protect-daily': 2,
  'protect-weekly': 3,
  'demo-10m': 4,
  replay: 5,
};

// ---------- units ----------
export const E6 = 1_000_000;
export interface MarketUnits {
  tickE6: bigint;
  lotsPerUnit: bigint;
}
export const PERP_UNITS: Readonly<Record<Asset, MarketUnits>> = {
  SOL: { tickE6: 1_000n, lotsPerUnit: 1_000n },
  BTC: { tickE6: 100_000n, lotsPerUnit: 10_000n },
};
export const OUTCOME_UNITS: MarketUnits = { tickE6: 10_000n, lotsPerUnit: 1n };

/** USD → micro-USD, rounded to nearest (prices / strikes are exact decimals in practice). */
export function toE6(usd: number): bigint {
  return BigInt(Math.round(usd * E6));
}
export function fromE6(v: bigint | number): number {
  return Number(v) / E6;
}
/** Price → ticks. Bids round down, asks round up, so a quote never improves by rounding. */
export function priceToTicks(price: number, u: MarketUnits, side: 'bid' | 'ask'): bigint {
  const e6 = price * E6;
  const t = e6 / Number(u.tickE6);
  return BigInt(side === 'bid' ? Math.floor(t + 1e-9) : Math.ceil(t - 1e-9));
}
export function ticksToPrice(ticks: bigint, u: MarketUnits): number {
  return fromE6(ticks * u.tickE6);
}
/** Size (base units or contracts) → lots, rounded down. */
export function sizeToLots(size: number, u: MarketUnits): bigint {
  return BigInt(Math.floor(size * Number(u.lotsPerUnit) + 1e-9));
}
export function lotsToSize(lots: bigint, u: MarketUnits): number {
  return Number(lots) / Number(u.lotsPerUnit);
}

// ---------- PDAs ----------
const enc = (s: string) => Buffer.from(s, 'utf8');
function u16le(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
function u64le(n: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
}
function i64le(n: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(n);
  return b;
}
const pda = (seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];

export const configPda = () => pda([enc('config')]);
export const usdcMintPda = () => pda([enc('usdc_mint')]);
export const vaultPda = () => pda([enc('vault')]);
export const insurancePda = () => pda([enc('insurance')]);
export const replayOraclePda = () => pda([enc('replay_oracle')]);
export function userPda(owner: PublicKey, subId: number): PublicKey {
  return pda([enc('user'), owner.toBuffer(), u16le(subId)]);
}
export function marketPda(asset: Asset, replay: boolean, side: OutcomeSide | 'perp', strikeE6: bigint, expiryTs: bigint): PublicKey {
  return pda([enc('market'), Buffer.from([assetId(asset, replay)]), Buffer.from([SIDE_CODE[side]]), u64le(strikeE6), i64le(expiryTs)]);
}
export function perpMarketPda(asset: Asset, replay: boolean): PublicKey {
  return marketPda(asset, replay, 'perp', 0n, 0n);
}

// ---------- UserAccount (1_120 bytes) ----------
export const USER_ACCOUNT_SIZE = 1120;
export const USER_OFFSETS = {
  owner: 8,
  subId: 40,
  hasPerp: 42,
  replay: 43,
  bump: 44,
  legCount: 45,
  collateral: 48,
  locked: 56,
  totalDeposited: 64,
  totalWithdrawn: 72,
  rollMaxPremium: 80,
  perps: 96,
  legs: 288,
} as const;
const PERP_SIZE = 48;
const LEG_SIZE = 96;

export interface PerpPositionRaw {
  assetId: number;
  baseLots: bigint;
  quoteE6: bigint;
  fundingSnapshot: bigint;
  openBidLots: bigint;
  openAskLots: bigint;
  realizedPnlE6: bigint;
}
export interface OutcomePositionRaw {
  market: PublicKey;
  qty: bigint;
  lockedQty: bigint;
  costE6: bigint;
  strikeE6: bigint;
  expiryTs: bigint;
  openBidLots: bigint;
  openAskLots: bigint;
  assetId: number;
  side: number;
}
export interface UserAccountRaw {
  owner: PublicKey;
  subId: number;
  hasPerp: boolean;
  replay: boolean;
  legCount: number;
  collateralE6: bigint;
  lockedE6: bigint;
  totalDepositedE6: bigint;
  totalWithdrawnE6: bigint;
  rollMaxPremiumE6: bigint;
  perps: PerpPositionRaw[];
  legs: OutcomePositionRaw[];
}

export function decodeUserAccount(d: Buffer): UserAccountRaw {
  if (d.length < USER_ACCOUNT_SIZE) throw new RangeError(`UserAccount too short: ${d.length}`);
  const O = USER_OFFSETS;
  const perps: PerpPositionRaw[] = [];
  for (let i = 0; i < 4; i++) {
    const o = O.perps + i * PERP_SIZE;
    perps.push({
      assetId: i,
      baseLots: d.readBigInt64LE(o),
      quoteE6: d.readBigInt64LE(o + 8),
      fundingSnapshot: d.readBigInt64LE(o + 16),
      openBidLots: d.readBigUInt64LE(o + 24),
      openAskLots: d.readBigUInt64LE(o + 32),
      realizedPnlE6: d.readBigInt64LE(o + 40),
    });
  }
  const legs: OutcomePositionRaw[] = [];
  for (let i = 0; i < 8; i++) {
    const o = O.legs + i * LEG_SIZE;
    const market = new PublicKey(d.subarray(o, o + 32));
    if (market.equals(PublicKey.default)) continue; // unused slots are zeroed
    legs.push({
      market,
      qty: d.readBigInt64LE(o + 32),
      lockedQty: d.readBigUInt64LE(o + 40),
      costE6: d.readBigInt64LE(o + 48),
      strikeE6: d.readBigUInt64LE(o + 56),
      expiryTs: d.readBigInt64LE(o + 64),
      openBidLots: d.readBigUInt64LE(o + 72),
      openAskLots: d.readBigUInt64LE(o + 80),
      assetId: d.readUInt8(o + 88),
      side: d.readUInt8(o + 89),
    });
  }
  return {
    owner: new PublicKey(d.subarray(O.owner, O.owner + 32)),
    subId: d.readUInt16LE(O.subId),
    hasPerp: d.readUInt8(O.hasPerp) === 1,
    replay: d.readUInt8(O.replay) === 1,
    legCount: d.readUInt8(O.legCount),
    collateralE6: d.readBigInt64LE(O.collateral),
    lockedE6: d.readBigUInt64LE(O.locked),
    totalDepositedE6: d.readBigUInt64LE(O.totalDeposited),
    totalWithdrawnE6: d.readBigUInt64LE(O.totalWithdrawn),
    rollMaxPremiumE6: d.readBigUInt64LE(O.rollMaxPremium),
    perps,
    legs,
  };
}

/** Entry price of a perp position: entry = −quote / base, in USD per whole unit. */
export function perpEntry(p: PerpPositionRaw, u: MarketUnits): number {
  if (p.baseLots === 0n) return 0;
  return (-Number(p.quoteE6) / E6) / lotsToSize(p.baseLots, u);
}
