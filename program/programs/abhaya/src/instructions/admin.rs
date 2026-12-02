//! Admin / keeper instructions: config, assets, σ, pause, fees, insurance.
use crate::{
    args::*,
    constants::*,
    error::AbhayaError,
    math::margin::{build_grid, strike_eps_ln},
    state::*,
};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

#[derive(Accounts)]
pub struct InitConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + core::mem::size_of::<Config>(), seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    /// Mock USDC (devnet). Mint authority = Config PDA.
    #[account(init, payer = payer, seeds = [USDC_MINT_SEED], bump, mint::decimals = USDC_DECIMALS, mint::authority = config)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(init, payer = payer, seeds = [VAULT_SEED], bump, token::mint = usdc_mint, token::authority = config)]
    pub vault: Account<'info, TokenAccount>,
    #[account(init, payer = payer, seeds = [INSURANCE_SEED], bump, token::mint = usdc_mint, token::authority = config)]
    pub insurance: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_config(ctx: Context<InitConfig>, args: InitConfigArgs) -> Result<()> {
    require!(args.taker_fee_bps <= 100 && args.liq_fee_bps <= 500, AbhayaError::InvalidParams);
    let mut c = ctx.accounts.config.load_init()?;
    c.admin = ctx.accounts.admin.key();
    c.keeper = args.keeper;
    c.usdc_mint = ctx.accounts.usdc_mint.key();
    c.vault = ctx.accounts.vault.key();
    c.insurance = ctx.accounts.insurance.key();
    c.taker_fee_bps = args.taker_fee_bps;
    c.liq_fee_bps = args.liq_fee_bps;
    c.bump = ctx.bumps.config;
    c.vault_bump = ctx.bumps.vault;
    c.insurance_bump = ctx.bumps.insurance;
    c.mint_bump = ctx.bumps.usdc_mint;
    c.layout_version = LAYOUT_VERSION;
    Ok(())
}

#[derive(Accounts)]
pub struct SetAsset<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump, has_one = admin @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    /// CHECK: validated in the handler: a Pyth PriceUpdateV2 for `feed_id`.
    pub oracle: UncheckedAccount<'info>,
}

pub fn handle_set_asset<'info>(ctx: Context<'info, SetAsset<'info>>, asset_id: u8, p: AssetParams) -> Result<()> {
    let a = asset_id as usize;
    require!(a < MAX_ASSETS, AbhayaError::InvalidParams);
    require!(p.oracle == ctx.accounts.oracle.key(), AbhayaError::InvalidParams);
    let grid_n = if p.grid_n == 0 { 13 } else { p.grid_n } as usize;
    require!(grid_n % 2 == 1 && (3..=MAX_GRID_STORED).contains(&grid_n), AbhayaError::InvalidParams);
    require!(p.lots_per_unit > 0 && p.lots_per_unit <= 1_000_000, AbhayaError::InvalidParams);
    require!(p.tick_e6 > 0 && p.tick_e6 % p.lots_per_unit == 0, AbhayaError::InvalidParams);
    require!(p.range_bps > 0 && p.range_bps < 5_000, AbhayaError::InvalidParams);
    require!(p.haircut_bps <= 10_000 && p.buffer_bps <= 5_000 && p.floor_bps <= 5_000, AbhayaError::InvalidParams);
    require!(p.sigma_bps > 0 && p.sigma_bps <= 50_000, AbhayaError::InvalidParams);
    require!(p.strike_eps_bps > 0 && p.strike_eps_bps < 100, AbhayaError::InvalidParams);
    require!(p.max_oracle_age_sec > 0, AbhayaError::InvalidParams);
    let pu = Account::<PriceUpdateV2>::try_from(ctx.accounts.oracle.as_ref()).map_err(|_| error!(AbhayaError::BadOracle))?;
    require!(pu.price_message.feed_id == p.feed_id, AbhayaError::BadOracle);

    {
        // B. once the perp market exists, lots/tick are frozen: changing them would silently
        // re-scale every open position's notional
        let c = ctx.accounts.config.load()?;
        let ac = &c.assets[a];
        if ac.perp_market != Pubkey::default() {
            require!(ac.lots_per_unit == p.lots_per_unit && ac.tick_e6 == p.tick_e6, AbhayaError::InvalidParams);
        }
    }
    let (mult, ln) = build_grid(p.range_bps as u64, grid_n);
    let (up, dn) = strike_eps_ln(p.strike_eps_bps as u64);
    let mut c = ctx.accounts.config.load_mut()?;
    let ac = &mut c.assets[a];
    ac.oracle = p.oracle;
    ac.feed_id = p.feed_id;
    ac.lots_per_unit = p.lots_per_unit;
    ac.tick_e6 = p.tick_e6;
    ac.grid_mult_e9 = [0; 13];
    ac.grid_ln_q32 = [0; 13];
    ac.grid_mult_e9[..grid_n].copy_from_slice(&mult[..grid_n]);
    ac.grid_ln_q32[..grid_n].copy_from_slice(&ln[..grid_n]);
    ac.eps_up_ln_q32 = up;
    ac.eps_dn_ln_q32 = dn;
    ac.sigma_bps = p.sigma_bps;
    ac.range_bps = p.range_bps;
    ac.buffer_bps = p.buffer_bps;
    ac.floor_bps = p.floor_bps;
    ac.haircut_bps = p.haircut_bps;
    ac.strike_eps_bps = p.strike_eps_bps;
    ac.max_oracle_age_sec = p.max_oracle_age_sec;
    ac.funding_cap_ppm = p.funding_cap_ppm;
    ac.grid_n = grid_n as u8;
    ac.enabled = 1;
    ac.sigma_updated_ts = Clock::get()?.unix_timestamp;
    Ok(())
}

