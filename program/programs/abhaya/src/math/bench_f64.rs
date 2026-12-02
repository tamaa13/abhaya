//! f64 reference implementation, used only to compare compute-unit cost with the
//! fixed-point engine (feature "bench"). Not used for any real margin decision.

pub struct LegF {
    pub qty: f64,
    pub strike: f64,
    pub sigma: f64,
    pub tau_years: f64,
}

/// Naive f64: ln, sqrt and erfc evaluated for every (scenario, leg).
pub fn asset_im_naive(s0: f64, perp_units: f64, legs: &[LegF], grid: &[f64], buffer: f64, haircut: f64) -> f64 {
    let mut worst = 0.0f64;
    let v = |s: f64, l: &LegF| {
        let sst = l.sigma * libm::sqrt(l.tau_years);
        let d = (libm::log(s / l.strike) - 0.5 * sst * sst) / sst;
        let yes = 0.5 * libm::erfc(-d / core::f64::consts::SQRT_2);
        if l.qty > 0.0 { yes } else { 1.0 - yes }
    };
    for g in grid {
        let s = s0 * (1.0 + g);
        let mut de = perp_units * (s - s0);
        for l in legs {
            de += l.qty.abs() * (v(s, l) - v(s0, l)) * (1.0 - haircut);
        }
        if de < worst {
            worst = de;
        }
    }
    -worst + buffer * (perp_units * s0).abs()
}
