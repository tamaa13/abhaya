// Reading the program: its accounts decoded (by Anchor, from the IDL) into the shapes the pages already use
// (lib/client/types, lib/venue/sim). Pure functions over account data; the polling lives in lib/client/chain.ts.

import { AnchorProvider, Program, type IdlAccounts } from "@anchor-lang/core";
import { Keypair, type Connection, type PublicKey } from "@solana/web3.js";
import type { ExpirySeries, MarginParams } from "@abhaya/shared";
import type { Leg, PerpPosition, PerpStats } from "@/lib/client/types";
import type { Asset } from "@/lib/engine/params";
import type { Book, OutcomeMarket } from "@/lib/venue/sim";
import { ASSET_OF, IDL, SERIES, SIDE, STATUS, USDC, type Abhaya } from "./program";

export type ConfigData = IdlAccounts<Abhaya>["config"];
export type MarketData = IdlAccounts<Abhaya>["market"];
export type UserData = IdlAccounts<Abhaya>["userAccount"];

/** numbers out of Anchor's BN / bigint / number fields (every amount here fits a double exactly) */
const num = (v: unknown): number => (typeof v === "number" ? v : Number((v as { toString(): string }).toString()));

/** an Anchor Program for reading and for building instructions. Its wallet never signs: transactions go to the relay. */
export function programFor(connection: Connection): Program<Abhaya> {
  const nobody = { publicKey: Keypair.generate().publicKey, signTransaction: async <T>(t: T) => t, signAllTransactions: async <T>(t: T[]) => t };
  return new Program<Abhaya>(IDL, new AnchorProvider(connection, nobody as never, { commitment: "confirmed" }));
}

// ── oracle: a Pyth PriceUpdateV2 account with Full verification (the devnet sponsored feeds) ────────────────────────
// discriminator 8 · write_authority 32 · verification_level 1 · feed_id 32 · price i64 · conf u64 · exponent i32 · publish_time i64
export type OracleRead = { price: number; conf: number; publishTime: number };
export function readOracle(data: Uint8Array): OracleRead | null {
  if (data.length < 101) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const scale = 10 ** v.getInt32(89, true);
  return { price: Number(v.getBigInt64(73, true)) * scale, conf: Number(v.getBigUint64(81, true)) * scale, publishTime: Number(v.getBigInt64(93, true)) };
}

// ── config: per-asset risk parameters, as the shared engine takes them ──────────────────────────────────────────────
export type AssetRisk = {
  asset: Asset;
  enabled: boolean;
  sigma: number;
  /** unix seconds the keeper last posted σ; initial checks fail with SigmaStale once it is 6 h old */
  sigmaUpdated: number;
  params: MarginParams;
  oracle: PublicKey;
  perpMarket: PublicKey;
  /** USD per price tick, and lots per whole unit, of the perp */
  tick: number;
  lotsPerUnit: number;
  maxOracleAge: number;
  /** the most the hourly funding rate may be in either direction, as a share (Config: funding_cap_ppm) */
  fundingCap: number;
};
export function assetRisk(cfg: ConfigData, id: number): AssetRisk {
  const a = cfg.assets[id];
  return {
    asset: ASSET_OF[id],
    enabled: num(a.enabled) !== 0,
    sigma: num(a.sigmaBps) / 1e4,
    sigmaUpdated: num(a.sigmaUpdatedTs),
    // (model error 1e-5 and the interval bound are constants of the program, not Config fields: INTERFACE.md §4)
    params: { scenarioRange: num(a.rangeBps) / 1e4, scenarioCount: num(a.gridN), strikeEps: num(a.strikeEpsBps) / 1e4, bufferFrac: num(a.bufferBps) / 1e4, floorFrac: num(a.floorBps) / 1e4, haircut: num(a.haircutBps) / 1e4, modelErr: 1e-5, scenarioMode: "interval" },
    oracle: a.oracle,
    perpMarket: a.perpMarket,
    tick: num(a.tickE6) / USDC,
    lotsPerUnit: num(a.lotsPerUnit),
    maxOracleAge: num(a.maxOracleAgeSec),
    fundingCap: num(a.fundingCapPpm) / 1e6,
  };
}
export const fees = (cfg: ConfigData) => ({ taker: num(cfg.takerFeeBps) / 1e4, liquidation: num(cfg.liqFeeBps) / 1e4 });

// ── markets ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** a resting order. expiresAt (program v0.5): unix seconds after which it can no longer fill; 0 = good till cancelled */
/** a resting order. `orderId`: the program's (u32); `clientOrderId`: the owner's own (a u64, so a decimal string). A
 *  cancel names either, so an owner's orders can be read from the book itself, with no read of their own. */
