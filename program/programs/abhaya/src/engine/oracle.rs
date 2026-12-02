//! Oracle reads for margin, funding and liquidation.
//! Live assets: Pyth PriceUpdateV2 (receiver-owned, matching feed id, Full verification,
//! age <= max_oracle_age_sec, conf <= 2% of price). Replay assets: the ReplayOracle PDA,
//! whose replay_ts is that asset's clock.
use crate::{constants::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct OraclePx {
    pub price_e6: u64,
    pub publish_time: i64,
    /// The clock for this asset: Clock.unix_timestamp (live) or replay_ts (replay).
    pub now: i64,
}

/// Convert a Pyth (price, expo) to micro-USD, rounding down.
pub fn pyth_to_e6(price: i64, expo: i32) -> Result<u64> {
    require!(price > 0, AbhayaError::BadOracle);
    let p = price as u128;
    let v = if expo <= -6 {
        let d = 10u128.checked_pow((-6 - expo) as u32).ok_or(AbhayaError::BadOracle)?;
        p / d
    } else {
        let m = 10u128.checked_pow((expo + 6) as u32).ok_or(AbhayaError::BadOracle)?;
        p.checked_mul(m).ok_or(AbhayaError::BadOracle)?
    };
    require!(v > 0 && v <= u64::MAX as u128 / 4, AbhayaError::BadOracle);
    Ok(v as u64)
}

pub fn read_asset_oracle<'info>(cfg: &Config, asset: usize, info: &'info AccountInfo<'info>, clock_now: i64) -> Result<OraclePx> {
    let ac = &cfg.assets[asset];
    require!(ac.enabled == 1, AbhayaError::AssetDisabled);
    require!(info.key() == ac.oracle, AbhayaError::BadOracle);
    if ac.replay == 1 {
        let (pda, _) = Pubkey::find_program_address(&[REPLAY_ORACLE_SEED], &crate::ID);
        require!(info.key() == pda, AbhayaError::BadOracle);
        let loader = AccountLoader::<ReplayOracle>::try_from(info)?;
        let r = loader.load()?;
        let px = r.prices_e6[asset];
        require!(px > 0, AbhayaError::BadOracle);
        Ok(OraclePx { price_e6: px, publish_time: r.replay_ts, now: r.replay_ts })
    } else {
        let pu = Account::<PriceUpdateV2>::try_from(info).map_err(|_| error!(AbhayaError::BadOracle))?;
        require!(pu.verification_level == VerificationLevel::Full, AbhayaError::BadOracle);
        let m = &pu.price_message;
        require!(m.feed_id == ac.feed_id, AbhayaError::BadOracle);
        require!(m.publish_time + ac.max_oracle_age_sec as i64 >= clock_now, AbhayaError::BadOracle);
        let px = pyth_to_e6(m.price, m.exponent)?;
        let conf = pyth_to_e6(m.conf.max(1) as i64, m.exponent).unwrap_or(0);
        require!(conf <= px / 50, AbhayaError::BadOracle);
        Ok(OraclePx { price_e6: px, publish_time: m.publish_time, now: clock_now })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pyth_conversion() {
        assert_eq!(pyth_to_e6(7_209_452_993, -8).unwrap(), 72_094_529);
        assert_eq!(pyth_to_e6(5_955_101_339_693, -8).unwrap(), 59_551_013_396);
        assert_eq!(pyth_to_e6(72, 0).unwrap(), 72_000_000);
        assert_eq!(pyth_to_e6(7_209_452, -5).unwrap(), 72_094_520);
        assert!(pyth_to_e6(0, -8).is_err());
        assert!(pyth_to_e6(-5, -8).is_err());
    }
}
