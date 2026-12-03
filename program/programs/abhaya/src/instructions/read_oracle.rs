//! Spike 1a: read SOL/USD and BTC/USD from Pyth PriceUpdateV2 accounts inside an instruction.
use crate::{constants::*, error::AbhayaError};
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

#[derive(Accounts)]
pub struct ReadOracle<'info> {
    pub sol_price: Account<'info, PriceUpdateV2>,
    pub btc_price: Account<'info, PriceUpdateV2>,
}

#[event]
pub struct OracleRead {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub exponent: i32,
    pub publish_time: i64,
    pub prev_publish_time: i64,
    pub age_sec: i64,
}

pub fn handle_read_oracle(ctx: Context<ReadOracle>, max_age_sec: u64) -> Result<()> {
    let clock = Clock::get()?;
    for (acct, feed) in [(&ctx.accounts.sol_price, SOL_USD_FEED_ID), (&ctx.accounts.btc_price, BTC_USD_FEED_ID)] {
        let p = acct
            .get_price_no_older_than(&clock, max_age_sec, &feed)
            .map_err(|_| error!(AbhayaError::BadOracle))?;
        let ev = OracleRead {
            feed_id: feed,
            price: p.price,
            conf: p.conf,
            exponent: p.exponent,
            publish_time: p.publish_time,
            prev_publish_time: acct.price_message.prev_publish_time,
            age_sec: clock.unix_timestamp - p.publish_time,
        };
        msg!(
            "pyth feed {:02x}{:02x}.. price {} conf {} expo {} publish_time {} prev {} age {}s",
            feed[0], feed[1], ev.price, ev.conf, ev.exponent, ev.publish_time, ev.prev_publish_time, ev.age_sec
        );
        emit!(ev);
    }
    Ok(())
}
