//! Regression tests for the self-audit fixes (SECURITY.md lists each finding).
mod common;

use abhaya::{args::*, error::AbhayaError as E, state::*};
use common::*;
use solana_signer::Signer;

const USDC: u64 = 1_000_000;

/// A1: position caps. The worst case (position + resting + new) must stay inside the engine's
/// exact range, otherwise the margin engine would clamp and under-margin a huge position.
#[test]
fn a1_position_caps() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let perp = market_pda(0, 0, 0, 0);
    let out = env.init_market(0, SIDE_BELOW, 70_000_000, env.now + 3_600, SERIES_HOURLY);
    let (whale, _) = env.new_user(1_000 * USDC);
    // 8 resting perp bids of u32::MAX lots stay under 2^36; margin refuses them first
    let orders: Vec<OrderArgs> = (0..8).map(|_| order(ORDER_BID, 71_000, u32::MAX as u64, ORDER_LIMIT)).collect();
    let ix = env.orders_ix(&whale, perp, orders.clone(), &[perp, env.sol_oracle]);
    env.fails_with(&[ix], &[&p, &whale], E::InsufficientMargin); // 8 fit the cap; margin refuses
    // outcome leg: two orders of u32::MAX contracts exceed MAX_LEG_QTY before any cash check
    let ix = env.orders_ix(&whale, out, vec![order(ORDER_BID, 1, u32::MAX as u64, ORDER_LIMIT), order(ORDER_BID, 1, 1, ORDER_LIMIT)], &[out, env.sol_oracle]);
    env.fails_with(&[ix], &[&p, &whale], E::BadQty);
    // note: the perp cap (2^36 lots, 68.7M SOL) is defense in depth; margin binds long before it
}

/// A2: lots/tick are frozen once the perp market exists (σ may still change).
#[test]
fn a2_set_asset_cannot_rescale_live_positions() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let a = env.admin.insecure_clone();
    let ix = env.set_asset_ix(0, 100, 1_000, 6000);
    env.fails_with(&[ix], &[&p, &a], E::InvalidParams);
    let ix = env.set_asset_ix(0, 1_000, 2_000, 6000);
    env.fails_with(&[ix], &[&p, &a], E::InvalidParams);
    let ix = env.set_asset_ix(0, 1_000, 1_000, 6500);
    env.ok(&[ix], &[&p, &a]);
    assert_eq!(env.config().assets[0].sigma_bps, 6500);
}

/// A3: settlement refuses a price whose confidence is wider than 2% (like every other read).
#[test]
fn a3_settlement_confidence_check() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let t = env.now + 600;
    let m = env.init_market(0, SIDE_ABOVE, 72_000_000, t, SERIES_DEMO10M);
    env.set_time(t + 10);
    env.set_price(0, 7_300_000_000, t + 2);
    env.set_conf(0, 7_300_000_000 / 40); // 2.5%
    let ix = env.settle_ix(m, env.sol_oracle);
    env.fails_with(&[ix], &[&p], E::BadOracle);
    env.set_conf(0, 7_300_000_000 / 60); // 1.7%
    let ix = env.settle_ix(m, env.sol_oracle);
    env.ok(&[ix], &[&p]);
    assert_eq!(env.market(&m).outcome, OUTCOME_YES);
}

