//! Keeper auto-roll of expiring protection (stretch goal). User opts in with set_auto_roll.
use crate::{args::*, constants::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct RollProtection<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump, has_one = keeper @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub user: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub old_market: AccountLoader<'info, Market>,
    #[account(mut)]
    pub new_market: AccountLoader<'info, Market>,
    // remaining_accounts: margin context + maker UserAccounts.
}

pub fn handle_roll_protection<'info>(_ctx: Context<'info, RollProtection<'info>>, _args: RollArgs) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}
