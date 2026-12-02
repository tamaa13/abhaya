use anchor_lang::prelude::*;

pub const ORDER_BID: u8 = 0;
pub const ORDER_ASK: u8 = 1;

pub const ORDER_LIMIT: u8 = 0;
pub const ORDER_IOC: u8 = 1;
pub const ORDER_POST_ONLY: u8 = 2;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct OrderArgs {
    /// 0 = bid (buy; outcome: buy YES), 1 = ask (sell; outcome: sell YES = buy NO at 1-p).
    pub side: u8,
    pub price_ticks: u64,
    pub qty_lots: u64,
    /// 0 = Limit, 1 = IOC, 2 = PostOnly.
    pub order_type: u8,
    pub client_order_id: u64,
    pub reduce_only: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct InitConfigArgs {
    pub keeper: Pubkey,
    pub replay_authority: Pubkey,
    pub taker_fee_bps: u16,
    pub liq_fee_bps: u16,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct AssetParams {
    /// Pyth PriceUpdateV2 account (live) or ReplayOracle PDA (replay).
    pub oracle: Pubkey,
    pub feed_id: [u8; 32],
    pub lots_per_unit: u64,
    pub tick_e6: u64,
    pub sigma_bps: u32,
    pub range_bps: u32,
    pub buffer_bps: u32,
    pub floor_bps: u32,
    pub haircut_bps: u32,
    pub strike_eps_bps: u32,
    pub max_oracle_age_sec: u32,
    pub funding_cap_ppm: u32,
    /// Odd, 3..=13. Default 13.
    pub grid_n: u8,
    pub replay: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct InitMarketArgs {
    pub asset: u8,
    /// 0 = perp, 1 = above, 2 = below.
    pub side: u8,
    /// Outcome strike (micro-USD); 0 for perp.
    pub strike_e6: u64,
    /// Outcome expiry (unix s, replay clock for replay assets); 0 for perp.
    pub expiry_ts: i64,
    /// 0 perp, 1 hourly, 2 daily, 3 weekly, 4 demo10m, 5 replay.
    pub series: u8,
    /// 0 = use asset σ.
    pub sigma_override_bps: u32,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct ReplayPriceArgs {
    pub replay_ts: i64,
    pub prices_e6: [u64; 4],
    pub conf_e6: [u64; 4],
    pub source_ts: [i64; 4],
    pub source_hash: [u8; 32],
    pub speed: u32,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default)]
pub struct RollArgs {
    /// Sell the expiring leg at >= this price (ticks, YES terms) via IOC; 0 = let it settle.
    pub close_price_ticks: u64,
    /// Buy the new protection at <= this price (ticks, held-side terms) via IOC.
    pub open_price_ticks: u64,
    pub contracts: u64,
}
