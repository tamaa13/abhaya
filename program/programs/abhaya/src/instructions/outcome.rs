//! Outcome settlement (permissionless, Pyth price at T; replay: ReplayOracle) and claims.
use crate::{constants::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

#[derive(Accounts)]
pub struct SettleOutcome<'info> {
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    /// Full-verified update for the market's feed with publish_time >= T.
    pub price_update: Account<'info, PriceUpdateV2>,
}

pub fn handle_settle_outcome(_ctx: Context<SettleOutcome>) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

#[derive(Accounts)]
pub struct SettleReplayOutcome<'info> {
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    #[account(seeds = [REPLAY_ORACLE_SEED], bump)]
    pub replay_oracle: AccountLoader<'info, ReplayOracle>,
}

pub fn handle_settle_replay_outcome(_ctx: Context<SettleReplayOutcome>) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    #[account(mut)]
    pub user: AccountLoader<'info, UserAccount>,
}

/// Permissionless crank: pay a settled leg into the user's collateral, release their resting
/// orders on the market, free the leg slot.
pub fn handle_claim(_ctx: Context<Claim>) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}
