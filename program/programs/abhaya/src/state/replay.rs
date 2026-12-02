use anchor_lang::prelude::*;

/// Prices and clock for replay assets ("Replay 10 Oct 2025"). Written only by the
/// replay authority from public 1-minute candles (Coinbase primary, Binance cross-check).
/// Never read by live markets.
#[account(zero_copy)]
#[derive(Debug)]
pub struct ReplayOracle {
    pub authority: Pubkey,
    /// Replay clock: the historical time being replayed (unix s).
    pub replay_ts: i64,
    /// Real time of the last push.
    pub last_push_ts: i64,
    /// Indexed by asset id (only replay assets used).
    pub prices_e6: [u64; 4],
    pub conf_e6: [u64; 4],
    /// Historical candle time each price came from.
    pub source_ts: [i64; 4],
    /// sha256 of the candle file the replay feeder reads.
    pub source_hash: [u8; 32],
    /// Replay seconds per real second (informational).
    pub speed: u32,
    pub bump: u8,
    pub _pad: [u8; 3],
    pub _reserved: [u8; 64],
}

const _: () = assert!(core::mem::size_of::<ReplayOracle>() == 32 + 16 + 96 + 32 + 8 + 64);
