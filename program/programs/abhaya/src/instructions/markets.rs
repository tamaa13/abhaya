//! Market lifecycle: init (keeper) and close (rent reclaim after settlement).
use crate::{args::*, constants::*, error::AbhayaError, math::fixed::ln_q32, state::*};
use anchor_lang::prelude::*;

#[derive(Accounts)]
#[instruction(args: InitMarketArgs)]
pub struct InitMarket<'info> {
    pub keeper: Signer<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump, has_one = keeper @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(
        init,
        payer = payer,
        space = 8 + core::mem::size_of::<Market>(),
        seeds = [MARKET_SEED, &[args.asset], &[args.side], &args.strike_e6.to_le_bytes(), &args.expiry_ts.to_le_bytes()],
        bump
    )]
    pub market: AccountLoader<'info, Market>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_market(ctx: Context<InitMarket>, args: InitMarketArgs) -> Result<()> {
    let a = args.asset as usize;
    require!(a < MAX_ASSETS, AbhayaError::InvalidParams);
    let now = Clock::get()?.unix_timestamp;
    let mut c = ctx.accounts.config.load_mut()?;
    let ac = c.assets[a];
    require!(ac.enabled == 1, AbhayaError::AssetDisabled);
    let mut m = ctx.accounts.market.load_init()?;
    m.asset = args.asset;
    m.side = args.side;
    m.series = args.series;
    m.replay = ac.replay;
    m.status = STATUS_ACTIVE;
    m.bump = ctx.bumps.market;
    m.layout_version = LAYOUT_VERSION;
    m.created_ts = now;
    m.next_order_id = 1;
    if args.side == SIDE_PERP {
        require!(args.strike_e6 == 0 && args.expiry_ts == 0 && args.series == SERIES_PERP, AbhayaError::InvalidParams);
        require!(ac.perp_market == Pubkey::default(), AbhayaError::InvalidParams);
        m.tick_e6 = ac.tick_e6;
        m.lots_per_unit = ac.lots_per_unit;
        m.last_funding_ts = now;
        c.assets[a].perp_market = ctx.accounts.market.key();
    } else {
        require!(args.side == SIDE_ABOVE || args.side == SIDE_BELOW, AbhayaError::InvalidParams);
        require!(args.strike_e6 > 0 && args.expiry_ts > 0, AbhayaError::InvalidParams);
        require!(args.series != SERIES_PERP && args.sigma_override_bps <= 50_000, AbhayaError::InvalidParams);
        require!((args.series == SERIES_REPLAY) == (ac.replay == 1), AbhayaError::ReplayMismatch);
        if ac.replay == 0 {
            require!(args.expiry_ts > now, AbhayaError::MarketExpired);
        }
        m.strike_e6 = args.strike_e6;
        m.expiry_ts = args.expiry_ts;
        m.ln_strike_q32 = ln_q32(args.strike_e6);
        m.tick_e6 = OUTCOME_TICK_E6;
        m.lots_per_unit = 1;
        m.sigma_override_bps = args.sigma_override_bps;
    }
    Ok(())
}

#[derive(Accounts)]
pub struct CloseMarket<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump, has_one = keeper @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, close = rent_receiver)]
    pub market: AccountLoader<'info, Market>,
    /// CHECK: receives the reclaimed rent (any account chosen by the keeper).
    #[account(mut)]
    pub rent_receiver: UncheckedAccount<'info>,
}

/// Close a settled outcome market once every holder has claimed (holders == 0, escrow == 0).
pub fn handle_close_market(ctx: Context<CloseMarket>) -> Result<()> {
    let m = ctx.accounts.market.load()?;
    require!(!m.is_perp(), AbhayaError::WrongMarket);
    require!(m.status == STATUS_SETTLED, AbhayaError::NotSettled);
    require!(m.holders == 0 && m.escrow_e6 == 0 && m.open_pairs == 0, AbhayaError::MarketHasHolders);
    require!(m.bid_count == 0 && m.ask_count == 0, AbhayaError::MarketHasHolders);
    Ok(())
}
