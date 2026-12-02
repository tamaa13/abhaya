//! Perp-only cranks: funding (hourly, permissionless) and liquidation (permissionless).
use crate::{
    constants::*,
    engine::{
        ctx::{MarginCtx, MarketSnap},
        fills::{apply_perp_fill, long_lots, refresh_has_perp},
        oracle::read_asset_oracle,
        risk::{account_risk, require_initial},
    },
    error::AbhayaError,
    events::*,
    instructions::trade::{cancel_all_of, settle_funding},
    state::*,
};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

pub const FUNDING_INTERVAL_SEC: i64 = 3_600;
/// Max time credited by one crank (missed cranks don't accumulate unbounded funding).
pub const FUNDING_MAX_ELAPSED_SEC: i64 = 24 * 3_600;

#[derive(Accounts)]
pub struct CrankFunding<'info> {
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    /// CHECK: must equal config.assets[market.asset].oracle (Pyth PriceUpdateV2).
    pub oracle: UncheckedAccount<'info>,
}

/// Hourly funding against the oracle index:
///   premium = (book mid - oracle) / oracle   (0 if a side of the book is empty)
///   rate per hour = clamp(premium / 8, ±funding_cap_ppm)
///   cum_funding += rate * oracle_notional_per_lot * elapsed / 1h   (longs pay when > 0)
pub fn handle_crank_funding<'info>(ctx: Context<'info, CrankFunding<'info>>) -> Result<()> {
    let cfg = ctx.accounts.config.load()?;
    let mut m = ctx.accounts.market.load_mut()?;
    require!(m.is_perp(), AbhayaError::WrongMarket);
    let a = m.asset as usize;
    let clock_now = Clock::get()?.unix_timestamp;
    let px = read_asset_oracle(&cfg, a, ctx.accounts.oracle.as_ref(), clock_now)?;
    let now = px.now;
    require!(now >= m.last_funding_ts + FUNDING_INTERVAL_SEC, AbhayaError::FundingTooEarly);
    let elapsed = (now - m.last_funding_ts).min(FUNDING_MAX_ELAPSED_SEC);
    let oracle = px.price_e6 as i128;
    let mid = if m.bid_count > 0 && m.ask_count > 0 {
        ((m.bids[0].price_ticks + m.asks[0].price_ticks) as i128 * m.tick_e6 as i128) / 2
    } else {
        oracle
    };
    let premium_ppm = (mid - oracle) * 1_000_000 / oracle;
    let cap = cfg.assets[a].funding_cap_ppm as i128;
    let rate_ppm = (premium_ppm / 8).clamp(-cap, cap);
    // 1e-12 USDC per lot: (micro-USDC notional per lot) * ppm
    let delta = oracle * rate_ppm * elapsed as i128 / (m.lots_per_unit as i128 * FUNDING_INTERVAL_SEC as i128);
    m.cum_funding = (m.cum_funding as i128 + delta).clamp(i64::MIN as i128, i64::MAX as i128) as i64;
    m.last_funding_ts = now;
    m.last_funding_rate_ppm = rate_ppm as i64;
    emit!(FundingUpdated {
        market: ctx.accounts.market.key(),
        rate_ppm: rate_ppm as i64,
        cum_funding: m.cum_funding,
        oracle_e6: px.price_e6,
        mid_e6: mid as u64,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Liquidate<'info> {
    /// Owner of the liquidator sub-account.
    pub liquidator_owner: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut, constraint = liquidator.load()?.owner == liquidator_owner.key() @ AbhayaError::Unauthorized)]
    pub liquidator: AccountLoader<'info, UserAccount>,
    #[account(mut, constraint = target.key() != liquidator.key() @ AbhayaError::InvalidParams)]
    pub target: AccountLoader<'info, UserAccount>,
    #[account(mut)]
    pub perp_market: AccountLoader<'info, Market>,
    #[account(mut, seeds = [VAULT_SEED], bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, seeds = [INSURANCE_SEED], bump)]
    pub insurance: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    // remaining_accounts: margin context for target and liquidator (oracles + Markets).
}

