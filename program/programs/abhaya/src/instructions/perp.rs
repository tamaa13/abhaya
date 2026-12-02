//! Perp-only cranks: funding (hourly, permissionless) and liquidation (permissionless).
use crate::{constants::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

#[derive(Accounts)]
pub struct CrankFunding<'info> {
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    /// CHECK: must equal config.assets[market.asset].oracle (PriceUpdateV2 or ReplayOracle).
    pub oracle: UncheckedAccount<'info>,
}

pub fn handle_crank_funding(_ctx: Context<CrankFunding>) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

#[derive(Accounts)]
pub struct Liquidate<'info> {
    /// Owner of the liquidator sub-account.
    pub liquidator_owner: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, constraint = liquidator.load()?.owner == liquidator_owner.key() @ AbhayaError::Unauthorized)]
    pub liquidator: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub target: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub perp_market: AccountLoader<'info, Market>,
    #[account(mut, seeds = [VAULT_SEED], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [INSURANCE_SEED], bump)]
    pub insurance: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    // remaining_accounts: margin context for target and liquidator.
}

/// Target E < MM: cancel target's perp orders on this market, transfer up to `max_lots`
/// of the perp to the liquidator at the oracle price; liq fee half to liquidator, half to
/// insurance; insurance covers any negative equity left.
pub fn handle_liquidate<'info>(_ctx: Context<'info, Liquidate<'info>>, _max_lots: u64) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}
