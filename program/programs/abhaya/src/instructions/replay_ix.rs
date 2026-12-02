//! Replay oracle ("Replay 10 Oct 2025"): written only by the replay authority.
use crate::{args::*, constants::*, error::AbhayaError, events::*, state::*};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct InitReplayOracle<'info> {
    pub replay_authority: Signer<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump, has_one = replay_authority @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(init, payer = payer, space = 8 + core::mem::size_of::<ReplayOracle>(), seeds = [REPLAY_ORACLE_SEED], bump)]
    pub replay_oracle: AccountLoader<'info, ReplayOracle>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_replay_oracle(ctx: Context<InitReplayOracle>) -> Result<()> {
    let mut r = ctx.accounts.replay_oracle.load_init()?;
    r.authority = ctx.accounts.replay_authority.key();
    r.bump = ctx.bumps.replay_oracle;
    Ok(())
}

#[derive(Accounts)]
pub struct PushReplayPrice<'info> {
    pub replay_authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump, has_one = replay_authority @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, seeds = [REPLAY_ORACLE_SEED], bump)]
    pub replay_oracle: AccountLoader<'info, ReplayOracle>,
}

/// Advance the replay clock and set replay prices. The clock can only move forward;
/// it may jump back only via `reset = true` (new replay session) when no replay market is open
/// (enforced off-chain by the replay feeder; markets carry their own expiry).
pub fn handle_push_replay_price(ctx: Context<PushReplayPrice>, args: ReplayPriceArgs, reset: bool) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let mut r = ctx.accounts.replay_oracle.load_mut()?;
    require!(reset || args.replay_ts >= r.replay_ts, AbhayaError::ReplayClockBackwards);
    for a in [ASSET_SOL_REPLAY as usize, ASSET_BTC_REPLAY as usize] {
        require!(args.prices_e6[a] > 0, AbhayaError::BadPrice);
    }
    r.replay_ts = args.replay_ts;
    r.last_push_ts = now;
    r.prices_e6 = args.prices_e6;
    r.conf_e6 = args.conf_e6;
    r.source_ts = args.source_ts;
    r.source_hash = args.source_hash;
    r.speed = args.speed;
    emit!(ReplayPriceUpdated { replay_ts: args.replay_ts, prices_e6: args.prices_e6, source_hash: args.source_hash });
    Ok(())
}
