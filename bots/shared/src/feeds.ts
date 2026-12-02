export type Asset = 'SOL' | 'BTC';

/**
 * Pyth price feed IDs (same on every chain). Verified 2 Dec 2026 against
 * https://hermes.pyth.network/v2/price_feeds?query=SOL&asset_type=crypto (symbol Crypto.SOL/USD)
 * and ...?query=BTC (symbol Crypto.BTC/USD).
 */
export const PYTH_FEED_IDS: Readonly<Record<Asset, `0x${string}`>> = {
  SOL: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
  BTC: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
};
