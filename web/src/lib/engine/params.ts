// MOCK MIRROR of the on-chain engine's parameters (DESIGN.md §4 and §12). The web app computes previews with these
// until ab-program publishes its client; then the numbers come from the Market accounts and this file goes away.

export type Asset = "SOL" | "BTC";

export type MarketParams = {
  asset: Asset;
  name: string;
  /** margin scenario range: the engine reprices the account at 7 prices across ±range */
  range: number;
  /** buffer added to the worst scenario loss, as a share of notional */
  buffer: number;
  /** floor on initial margin as a share of notional: sets the leverage cap with protection */
  floor: number;
  maxLeverage: number;
  maxLeverageProtected: number;
  /** annualised volatility the outcome model prices with (an admin parameter in the MVP) */
  sigma: number;
  /** distance between protection strikes, as a share of price */
  strikeStep: number;
  priceDecimals: number;
  sizeDecimals: number;
};

export const MARKETS: Record<Asset, MarketParams> = {
  SOL: {
    asset: "SOL",
    name: "Solana",
    range: 0.075,
    buffer: 0.025,
    floor: 0.05,
    maxLeverage: 10,
    maxLeverageProtected: 20,
    sigma: 0.7,
    strikeStep: 0.025,
    priceDecimals: 2,
    sizeDecimals: 2,
  },
  BTC: {
    asset: "BTC",
    name: "Bitcoin",
    range: 0.0375,
    buffer: 0.0125,
    floor: 0.025,
    maxLeverage: 20,
    maxLeverageProtected: 40,
    sigma: 0.45,
    strikeStep: 0.0125,
    priceDecimals: 0,
    sizeDecimals: 4,
  },
};

/** the 7 scenario points, as multiples of a market's range */
export const SCENARIOS = [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1] as const;
/** haircut on a protection contract's value when it counts as collateral */
export const HAIRCUT = 0.1;
/** maintenance margin as a share of initial margin */
export const MM_RATIO = 0.5;
/** what the market maker adds to the model value when you buy one contract (each pays 1 USDC) */
export const SPREAD = 0.01;
/** default protection size: contracts per USDC of notional = range × this */
export const COVER = 1.3;

export const YEAR_MS = 365 * 24 * 3600 * 1000;
export const DAY_MS = 24 * 3600 * 1000;
