import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_MS, MARKETS } from "./params";
import { normCdf, outcomeValue } from "./model";
import { initialMargin, liquidationPrice } from "./margin";
import { defaultStrike, payoff, quote, strikeLadder } from "./quote";

const now = 1_800_000_000_000;

test("normCdf", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs(normCdf(-1.96) - 0.025) < 1e-4);
});

test("above + below = 1, and expiry is intrinsic", () => {
  const a = outcomeValue("above", 200, 190, 0.7, 1 / 365);
  const b = outcomeValue("below", 200, 190, 0.7, 1 / 365);
  assert.ok(Math.abs(a + b - 1) < 1e-9);
  assert.equal(outcomeValue("below", 180, 190, 0.7, 0), 1);
  assert.equal(outcomeValue("below", 200, 190, 0.7, 0), 0);
});

test("unprotected leverage caps: SOL 10x, BTC 20x", () => {
  for (const [asset, price] of [["SOL", 200], ["BTC", 100_000]] as const) {
    const m = MARKETS[asset];
    const im = initialMargin({ collateral: 0, perp: { side: "long", size: 1000 / price, entry: price }, covers: [] }, price, m, now);
    assert.ok(Math.abs(1000 / im - m.maxLeverage) < 1e-9);
  }
});

test("protection lowers margin and moves liquidation away, long and short", () => {
  for (const side of ["long", "short"] as const) {
    const t0 = { asset: "SOL" as const, side, notional: 1000, leverage: 10, price: 200, now, strike: 0, expiry: now + DAY_MS };
    const ladder = strikeLadder("SOL", side, 200);
    const strike = defaultStrike(ladder, quote({ ...t0, strike: ladder[0] }).without.liquidation);
    const q = quote({ ...t0, strike });
    assert.ok(q.with.minMargin < q.without.minMargin, "margin");
    assert.ok(q.with.maxLeverage > 10 && q.with.maxLeverage <= 20, `max leverage ${q.with.maxLeverage}`);
    assert.ok(q.without.liquidation !== null && q.with.liquidation !== null);
    assert.ok(q.with.distance! > q.without.distance!, "liquidation distance");
    assert.ok(q.with.cost > 0 && q.with.costPerDay > 0 && q.with.costPerDay < 0.03);
  }
});

test("15x is refused without protection and accepted with it", () => {
  const ladder = strikeLadder("SOL", "long", 200);
  const q = quote({ asset: "SOL", side: "long", notional: 1000, leverage: 15, price: 200, now, strike: ladder[1], expiry: now + DAY_MS });
  assert.equal(q.without.allowed, false);
  assert.equal(q.with.allowed, true);
});

test("strike ladder sits on the losing side", () => {
  assert.ok(strikeLadder("SOL", "long", 200).every((k) => k < 200));
  assert.ok(strikeLadder("BTC", "short", 100_000).every((k) => k > 100_000));
});

test("liquidation price of a 10x long is about 5.3% down", () => {
  const p = liquidationPrice({ collateral: 100, perp: { side: "long", size: 5, entry: 200 }, covers: [] }, 200, MARKETS.SOL, now);
  assert.ok(p !== null && Math.abs(p / 200 - (1 - 0.0526)) < 0.002, String(p));
});

test("payoff: protection pays below the strike and costs its premium above", () => {
  const t = { asset: "SOL" as const, side: "long" as const, notional: 1000, leverage: 10, price: 200, now, strike: 190, expiry: now + DAY_MS };
  const q = quote(t);
  const pts = payoff(t, q);
  const lo = pts[0];
  const hi = pts[pts.length - 1];
  assert.ok(lo.with > lo.without);
  assert.ok(Math.abs(hi.without - hi.with - q.with.cost) < 1e-9);
});