/// Target E < MM: cancel the target's orders on this perp market, transfer up to `max_lots`
/// of the perp to the liquidator at the oracle price (rounded against the target). Liq fee
/// (liq_fee_bps of notional) is paid by the target: half to the liquidator, half to the
/// market's fee pool (swept to insurance). If the target's equity is still negative, the
/// bad-debt waterfall applies: own collateral -> insurance -> socialized loss to the opposite side
/// (one-sided loss index) -> Config.bad_debt_e6. Outcome legs stay with the target.
pub fn handle_liquidate<'info>(ctx: Context<'info, Liquidate<'info>>, max_lots: u64) -> Result<()> {
    require!(max_lots > 0, AbhayaError::BadQty);
    let clock_now = Clock::get()?.unix_timestamp;
    let pk = ctx.accounts.perp_market.key();
    let tk = ctx.accounts.target.key();
    let lk = ctx.accounts.liquidator.key();
    let (cover, bump, ev, socialized, bad_debt) = {
        let cfg = ctx.accounts.config.load()?;
        let mut mctx = MarginCtx::default();
        mctx.load_remaining(ctx.remaining_accounts, &cfg, clock_now, &[pk])?;
        let mut pm = ctx.accounts.perp_market.load_mut()?;
        require!(pm.is_perp(), AbhayaError::WrongMarket);
        let a = pm.asset as usize;
        let mut t = ctx.accounts.target.load_mut()?;
        let mut l = ctx.accounts.liquidator.load_mut()?;

        cancel_all_of(&mut pm, &pk, &mut t, &tk)?;
        settle_funding(&mut t, a, pm.cum_funding, pm.cum_loss_long, pm.cum_loss_short);
        settle_funding(&mut l, a, pm.cum_funding, pm.cum_loss_long, pm.cum_loss_short);
        mctx.put_market(MarketSnap::of(pk, &pm))?;

        let before = account_risk(&t, &cfg, &mctx, false, false)?;
        require!(before.equity_e6 < before.mm_e6 as i64, AbhayaError::NotLiquidatable);
        let base = t.perps[a].base_lots;
        require!(base != 0, AbhayaError::NotLiquidatable);
        let lots = max_lots.min(base.unsigned_abs());
        let px = mctx.oracle(a)?;
        let lpu = pm.lots_per_unit as u128;
        let raw = lots as u128 * px.price_e6 as u128;
        // target long sells (gets floor), target short buys (pays ceil)
        let notional = if base > 0 { raw / lpu } else { raw.div_ceil(lpu) } as u64;
        let (tb, lb) = (t.perps[a].base_lots, l.perps[a].base_lots);
        {
            let tr: &mut UserAccount = &mut t;
            apply_perp_fill(&mut tr.perps[a], &mut tr.collateral_e6, base < 0, lots, notional)?;
            let lr: &mut UserAccount = &mut l;
            apply_perp_fill(&mut lr.perps[a], &mut lr.collateral_e6, base > 0, lots, notional)?;
        }
        let oi = pm.open_interest_lots as i128 + long_lots(t.perps[a].base_lots) as i128 - long_lots(tb) as i128
            + long_lots(l.perps[a].base_lots) as i128
            - long_lots(lb) as i128;
        pm.open_interest_lots = oi.max(0) as u64;
        refresh_has_perp(&mut t);
        refresh_has_perp(&mut l);

        // liquidation fee: half to the liquidator, half to the fee pool, paid ONLY out of the
        // target's remaining equity. A bankrupt account pays the liquidator at most what equity
        // is left and nothing to the pool, so insurance / socialized funds never pay rewards (H1).
        let fee = (notional as u128 * cfg.liq_fee_bps as u128).div_ceil(10_000) as u64;
        let half = fee / 2;
        mctx.put_market(MarketSnap::of(pk, &pm))?;
        let pre_fee = account_risk(&t, &cfg, &mctx, false, false)?;
        let (to_liq, to_pool) = if pre_fee.equity_e6 >= fee as i64 {
            (half, fee - half)
        } else {
            ((pre_fee.equity_e6.max(0) as u64).min(half), 0)
        };
        t.collateral_e6 -= (to_liq + to_pool) as i64;
        l.collateral_e6 += to_liq as i64;
        pm.fees_e6 = pm.fees_e6.saturating_add(to_pool);

        // bad-debt waterfall (outcome legs still count for the target):
        // 1. own collateral (already applied)  2. insurance fund
        // 3. socialized loss to the opposite side  4. Config.bad_debt_e6
        // H1: a deficit is covered only once it is REALIZED: the target holds no perp position on
        // any asset. While positions remain, their unrealized loss is not paid for (liquidate the
        // rest first); otherwise a 1-lot self-liquidation could buy a free option on insurance.
        let flat = t.perps.iter().all(|p| p.base_lots == 0);
        let after = account_risk(&t, &cfg, &mctx, false, false)?;
        let deficit = if flat && after.equity_e6 < 0 { (-after.equity_e6) as u64 } else { 0 };
        let cover = deficit.min(ctx.accounts.insurance.amount);
        t.collateral_e6 += cover as i64;
        let rest = deficit - cover;
        let (mut socialized, mut bad_debt) = (0u64, 0u64);
        if rest > 0 {
            let oi = pm.open_interest_lots;
            if oi > 0 {
                // the side that profited pays: shorts when a long went bankrupt, and vice versa.
                // The liquidator holds the bankrupt side, so it never pays.
                let per_lot = ((rest as u128 * 1_000_000).div_ceil(oi as u128)).min(i64::MAX as u128) as i64;
                let paying_side = if base > 0 { 1u8 } else { 0u8 };
                if paying_side == 1 {
                    pm.cum_loss_short = pm.cum_loss_short.saturating_add(per_lot);
                } else {
                    pm.cum_loss_long = pm.cum_loss_long.saturating_add(per_lot);
                }
                // the target was settled above: move its snapshots so it never pays its own loss
                t.loss_snap_long[a] = pm.cum_loss_long;
                t.loss_snap_short[a] = pm.cum_loss_short;
                t.collateral_e6 += rest as i64;
                socialized = rest;
                emit!(SocializedLoss { market: pk, bankrupt: tk, paying_side, amount_e6: rest, per_lot_e12: per_lot, open_interest_lots: oi });
            } else {
                bad_debt = rest;
            }
        }

        // the liquidator must stay above initial margin with the new position
        require_initial(&l, &cfg, &mctx)?;
        let ev = Liquidated {
            user: tk,
            liquidator: lk,
            asset: a as u8,
            lots: if base > 0 { lots as i64 } else { -(lots as i64) },
            price_e6: px.price_e6,
            equity_before_e6: before.equity_e6,
            mm_e6: before.mm_e6,
            insurance_used_e6: cover,
        };
        (cover, cfg.bump, ev, socialized, bad_debt)
    };
    if socialized > 0 || bad_debt > 0 {
        let mut c = ctx.accounts.config.load_mut()?;
        c.total_socialized_e6 = c.total_socialized_e6.saturating_add(socialized);
        c.bad_debt_e6 = c.bad_debt_e6.saturating_add(bad_debt);
    }
    if cover > 0 {
        ctx.accounts.config.load_mut()?.total_insurance_paid_e6 += cover;
        let seeds: &[&[u8]] = &[CONFIG_SEED, &[bump]];
        token::transfer(
            CpiContext::new_with_signer(
                token::ID,
                Transfer {
                    from: ctx.accounts.insurance.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.config.to_account_info(),
                },
                &[seeds],
            ),
            cover,
        )?;
    }
    emit!(ev);
    Ok(())
}