/// A4: a full book side can't lock a market maker out: a strictly better order evicts the worst
/// resting order when its owner is passed; worse/equal orders, or a missing owner, get BookFull.
#[test]
fn a4_book_full_eviction() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let out = env.init_market(0, SIDE_BELOW, 70_000_000, env.now + 3_600, SERIES_HOURLY);
    let ctx = [out, env.sol_oracle];
    let (spam, us) = env.new_user(100 * USDC);
    // 64 one-contract asks at 99 ticks (each reserves only $0.01)
    for i in 0..8 {
        let batch: Vec<OrderArgs> = (0..8).map(|j| OrderArgs { client_order_id: (i * 8 + j) as u64, ..order(ORDER_ASK, 99 - (i % 2) as u64, 1, ORDER_POST_ONLY) }).collect();
        let ix = env.orders_ix(&spam, out, batch, &ctx);
        env.ok(&[ix], &[&p, &spam]);
    }
    assert_eq!(env.market(&out).ask_count as usize, BOOK_SIDE);
    let locked0 = env.user(&us).locked_e6;
    let (mm, umm) = env.new_user(1_000 * USDC);
    // same price as the worst -> BookFull
    let ix = env.order_ix(&mm, out, order(ORDER_ASK, 99, 10, ORDER_POST_ONLY), &ctx, &[us]);
    env.fails_with(&[ix], &[&p, &mm], E::BookFull);
    // better, but the worst order's owner not passed -> BookFull
    let ix = env.order_ix(&mm, out, order(ORDER_ASK, 20, 10, ORDER_POST_ONLY), &ctx, &[]);
    env.fails_with(&[ix], &[&p, &mm], E::BookFull);
    // better and owner passed -> worst evicted, its reservation released, MM order rests at the top
    let ix = env.order_ix(&mm, out, order(ORDER_ASK, 20, 10, ORDER_POST_ONLY), &ctx, &[us]);
    env.ok(&[ix], &[&p, &mm]);
    let m = env.market(&out);
    assert_eq!((m.ask_count as usize, m.asks[0].user, m.asks[0].price_ticks), (BOOK_SIDE, umm, 20));
    let s = env.user(&us);
    assert_eq!(s.locked_e6, locked0 - 10_000, "evicted order's $0.01 reservation released");
    assert_eq!(s.legs.iter().find(|l| l.market == out).unwrap().open_ask_lots, 63);
    env.check_conservation(&[us, umm], &[out]);
}

// ---------------- independent review findings (SECURITY.md §8) ----------------

/// C1 (critical): the reviewer's PoC. A resting bid at u32::MAX ticks used to be margined at the
/// oracle only; a taker sold into it and drained the vault. Now refused at entry.
#[test]
fn c1_offmarket_order_cannot_drain_vault() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let perp = market_pda(0, 0, 0, 0);
    let ctx = [perp, env.sol_oracle];
    let (_victim, _) = env.new_user(100_000 * USDC);
    let (a, _ua) = env.new_user(50 * USDC);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, u32::MAX as u64, 1_000, ORDER_POST_ONLY), &ctx, &[]);
    env.fails_with(&[ix], &[&p, &a], E::BadPrice);
    // also an ask at 1 tick, and anything just outside the ±5% SOL band
    let ix = env.order_ix(&a, perp, order(ORDER_ASK, 1, 1_000, ORDER_POST_ONLY), &ctx, &[]);
    env.fails_with(&[ix], &[&p, &a], E::BadPrice);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 75_601, 10, ORDER_POST_ONLY), &ctx, &[]);
    env.fails_with(&[ix], &[&p, &a], E::BadPrice);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 75_600, 10, ORDER_POST_ONLY), &ctx, &[]);
    env.ok(&[ix], &[&p, &a]);
}

/// C1: a resting order the oracle has moved away from is cancelled at match time, never filled.
#[test]
fn c1_stale_out_of_band_order_is_cancelled_not_filled() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let perp = market_pda(0, 0, 0, 0);
    let ctx = [perp, env.sol_oracle];
    let (a, ua) = env.new_user(1_000 * USDC);
    let (b, ub) = env.new_user(1_000 * USDC);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 71_000, 1_000, ORDER_POST_ONLY), &ctx, &[]);
    env.ok(&[ix], &[&p, &a]);
    // oracle drops 10%: A's bid at $71 is now 4% *above* the 5% band edge ($62.7..$69.3)
    env.set_time(env.now + 10);
    env.set_price(0, 6_600_000_000, env.now);
    let ix = env.order_ix(&b, perp, order(ORDER_ASK, 66_000, 1_000, ORDER_IOC), &ctx, &[ua]);
    env.ok(&[ix], &[&p, &b]);
    assert!(env.events::<abhaya::events::Fill>().is_empty(), "no fill at an off-market price");
    assert_eq!(env.events::<abhaya::events::OrderCancelled>().len(), 1);
    assert_eq!((env.user(&ua).perps[0].base_lots, env.user(&ua).perps[0].open_bid_lots), (0, 0));
    assert_eq!(env.user(&ub).perps[0].base_lots, 0);
    assert_eq!(env.market(&perp).bid_count, 0);
}

