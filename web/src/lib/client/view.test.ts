import assert from "node:assert/strict";
import { test } from "node:test";
import type { Leg } from "./types";
import { settleState, skippedLine } from "./view";

const leg = (side: "above" | "below", strike: number, qty: number, settled?: Leg["settled"]): Leg => ({
  market: { id: "m", asset: "SOL", side, strike, expiry: 1000, series: "predict-hourly" },
  qty,
  cost: 1,
  openedAt: 0,
  settled,
});
const px = (x: number) => x.toFixed(2);
const pay = (x: number) => "$" + x.toFixed(0);

test("an outcome position around its expiry: running, settling, then settled with the price, the lag and what it pays", () => {
  assert.equal(settleState(leg("above", 72, 5), 999, px, pay).state, "open");
  assert.deepEqual(settleState(leg("above", 72, 5), 1000, px, pay), { state: "settling", text: "Settling: waiting for the oracle price at the expiry." });
  // Yes on "above 72", settled at 72.31 on a price published 4 s after the expiry: right, 5 contracts pay $5
  assert.equal(settleState(leg("above", 72, 5, { price: 72.31, lag: 4, late: false }), 1010, px, pay).text, "Settled at 72.31, a price published 4 s after the expiry. You were right: $5 is being paid.");
  // No on the same market loses
  assert.equal(settleState(leg("above", 72, -5, { price: 72.31, lag: 4, late: false }), 1010, px, pay).text, "Settled at 72.31, a price published 4 s after the expiry. It went the other way: nothing is paid.");
  // "below 64.8" held as protection, price ended under it, and the program flagged the settlement late
  assert.equal(settleState(leg("below", 64.8, 16, { price: 63.9, lag: 150, late: true }), 2000, px, pay).text, "Settled at 63.90, a price published 150 s after the expiry (late: over 120 s). You were right: $16 is being paid.");
  // exactly at the strike neither side is paid
  assert.match(settleState(leg("above", 72, 5, { price: 72, lag: 1, late: false }), 1010, px, pay).text, /nothing is paid/);
  assert.match(settleState(leg("above", 72, -5, { price: 72, lag: 1, late: false }), 1010, px, pay).text, /nothing is paid/);
});

const money = (x: number) => "$" + x.toFixed(2);
const hm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const T = Date.UTC(2026, 11, 3, 8, 0) / 1000; // the leg ends 08:00 UTC

test("a skipped renewal says why, in money, and until when the keeper keeps trying", () => {
  const sk = { reason: 1 as const, est: 6.1, cap: 5, at: 0 };
  assert.equal(skippedLine(sk, T, T - 1800, money, hm), "Protection did not renew: it would cost $6.10, above your cap of $5.00. Trying again until 07:55.");
  // inside the last five minutes it is final: the leg simply ends
  assert.equal(skippedLine(sk, T, T - 120, money, hm), "Protection did not renew: it would cost $6.10, above your cap of $5.00. It ends at 08:00 as it is.");
  assert.equal(skippedLine({ ...sk, reason: 2 }, T, T - 1800, money, hm), "Protection did not renew: nobody was selling the next one at a fair price. Trying again until 07:55.");
  assert.equal(skippedLine({ ...sk, reason: 3, est: 3.2 }, T, T - 1800, money, hm), "Protection did not renew: not enough free collateral ($3.20 needed). Trying again until 07:55.");
});
