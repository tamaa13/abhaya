//! Spike 1c: compute-unit benchmark of the margin math (feature "bench" only).
//! Setup that production keeps in accounts (grid, ln K) is excluded from the measured span.
use crate::math::{
    bench_f64::{asset_im_naive, LegF},
    fixed::{ln_q32, sigma_sqrt_tau_q32},
    margin::{asset_risk, build_grid, strike_eps_ln, Leg, RiskParams, MAX_LEGS},
};
use anchor_lang::prelude::*;

#[derive(Accounts)]
pub struct Bench<'info> {
    pub signer: Signer<'info>,
}

/// variant: 0 = no-op, 1 = fixed-point engine, 2 = f64 naive,
/// 3 = fixed-point setup only (subtract from 1 to get the engine cost), 4 = f64 setup only
pub fn handle_bench(_ctx: Context<Bench>, variant: u8, n_legs: u8, grid_n: u8) -> Result<()> {
    let n_legs = (n_legs as usize).min(MAX_LEGS);
    let grid_n = grid_n as usize;
    let s0 = 72_369_600u64; // $72.3696
    match variant {
        1 | 3 => {
            // --- setup (in production: stored on Market accounts at init) ---
            let (mult, ln) = build_grid(750, grid_n);
            let (up, dn) = strike_eps_ln(5);
            let p = RiskParams {
                grid_mult_e9: &mult[..grid_n],
                grid_ln_q32: &ln[..grid_n],
                strike_eps_bps: 5,
                strike_eps_up_ln_q32: up,
                strike_eps_dn_ln_q32: dn,
                buffer_bps: 250,
                floor_bps: 250,
                haircut_bps: 1000,
                lots_per_unit: 1000,
            };
            let mut legs = [Leg::default(); MAX_LEGS];
            let mut taus = [0u64; MAX_LEGS];
            for (j, leg) in legs.iter_mut().enumerate().take(n_legs) {
                // strikes spread inside ±7.5% so every leg adds 2 strike scenarios
                let k = s0 * (9_400 + 160 * j as u64) / 10_000;
                leg.qty = if j % 2 == 0 { -40 } else { 25 };
                leg.is_above = j % 3 == 0;
                leg.strike_e6 = k;
                leg.ln_k_q32 = ln_q32(k);
                leg.book_cap_e9 = 1_000_000_000;
                taus[j] = 3_600 * (j as u64 + 1);
            }
            if variant == 3 {
                msg!("BENCH setup {} {}", legs[0].ln_k_q32, p.grid_ln_q32[0]);
                return Ok(());
            }
            // --- measured: everything done per margin check in production ---
            let ln_s0 = ln_q32(s0);
            for (leg, tau) in legs.iter_mut().zip(taus.iter()).take(n_legs) {
                leg.sst_q32 = sigma_sqrt_tau_q32(6000, *tau);
            }
            let r = asset_risk(s0, ln_s0, 2_500, &legs[..n_legs], &p);
            msg!("BENCH im {} worst {} scen {}", r.im_e6, r.worst_loss_e6, r.scenarios);
        }
        2 | 4 => {
            let half = (grid_n / 2) as f64;
            let mut grid = [0f64; 25];
            for (k, g) in grid.iter_mut().enumerate().take(grid_n) {
                *g = 0.075 * (k as f64 - half) / half;
            }
            let mut legs: [LegF; MAX_LEGS] = core::array::from_fn(|_| LegF { qty: 0.0, strike: 1.0, sigma: 0.6, tau_years: 1.0 });
            let s0f = s0 as f64 / 1e6;
            for (j, l) in legs.iter_mut().enumerate().take(n_legs) {
                l.qty = if j % 2 == 0 { -40.0 } else { 25.0 };
                l.strike = s0f * (0.94 + 0.016 * j as f64);
                l.tau_years = 3_600.0 * (j as f64 + 1.0) / 31_536_000.0;
            }
            if variant == 4 {
                msg!("BENCH setup {}", legs[0].strike);
                return Ok(());
            }
            let im = asset_im_naive(s0f, 2.5, &legs[..n_legs], &grid[..grid_n], 0.025, 0.1);
            msg!("BENCH im_f64 {}", (im * 1e6) as u64);
        }
        _ => {}
    }
    Ok(())
}
