//! Order entry: place_order, place_orders (batch), cancel_order, cancel_all, place_protected.
use crate::{args::*, constants::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct PlaceOrder<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, has_one = owner @ AbhayaError::Unauthorized)]
    pub user: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    // remaining_accounts: margin context (oracles + Markets of every position) and the
    // UserAccounts of makers this order may cross.
}

pub fn handle_place_order<'info>(_ctx: Context<'info, PlaceOrder<'info>>, _args: OrderArgs) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

/// Batch for market makers: up to MAX_BATCH_ORDERS orders on one market, one margin check.
pub fn handle_place_orders<'info>(_ctx: Context<'info, PlaceOrder<'info>>, orders: Vec<OrderArgs>) -> Result<()> {
    require!(orders.len() <= MAX_BATCH_ORDERS as usize, AbhayaError::TooManyOrders);
    err!(AbhayaError::NotImplemented)
}

#[derive(Accounts)]
pub struct CancelOrder<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner @ AbhayaError::Unauthorized)]
    pub user: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
}

/// Cancel by order_id, or by client_order_id when order_id == 0.
pub fn handle_cancel_order(_ctx: Context<CancelOrder>, _order_id: u64, _client_order_id: u64) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

pub fn handle_cancel_all(_ctx: Context<CancelOrder>) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}

#[derive(Accounts)]
pub struct PlaceProtected<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, has_one = owner @ AbhayaError::Unauthorized)]
    pub user: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub perp_market: AccountLoader<'info, Market>,
    #[account(mut)]
    pub outcome_market: AccountLoader<'info, Market>,
    // remaining_accounts: margin context + maker UserAccounts for both books.
}

/// Atomic perp + protection: outcome order first, then the perp order, one margin check.
pub fn handle_place_protected<'info>(
    _ctx: Context<'info, PlaceProtected<'info>>,
    _perp: OrderArgs,
    _outcome: OrderArgs,
) -> Result<()> {
    err!(AbhayaError::NotImplemented)
}