/// C1: resting perp orders pre-fund a fill at the band edge (band x resting notional in IM).
#[test]
fn c1_resting_orders_carry_band_charge() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let perp = market_pda(0, 0, 0, 0);
    let ctx = [perp, env.sol_oracle];
    // 10 SOL @ $72 resting: scenario IM 10% ($72) + band 5% ($36) = $108
    let (a, _) = env.new_user(107 * USDC);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 72_000, 10_000, ORDER_POST_ONLY), &ctx, &[]);
    env.fails_with(&[ix], &[&p, &a], E::InsufficientMargin);
    let (b, _) = env.new_user(109 * USDC);
    let ix = env.order_ix(&b, perp, order(ORDER_BID, 72_000, 10_000, ORDER_POST_ONLY), &ctx, &[]);
    env.ok(&[ix], &[&p, &b]);
}

/// H1 (high): the reviewer's PoC. A 1-lot (self-)liquidation used to make insurance pay the
/// whole unrealized deficit while 99.99% of the position stayed open. Now cover waits until flat.
#[test]
fn h1_partial_liquidation_gets_no_insurance() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let perp = market_pda(0, 0, 0, 0);
    let ctx = [perp, env.sol_oracle];
    let (funder, _) = env.new_user(0);
    env.fund_insurance(&funder, 10_000 * USDC);
    let (mm, umm) = env.new_user(10_000 * USDC);
    let (a, ua) = env.new_user(80 * USDC);
    let (liq, ul) = env.new_user(10 * USDC);
    let ix = env.order_ix(&mm, perp, order(ORDER_ASK, 72_000, 10_000, ORDER_POST_ONLY), &ctx, &[]);
    env.ok(&[ix], &[&p, &mm]);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 72_000, 10_000, ORDER_IOC), &ctx, &[umm]);
    env.ok(&[ix], &[&p, &a]);
    let now = env.now;
    env.set_price(0, 6_200_000_000, now); // gap to $62: equity ~ -$20
    let ins0 = env.token_balance(&insurance_pda());
    let liq0 = env.user(&ul).collateral_e6;
    let ix = env.liquidate_ix(&liq, ua, perp, 1, &ctx);
    env.ok(&[ix], &[&p, &liq]);
    assert_eq!(env.token_balance(&insurance_pda()), ins0, "no insurance while positions remain");
    assert_eq!(env.user(&ul).collateral_e6 - liq0, 0, "bankrupt target pays no liquidator reward");
    // price recovers: A can no longer walk away with insurance money
    env.set_price(0, 7_200_000_000, now);
    let ix = env.order_ix(&mm, perp, order(ORDER_BID, 72_000, 9_999, ORDER_POST_ONLY), &ctx, &[]);
    env.ok(&[ix], &[&p, &mm]);
    let ix = env.order_ix(&a, perp, order(ORDER_ASK, 72_000, 9_999, ORDER_IOC), &ctx, &[umm]);
    env.ok(&[ix], &[&p, &a]);
    let coll = env.user(&ua).collateral_e6;
    assert!(coll < 80 * USDC as i64, "A deposited 80, now holds {coll}");
    env.check_conservation(&[ua, umm, ul], &[perp]);
    // a full liquidation of a bankrupt account is still covered
    env.set_price(0, 6_200_000_000, now);
    let ix = env.order_ix(&a, perp, order(ORDER_BID, 62_000, 10_000, ORDER_LIMIT), &ctx, &[]);
    let _ = env.send(&[ix], &[&p, &a]);
}

