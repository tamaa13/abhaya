//! Outcome settlement (permissionless, Pyth price at T; replay: ReplayOracle) and claims.
//!
//! Live: settle with a Full-verified PriceUpdateV2 for the market's feed whose
//! publish_time >= T. The first valid call settles; nobody can enter a price by hand.
//! If publish_time > T + 120 s the market is flagged `settled_late`.
//! Outcome: "above K" YES iff S_T > K; "below K" YES iff S_T < K; equal → both NO.
//! The comparison uses the full Pyth precision, not the rounded micro-USD price.
use crate::{
    constants::*,
    engine::oracle::pyth_to_e6,
    error::AbhayaError,
    events::*,
    instructions::trade::cancel_all_of,
    state::*,
};
use anchor_lang::prelude::*;
use core::cmp::Ordering;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

/// Compare a Pyth price (price * 10^expo) with a strike in micro-USD, exactly.
pub fn cmp_pyth_strike(price: i64, expo: i32, strike_e6: u64) -> Ordering {
    let p = price as i128;
    let k = strike_e6 as i128;
    if expo <= -6 {
        // p * 10^expo vs k * 10^-6  <=>  p vs k * 10^(-6 - expo)
        let scale = 10i128.pow((-6 - expo) as u32);
        p.cmp(&(k * scale))
    } else {
        let scale = 10i128.pow((expo + 6) as u32);
        (p * scale).cmp(&k)
    }
}

fn outcome_of(side: u8, ord: Ordering) -> u8 {
    let yes = match side {
        SIDE_ABOVE => ord == Ordering::Greater,
        SIDE_BELOW => ord == Ordering::Less,
        _ => false,
    };
    if yes {
        OUTCOME_YES
    } else {
        OUTCOME_NO
    }
}

#[derive(Accounts)]
pub struct SettleOutcome<'info> {
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: AccountLoader<'info, Config>,
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    /// Full-verified update for the market's feed with publish_time >= T.
    pub price_update: Account<'info, PriceUpdateV2>,
}

pub fn handle_settle_outcome(ctx: Context<SettleOutcome>) -> Result<()> {
    let cfg = ctx.accounts.config.load()?;
    let mut m = ctx.accounts.market.load_mut()?;
    require!(!m.is_perp() && m.replay == 0, AbhayaError::WrongMarket);
    require!(m.status != STATUS_SETTLED, AbhayaError::AlreadySettled);
    let now = Clock::get()?.unix_timestamp;
    require!(now >= m.expiry_ts, AbhayaError::MarketNotExpired);
    let pu = &ctx.accounts.price_update;
    let msg = &pu.price_message;
    require!(pu.verification_level == VerificationLevel::Full, AbhayaError::BadOracle);
    require!(msg.feed_id == cfg.assets[m.asset as usize].feed_id, AbhayaError::BadOracle);
    require!(msg.publish_time >= m.expiry_ts, AbhayaError::BadOracle);
    require!(msg.price > 0, AbhayaError::BadOracle);
    let outcome = outcome_of(m.side, cmp_pyth_strike(msg.price, msg.exponent, m.strike_e6));
    let late = msg.publish_time > m.expiry_ts + SETTLE_LATE_SEC;
    m.settle_price_e6 = pyth_to_e6(msg.price, msg.exponent)?;
    m.settle_publish_time = msg.publish_time;
    m.outcome = outcome;
    m.settled_late = late as u8;
    m.status = STATUS_SETTLED;
    emit!(Settled { market: ctx.accounts.market.key(), price_e6: m.settle_price_e6, publish_time: msg.publish_time, outcome, late });
    Ok(())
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

/// Replay markets only: settle from the ReplayOracle once the replay clock reaches T.
pub fn handle_settle_replay_outcome(ctx: Context<SettleReplayOutcome>) -> Result<()> {
    let mut m = ctx.accounts.market.load_mut()?;
    require!(!m.is_perp() && m.replay == 1, AbhayaError::WrongMarket);
    require!(m.status != STATUS_SETTLED, AbhayaError::AlreadySettled);
    let r = ctx.accounts.replay_oracle.load()?;
    require!(r.replay_ts >= m.expiry_ts, AbhayaError::MarketNotExpired);
    let px = r.prices_e6[m.asset as usize];
    require!(px > 0, AbhayaError::BadOracle);
    let outcome = outcome_of(m.side, px.cmp(&m.strike_e6));
    let late = r.replay_ts > m.expiry_ts + SETTLE_LATE_SEC;
    m.settle_price_e6 = px;
    m.settle_publish_time = r.replay_ts;
    m.outcome = outcome;
    m.settled_late = late as u8;
    m.status = STATUS_SETTLED;
    emit!(Settled { market: ctx.accounts.market.key(), price_e6: px, publish_time: r.replay_ts, outcome, late });
    Ok(())
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub market: AccountLoader<'info, Market>,
    #[account(mut)]
    pub user: AccountLoader<'info, UserAccount>,
}

/// Permissionless crank: release the user's resting orders on a settled market, pay the leg
/// (1 USDC per winning contract, from the market escrow) into collateral, free the slot.
pub fn handle_claim(ctx: Context<Claim>) -> Result<()> {
    let mk = ctx.accounts.market.key();
    let uk = ctx.accounts.user.key();
    let mut m = ctx.accounts.market.load_mut()?;
    let mut u = ctx.accounts.user.load_mut()?;
    require!(!m.is_perp() && m.status == STATUS_SETTLED, AbhayaError::NotSettled);
    cancel_all_of(&mut m, &mk, &mut u, &uk)?;
    let Some(i) = u.legs.iter().position(|l| l.market == mk) else {
        return Ok(());
    };
    let qty = u.legs[i].qty;
    let won = (qty > 0 && m.outcome == OUTCOME_YES) || (qty < 0 && m.outcome == OUTCOME_NO);
    let contracts = qty.unsigned_abs();
    let payout = if won { contracts.checked_mul(CONTRACT_E6).ok_or(AbhayaError::MathOverflow)? } else { 0 };
    if payout > 0 {
        m.escrow_e6 = m.escrow_e6.checked_sub(payout).ok_or(AbhayaError::MathOverflow)?;
        m.open_pairs = m.open_pairs.checked_sub(contracts).ok_or(AbhayaError::MathOverflow)?;
        u.collateral_e6 += payout as i64;
    }
    u.legs[i] = OutcomePosition::default();
    u.leg_count = u.leg_count.saturating_sub(1);
    m.holders = m.holders.saturating_sub(1);
    emit!(Claimed { market: mk, user: uk, payout_e6: payout });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_strike_comparison_and_ties() {
        // 72.00000001 vs 72: greater at full precision even though e6 rounding would tie
        assert_eq!(cmp_pyth_strike(7_200_000_001, -8, 72_000_000), Ordering::Greater);
        assert_eq!(cmp_pyth_strike(7_200_000_000, -8, 72_000_000), Ordering::Equal);
        assert_eq!(cmp_pyth_strike(7_199_999_999, -8, 72_000_000), Ordering::Less);
        assert_eq!(outcome_of(SIDE_ABOVE, Ordering::Equal), OUTCOME_NO);
        assert_eq!(outcome_of(SIDE_BELOW, Ordering::Equal), OUTCOME_NO);
        assert_eq!(outcome_of(SIDE_ABOVE, Ordering::Greater), OUTCOME_YES);
        assert_eq!(outcome_of(SIDE_BELOW, Ordering::Less), OUTCOME_YES);
    }
}
