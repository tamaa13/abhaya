#![allow(clippy::result_large_err)]

pub mod constants;
pub mod error;
pub mod instructions;
pub mod math;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;

declare_id!("VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK");

#[program]
pub mod abhaya {
    use super::*;

    /// Spike: read SOL/USD and BTC/USD Pyth prices (Full verification, max age) and log them.
    pub fn read_oracle(ctx: Context<ReadOracle>, max_age_sec: u64) -> Result<()> {
        crate::instructions::read_oracle::handle_read_oracle(ctx, max_age_sec)
    }

    #[cfg(feature = "bench")]
    pub fn bench_margin(ctx: Context<Bench>, variant: u8, n_legs: u8, grid_n: u8) -> Result<()> {
        crate::instructions::bench::handle_bench(ctx, variant, n_legs, grid_n)
    }
}