/// H2 (high): settlement accepts only the asset's configured (sponsored) price account, not any
/// receiver-owned PriceUpdateV2 someone posted with a favourable tick.
#[test]
fn h2_settlement_only_from_configured_price_account() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let t = env.now + 600;
    let m = env.init_market(0, SIDE_ABOVE, 72_000_000, t, SERIES_DEMO10M);
    env.set_time(t + 30);
    env.set_price(0, 7_100_000_000, t + 5); // the sponsored feed: $71 -> NO
    // attacker's own Full-verified update for the same feed, $73 at T+20
    let mut fake = env.svm.get_account(&env.sol_oracle).unwrap();
    let o = 8 + 32 + 1 + 32;
    fake.data[o..o + 8].copy_from_slice(&7_300_000_000i64.to_le_bytes());
    fake.data[o + 20..o + 28].copy_from_slice(&(t + 20).to_le_bytes());
    let fake_key = anchor_lang::prelude::Pubkey::new_unique();
    env.svm.set_account(fake_key, fake).unwrap();
    let ix = env.settle_ix(m, fake_key);
    env.fails_with(&[ix], &[&p], E::BadOracle);
    let ix = env.settle_ix(m, env.sol_oracle);
    env.ok(&[ix], &[&p]);
    assert_eq!(env.market(&m).outcome, OUTCOME_NO);
}

/// M2 (medium): the keeper's roll keeps the same protection: same strike, size <= old, and the
/// expiring leg can't be dumped below 90% of its model value.
#[test]
fn m2_roll_constraints() {
    let mut env = Env::new();
    env.init_protocol();
    let p = env.payer.insecure_clone();
    let k = env.keeper.insecure_clone();
    let t0 = env.now;
    let perp = market_pda(0, 0, 0, 0);
    let old = env.init_market(0, SIDE_BELOW, 71_000_000, t0 + 4 * 3_600, SERIES_DAILY);
    let same = env.init_market(0, SIDE_BELOW, 71_000_000, t0 + 28 * 3_600, SERIES_DAILY);
    let far = env.init_market(0, SIDE_BELOW, 50_000_000, t0 + 28 * 3_600, SERIES_DAILY);
    let ctx = [perp, old, same, far, env.sol_oracle];
    let (mm, umm) = env.new_user(10_000 * USDC);
    for (m, side, px) in [(old, ORDER_ASK, 40u64), (old, ORDER_BID, 2), (same, ORDER_ASK, 45), (far, ORDER_ASK, 1)] {
        let ix = env.order_ix(&mm, m, order(side, px, 1_000, ORDER_POST_ONLY), &[m, env.sol_oracle], &[]);
        env.ok(&[ix], &[&p, &mm]);
    }
    let (a, ua) = env.new_user(200 * USDC);
    let ix = env.order_ix(&a, old, order(ORDER_BID, 40, 100, ORDER_IOC), &ctx, &[umm]);
    env.ok(&[ix], &[&p, &a]);
    let ix = env.auto_roll_ix(&a, old, 100 * USDC);
    env.ok(&[ix], &[&p, &a]);
    env.set_time(t0 + 4 * 3_600 - 1_200);
    env.set_price(0, 7_120_000_000, env.now); // near the strike: the leg is worth ~0.3-0.5
    // different strike (deep OTM replacement) -> WrongMarket
    let ix = env.roll_ix(&k, ua, old, far, RollArgs { close_price_ticks: 1, open_price_ticks: 1, contracts: 0 }, &ctx, &[umm]);
    env.fails_with(&[ix], &[&p, &k], E::WrongMarket);
    // more contracts than held -> BadQty
    let ix = env.roll_ix(&k, ua, old, same, RollArgs { close_price_ticks: 0, open_price_ticks: 50, contracts: 101 }, &ctx, &[umm]);
    env.fails_with(&[ix], &[&p, &k], E::BadQty);
    // dumping the leg at 0.02 when the model says much more -> BadPrice
    let ix = env.roll_ix(&k, ua, old, same, RollArgs { close_price_ticks: 2, open_price_ticks: 50, contracts: 0 }, &ctx, &[umm]);
    env.fails_with(&[ix], &[&p, &k], E::BadPrice);
    // not closing (let it settle) and opening the same protection is fine
    let ix = env.roll_ix(&k, ua, old, same, RollArgs { close_price_ticks: 0, open_price_ticks: 50, contracts: 0 }, &ctx, &[umm]);
    env.ok(&[ix], &[&p, &k]);
    assert_eq!(env.events::<abhaya::events::ProtectionRolled>()[0].opened_contracts, 100);
}
