use anchor_lang::prelude::*;

pub const MAX_LEGS: usize = 8;

#[zero_copy]
#[derive(Debug, Default)]
pub struct PerpPosition {
    pub base_lots: i64,
    /// Signed cost basis: -Σ(signed fill notional). Entry price = -quote / base.
    pub quote_e6: i64,
    /// Market.cum_funding at the last funding settlement.
    pub funding_snapshot: i64,
    pub open_bid_lots: u64,
    pub open_ask_lots: u64,
    pub realized_pnl_e6: i64,
}

#[zero_copy]
#[derive(Debug, Default)]
pub struct OutcomePosition {
    /// Market PDA (Pubkey::default() = empty slot).
    pub market: Pubkey,
    /// > 0 YES contracts, < 0 NO contracts.
    pub qty: i64,
    /// Auto-roll opt-in for this leg: max net premium per roll in micro-USDC (0 = off).
    pub roll_max_premium_e6: u64,
    /// Net cash paid (display only).
    pub cost_e6: i64,
    pub strike_e6: u64,
    pub expiry_ts: i64,
    pub open_bid_lots: u64,
    pub open_ask_lots: u64,
    pub asset: u8,
    pub side: u8,
    pub _pad: [u8; 6],
}

/// One margin account (sub-account). PDA ["user", owner, sub_id u16 LE].
#[account(zero_copy)]
#[derive(Debug)]
pub struct UserAccount {
    pub owner: Pubkey,
    pub sub_id: u16,
    /// Offset 42: 1 iff any perp base_lots != 0 (for getProgramAccounts filters).
    pub has_perp: u8,
    pub _pad1: u8,
    pub bump: u8,
    pub leg_count: u8,
    pub _pad0: [u8; 2],
    /// Realized USDC balance.
    pub collateral_e6: i64,
    /// Cash reserved by resting outcome orders.
    pub locked_e6: u64,
    pub total_deposited_e6: u64,
    pub total_withdrawn_e6: u64,
    pub _reserved1: [u8; 8],
    pub _reserved0: [u8; 8],
    /// Indexed by asset id (0 SOL, 1 BTC).
    pub perps: [PerpPosition; 2],
    pub legs: [OutcomePosition; 8],
    /// Market.cum_loss_long / cum_loss_short at the last settlement, by asset.
    pub loss_snap_long: [i64; 2],
    pub loss_snap_short: [i64; 2],
    pub _reserved: [u8; 32],
}

const _: () = assert!(core::mem::size_of::<PerpPosition>() == 48);
const _: () = assert!(core::mem::size_of::<OutcomePosition>() == 96);
const _: () = assert!(core::mem::size_of::<UserAccount>() == 1016); // + 8 disc = 1024
const _: () = assert!(core::mem::offset_of!(UserAccount, has_perp) == 34); // + 8 disc = 42