#[derive(Accounts)]
pub struct SetKeeper<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump, has_one = admin @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
}

/// Admin: rotate the keeper (market lifecycle + vol authority).
pub fn handle_set_keeper(ctx: Context<SetKeeper>, keeper: Pubkey) -> Result<()> {
    require!(keeper != Pubkey::default(), AbhayaError::InvalidParams);
    ctx.accounts.config.load_mut()?.keeper = keeper;
    Ok(())
}

#[derive(Accounts)]
pub struct SetSigma<'info> {
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump, has_one = keeper @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
}

pub fn handle_set_sigma(ctx: Context<SetSigma>, asset_id: u8, sigma_bps: u32) -> Result<()> {
    require!((asset_id as usize) < MAX_ASSETS, AbhayaError::InvalidParams);
    require!(sigma_bps > 0 && sigma_bps <= 50_000, AbhayaError::InvalidParams);
    let mut c = ctx.accounts.config.load_mut()?;
    c.assets[asset_id as usize].sigma_bps = sigma_bps;
    c.assets[asset_id as usize].sigma_updated_ts = Clock::get()?.unix_timestamp;
    Ok(())
}

#[derive(Accounts)]
pub struct SetMarketStatus<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump, has_one = admin @ AbhayaError::Unauthorized)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    /// CHECK: must equal config.assets[market.asset].oracle; staleness checked in the handler.
    pub oracle: UncheckedAccount<'info>,
}

/// Publish time of the asset's oracle, without a staleness check.
fn oracle_publish_time<'info>(cfg: &Config, asset: usize, info: &'info AccountInfo<'info>) -> Result<i64> {
    require!(info.key() == cfg.assets[asset].oracle, AbhayaError::BadOracle);
    let pu = Account::<PriceUpdateV2>::try_from(info).map_err(|_| error!(AbhayaError::BadOracle))?;
    Ok(pu.price_message.publish_time)
}

/// Pause only when the market's oracle has been stale > 30 min. Never sets a price.
pub fn handle_pause_market<'info>(ctx: Context<'info, SetMarketStatus<'info>>) -> Result<()> {
    let cfg = ctx.accounts.config.load()?;
    let mut m = ctx.accounts.market.load_mut()?;
    require!(m.status == STATUS_ACTIVE, AbhayaError::MarketNotActive);
    let pt = oracle_publish_time(&cfg, m.asset as usize, ctx.accounts.oracle.as_ref())?;
    require!(Clock::get()?.unix_timestamp - pt > PAUSE_MIN_STALE_SEC, AbhayaError::OracleNotStale);
    m.status = STATUS_PAUSED;
    Ok(())
}

/// Resume once the oracle is fresh again (age <= max_oracle_age_sec).
pub fn handle_resume_market<'info>(ctx: Context<'info, SetMarketStatus<'info>>) -> Result<()> {
    let cfg = ctx.accounts.config.load()?;
    let mut m = ctx.accounts.market.load_mut()?;
    require!(m.status == STATUS_PAUSED, AbhayaError::MarketNotActive);
    let a = m.asset as usize;
    let pt = oracle_publish_time(&cfg, a, ctx.accounts.oracle.as_ref())?;
    require!(Clock::get()?.unix_timestamp - pt <= cfg.assets[a].max_oracle_age_sec as i64, AbhayaError::BadOracle);
    m.status = STATUS_ACTIVE;
    Ok(())
}

#[derive(Accounts)]
pub struct SweepFees<'info> {
    #[account(mut, seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    #[account(mut, seeds = [VAULT_SEED], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [INSURANCE_SEED], bump)]
    pub insurance: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

/// Permissionless: move a market's accrued taker fees from the vault to the insurance fund.
pub fn handle_sweep_fees(ctx: Context<SweepFees>) -> Result<()> {
    let amount = {
        let mut m = ctx.accounts.market.load_mut()?;
        let a = m.fees_e6;
        m.fees_e6 = 0;
        a
    };
    if amount == 0 {
        return Ok(());
    }
    let bump = {
        let mut c = ctx.accounts.config.load_mut()?;
        c.total_fees_swept_e6 = c.total_fees_swept_e6.saturating_add(amount);
        c.bump
    };
    let seeds: &[&[u8]] = &[CONFIG_SEED, &[bump]];
    token::transfer(
        CpiContext::new_with_signer(
            token::ID,
            Transfer {
                from: ctx.accounts.vault.to_account_info(),
                to: ctx.accounts.insurance.to_account_info(),
                authority: ctx.accounts.config.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )
}

#[derive(Accounts)]
pub struct FundInsurance<'info> {
    pub funder: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, token::mint = config.load()?.usdc_mint, token::authority = funder)]
    pub funder_usdc: Account<'info, TokenAccount>,
    #[account(mut, seeds = [INSURANCE_SEED], bump)]
    pub insurance: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

/// Anyone can add USDC to the insurance fund.
pub fn handle_fund_insurance(ctx: Context<FundInsurance>, amount_e6: u64) -> Result<()> {
    require!(amount_e6 > 0, AbhayaError::BadQty);
    token::transfer(
        CpiContext::new(
            token::ID,
            Transfer {
                from: ctx.accounts.funder_usdc.to_account_info(),
                to: ctx.accounts.insurance.to_account_info(),
                authority: ctx.accounts.funder.to_account_info(),
            },
        ),
        amount_e6,
    )
}