export type ChainOrder = { maker: PublicKey; price: number; size: number; ticks: number; lots: number; expiresAt: number; orderId: number; clientOrderId: string };

/** the orders that can still fill at `nowSec`: an expired quote is not a quote (INTERFACE v0.5, "live book") */
export const live = (orders: readonly ChainOrder[], nowSec: number): ChainOrder[] => orders.filter((o) => o.expiresAt === 0 || o.expiresAt > nowSec);

/** a market as it can be traded at `nowSec`: its book without the orders whose time has run out */
export const liveMarket = (m: ChainMarket, nowSec: number): ChainMarket => ({ ...m, bids: live(m.bids, nowSec), asks: live(m.asks, nowSec) });
export type ChainMarket = {
  address: PublicKey;
  kind: "perp" | "outcome";
  asset: Asset;
  status: "active" | "paused" | "settled";
  /** outcome markets only */
  outcome?: OutcomeMarket;
  tick: number;
  lotsPerUnit: number;
  /** resting orders, best first, with the maker's margin account (a taker must pass it to cross) */
  bids: ChainOrder[];
  asks: ChainOrder[];
  /** perp: cumulative funding per lot (1e-12 USDC) */
  cumFunding: number;
  /** perp: when funding was last cranked (unix seconds); it is due an hour later */
  lastFundingTs: number;
  /** perp: the rate that crank charged, as a share per hour (positive: longs paid shorts). Market.last_funding_rate_ppm */
  lastFundingRate: number;
  /** perp: open interest in the asset, one side (the longs' total, which the shorts' equals). Market.open_interest_lots */
  openInterest: number;
  /** a settled outcome market: the oracle price it settled on, when that price was published, and the program's late flag (published more than 120 s after the expiry) */
  settle?: { price: number; publishTime: number; late: boolean };
  /** perp, program v0.3: cumulative socialized loss per lot on each side (1e-12 USDC) */
  cumLossLong: number;
  cumLossShort: number;
};

export function chainMarket(address: PublicKey, m: MarketData): ChainMarket {
  const tick = num(m.tickE6) / USDC;
  const lotsPerUnit = num(m.lotsPerUnit);
  const side = num(m.side);
  const asset = ASSET_OF[num(m.asset)];
  const order = (o: MarketData["bids"][number]): ChainOrder => ({
    maker: o.user,
    ticks: num(o.priceTicks),
    lots: num(o.qtyLots),
    price: num(o.priceTicks) * tick,
    size: num(o.qtyLots) / lotsPerUnit,
    expiresAt: num(o.expiresAt),
    orderId: num(o.orderId),
    clientOrderId: (o.clientOrderId as { toString(): string }).toString(),
  });
  const status = num(m.status) === STATUS.settled ? "settled" : num(m.status) === STATUS.paused ? "paused" : "active";
  const out: ChainMarket = {
    address,
    kind: side === SIDE.perp ? "perp" : "outcome",
    asset,
    status,
    tick,
    lotsPerUnit,
    bids: m.bids.slice(0, num(m.bidCount)).map(order),
    asks: m.asks.slice(0, num(m.askCount)).map(order),
    cumFunding: num(m.cumFunding),
    lastFundingTs: num(m.lastFundingTs),
    lastFundingRate: num(m.lastFundingRatePpm) / 1e6,
    openInterest: num(m.openInterestLots) / lotsPerUnit,
    cumLossLong: num(m.cumLossLong),
    cumLossShort: num(m.cumLossShort),
  };
  if (side !== SIDE.perp) {
    const series = (SERIES[num(m.series)] ?? "protect-daily") as ExpirySeries;
    out.outcome = { id: address.toBase58(), asset, side: side === SIDE.above ? "above" : "below", strike: num(m.strikeE6) / USDC, expiry: num(m.expiryTs), series };
    if (status === "settled") out.settle = { price: num(m.settlePriceE6) / USDC, publishTime: num(m.settlePublishTime), late: num(m.settledLate) !== 0 };
  }
  return out;
}

/** the program's funding interval: `crank_funding` may run once this long after the last one (instructions/perp.rs) */
export const FUNDING_INTERVAL_SEC = 3600;

/** what a perp market's account says besides its book: the last funding, when the next is due, and the open interest */
export function perpStats(m: Pick<ChainMarket, "lastFundingRate" | "lastFundingTs" | "openInterest">, fundingCap: number | null): PerpStats {
  return { fundingRate: m.lastFundingRate, lastFunding: m.lastFundingTs, nextFunding: m.lastFundingTs + FUNDING_INTERVAL_SEC, fundingCap, openInterest: m.openInterest };
}

