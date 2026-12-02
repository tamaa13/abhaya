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
    let orders: Vec<OrderArgs> = (0..8).map(|_| order(ORDER_BID, 1, u32::MAX as u64, ORDER_LIMIT)).collect();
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
