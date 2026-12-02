/**
 * What the bots need from the on-chain engine. Bot logic codes against this interface;
 * the Anchor adapter (src/chain/anchor.ts, once ab-program publishes the IDL) is a thin
 * translation layer. SimEngine (src/chain/sim.ts) implements it in memory for tests and
 * --dry-run ONLY; it is never used for the demo.
 *
 * Units here are human units (USD prices, base-asset sizes, outcome contracts). The adapter
 * converts to the program's fixed-point integers.
 */
import type { Asset, ExpirySeries, OutcomeSide } from '@abhaya/shared';

export type Series = ExpirySeries | 'replay';

export interface PerpMarket {
  kind: 'perp';
  id: string;
  asset: Asset;
  replay: boolean;
  /** Unix seconds of the last funding crank. */
  lastFundingTs: number;
}

export interface OutcomeMarket {
  kind: 'outcome';
  id: string;
  asset: Asset;
  side: OutcomeSide;
  strike: number;
  expiry: number;
  series: Series;
  replay: boolean;
  /** Per-market σ override, if any. */
  sigma?: number;
  settled: boolean;
  settlementPrice?: number;
  /** Rent can be reclaimed (settled, no open orders, all positions claimed). */
  closable?: boolean;
}

export type Market = PerpMarket | OutcomeMarket;

export interface NewOutcomeMarket {
  asset: Asset;
  side: OutcomeSide;
  strike: number;
  expiry: number;
  series: Series;
  replay?: boolean;
  /** Per-market σ override (replay markets use the fixture's pre-event realized vol). */
  sigma?: number;
}

export type BookSide = 'bid' | 'ask';

export interface Level {
  price: number;
  size: number;
}

/** For outcome markets, prices are YES prices in [0, 1] (merged YES/NO book). */
export interface BookSnapshot {
  marketId: string;
  bids: Level[];
  asks: Level[];
}

export interface QuoteOrder {
  side: BookSide;
  price: number;
  size: number;
  /** Bot-chosen id so fills can be attributed to a quote level. */
  clientId: number;
}

export interface OutcomePosition {
  marketId: string;
  yes: number;
  no: number;
}

export interface AccountSnapshot {
  address: string;
  owner: string;
  collateral: number;
  perp?: { marketId: string; asset: Asset; size: number; entry: number; fundingOwed: number };
  outcomes: OutcomePosition[];
  /** On-chain auto-roll opt-in, if the program supports it. */
  autoRoll?: { enabled: boolean; maxPremiumPerContract: number };
}

/** A price the program will accept for settling outcomes of `asset` expiring at `expiry`. */
export interface SettlementPrice {
  asset: Asset;
  expiry: number;
  /**
   * 'pyth-sponsored': the Pyth-sponsored PriceUpdateV2 account (`priceAccount`), with
   *   publish_time ≥ expiry (the first one the keeper sees).
   * 'replay': the program's ReplayOracle for `asset` (replay markets only).
   */
  kind: 'pyth-sponsored' | 'replay';
  priceAccount?: string;
  price: number;
  publishTime: number;
  /** publish_time > expiry + window: still a Pyth-verified price, settled with the program's `late` flag + event. */
  late: boolean;
}

export interface ReplayPricePoint {
  asset: Asset;
  price: number;
  /** Replay (historical) unix seconds: the program's replay clock. */
  replayTs: number;
}

export interface Engine {
  /** Cluster sanity: refuse to run against mainnet. */
  readonly cluster: 'devnet' | 'localnet' | 'sim';

  listMarkets(): Promise<Market[]>;
  createOutcomeMarkets(markets: NewOutcomeMarket[]): Promise<string[]>;
  closeMarket(marketId: string): Promise<string>;

  /** σ per asset (and series), written by the vol updater. */
  getSigma(asset: Asset): Promise<number>;
  setSigma(asset: Asset, sigma: number): Promise<string>;

  settleOutcomes(marketIds: string[], price: SettlementPrice): Promise<string>;
  crankFunding(perpMarketId: string): Promise<string>;

  getBook(marketId: string): Promise<BookSnapshot>;
  /** Cancel all of this bot's orders on the market and place `orders`, atomically. */
  replaceQuotes(marketId: string, orders: QuoteOrder[]): Promise<string>;
  cancelAll(marketId: string): Promise<string>;
  /**
   * The bot's own (sub-)account for this market: collateral and inventory. The MM uses
   * one sub-account per market because a UserAccount holds 1 perp + ≤8 outcomes.
   */
  ownAccount(marketId: string): Promise<AccountSnapshot>;

  listAccounts(): Promise<AccountSnapshot[]>;
  liquidate(accountAddress: string): Promise<string>;
  rollProtection(accountAddress: string, fromMarketId: string, toMarketId: string): Promise<string>;

  /** Replay mode: write the ReplayOracle(s) and advance the replay clock, one tx. */
  pushReplayPrices(points: ReplayPricePoint[]): Promise<string>;
}