/** a market's book as the pages read it: levels with orders at one price merged */
export function bookOf(m: ChainMarket): Book {
  const merge = (orders: ChainOrder[]) => {
    const out: Book["bids"] = [];
    for (const o of orders) {
      const last = out[out.length - 1];
      if (last && Math.abs(last.price - o.price) < 1e-9) last.size += o.size;
      else out.push({ price: o.price, size: o.size });
    }
    return out;
  };
  return { bids: merge(m.bids), asks: merge(m.asks) };
}

/**
 * What a perp position owes that the program has not yet taken from collateral, in USDC: funding since the position's
 * snapshot and, since program v0.3, its own side's share of any socialized loss since its snapshot. Both indices are
 * 1e-12 USDC per lot; the loss is rounded up to a micro-USDC against the account, as the program does
 * (engine/risk.rs; the bots' mirror is src/chain/anchor.ts toSnapshot). Equity subtracts it.
 */
export function owed(lots: number, fundingSnap: number, lossSnapLong: number, lossSnapShort: number, m: Pick<ChainMarket, "cumFunding" | "cumLossLong" | "cumLossShort">): number {
  const big = (x: number) => BigInt(Math.trunc(x));
  const fundingE12 = big(lots) * (big(m.cumFunding) - big(fundingSnap));
  const lossE12 = lots > 0 ? big(lots) * (big(m.cumLossLong) - big(lossSnapLong)) : -big(lots) * (big(m.cumLossShort) - big(lossSnapShort));
  const loss = lossE12 > 0n ? Number((lossE12 + 999_999n) / 1_000_000n) / 1e6 : 0;
  return Number(fundingE12) / 1e12 + loss;
}

// ── the margin account ──────────────────────────────────────────────────────────────────────────────────────────────
export type ChainAccount = {
  collateral: number;
  locked: number;
  perps: Partial<Record<Asset, PerpPosition>>;
  legs: Leg[];
  /** markets of the legs, by address (to pass as margin accounts) */
  legMarkets: PublicKey[];
  /** what the account still owes after a bankruptcy was resolved for it (program v0.4); repaid first from what its legs pay out */
  debt: number;
  /** per asset, what its perp owes in funding and socialized loss that the program has not yet taken (Pro's tables) */
  owed: Partial<Record<Asset, number>>;
};

export function chainAccount(u: UserData, risk: Record<Asset, AssetRisk>, markets: Map<string, ChainMarket>): ChainAccount {
  const perps: ChainAccount["perps"] = {};
  const owedBy: ChainAccount["owed"] = {};
  let due = 0;
  u.perps.forEach((p, id) => {
    const lots = num(p.baseLots);
    if (!lots) return;
    const asset = ASSET_OF[id];
    const per = risk[asset].lotsPerUnit;
    // quote_e6 is the signed cost basis: entry price = −quote / base
    perps[asset] = { asset, size: lots / per, entry: (-num(p.quoteE6) / lots) * (per / USDC), openedAt: 0, bareLiquidation: null };
    const pm = markets.get(risk[asset].perpMarket.toBase58());
    if (pm) {
      const o = owed(lots, num(p.fundingSnapshot), num(u.lossSnapLong[id]), num(u.lossSnapShort[id]), pm);
      due += o;
      owedBy[asset] = o;
    }
  });
  const legs: Leg[] = [];
  const legMarkets: PublicKey[] = [];
  for (const l of u.legs) {
    const qty = num(l.qty);
    const key = l.market.toBase58();
    if (key === "11111111111111111111111111111111") continue;
    legMarkets.push(l.market);
    if (!qty) continue;
    const known = markets.get(key)?.outcome;
    const side = num(l.side) === SIDE.above ? "above" : "below";
    const market: OutcomeMarket = known ?? { id: key, asset: ASSET_OF[num(l.asset)], side, strike: num(l.strikeE6) / USDC, expiry: num(l.expiryTs), series: "protect-daily" };
    legs.push({ market, qty, cost: num(l.costE6) / USDC, openedAt: 0, roll: num(l.rollMaxPremiumE6) / USDC });
  }
  // (collateral as the margin check will see it: less what the positions owe in funding and socialized loss)
  return { collateral: num(u.collateralE6) / USDC - due, locked: num(u.lockedE6) / USDC, perps, legs, legMarkets, debt: num(u.debtE6) / USDC, owed: owedBy };
}
