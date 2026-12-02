use anchor_lang::prelude::*;

#[error_code]
pub enum AbhayaError {
    #[msg("Oracle price is stale, unverified, or for the wrong feed")]
    BadOracle,
}
