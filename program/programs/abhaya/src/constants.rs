use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const USDC_MINT_SEED: &[u8] = b"usdc_mint";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const INSURANCE_SEED: &[u8] = b"insurance";
#[constant]
pub const MARKET_SEED: &[u8] = b"market";
#[constant]
pub const USER_SEED: &[u8] = b"user";

/// USDC decimals (mock USDC on devnet).
#[constant]
pub const USDC_DECIMALS: u8 = 6;
/// Faucet cap per call (devnet only): 10_000 USDC.
#[constant]
pub const FAUCET_MAX_E6: u64 = 10_000_000_000u64;
/// Admin may pause a market only if its oracle is older than this.
#[constant]
pub const PAUSE_MIN_STALE_SEC: i64 = 1_800;
/// σ older than this pauses new risk that relies on the outcome model (SigmaStale).
/// Maintenance/liquidation keeps using the last σ (never the book).
#[constant]
pub const MAX_SIGMA_AGE_SEC: i64 = 6 * 3_600;
/// Auto-roll window: the keeper may roll only in the last min(6 h, life/4) before expiry (v0.5; was 1 h).
#[constant]
pub const ROLL_WINDOW_MAX_SEC: i64 = 6 * 3_600;
/// An unsettled (empty) outcome market cannot be closed in the last 5 minutes before expiry.
#[constant]
pub const CLOSE_UNSETTLED_BEFORE_EXPIRY_SEC: i64 = 300;
/// Max orders in one place_orders call.
#[constant]
pub const MAX_BATCH_ORDERS: u8 = 8;

/// Pyth feed ids (same on devnet and mainnet).
#[constant]
pub const SOL_USD_FEED_ID: [u8; 32] = hex32("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d");
#[constant]
pub const BTC_USD_FEED_ID: [u8; 32] = hex32("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43");

const fn hex32(s: &str) -> [u8; 32] {
    let b = s.as_bytes();
    let mut out = [0u8; 32];
    let mut i = 0;
    while i < 32 {
        out[i] = (nib(b[2 * i]) << 4) | nib(b[2 * i + 1]);
        i += 1;
    }
    out
}
const fn nib(c: u8) -> u8 {
    match c {
        b'0'..=b'9' => c - b'0',
        b'a'..=b'f' => c - b'a' + 10,
        _ => panic!("bad hex"),
    }
}
