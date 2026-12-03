// What a position owes that has not yet been taken from collateral (funding, and since program v0.3 its side's share
// of a socialized loss). Indices are 1e-12 USDC per lot.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PublicKey } from "@solana/web3.js";
import { live, owed, type ChainOrder } from "./read";

const M = { cumFunding: 0, cumLossLong: 0, cumLossShort: 0 };

test("nothing has moved since the snapshots: nothing is owed", () => {
  assert.equal(owed(1000, 7, 3, 9, { cumFunding: 7, cumLossLong: 3, cumLossShort: 9 }), 0);
});

test("funding: a long pays when the index rose, a short receives", () => {
  assert.equal(owed(1000, 0, 0, 0, { ...M, cumFunding: 5e9 }), 5);
  assert.equal(owed(-1000, 0, 0, 0, { ...M, cumFunding: 5e9 }), -5);
});

test("socialized loss: only the position's own side counts, and it is rounded up to a micro-USDC against the account", () => {
  assert.equal(owed(2000, 0, 0, 0, { ...M, cumLossLong: 3e9, cumLossShort: 8e9 }), 6); // a long ignores the short index
  assert.equal(owed(-2000, 0, 0, 0, { ...M, cumLossLong: 3e9, cumLossShort: 8e9 }), 16);
  assert.equal(owed(1, 0, 0, 0, { ...M, cumLossLong: 1 }), 1e-6); // 1e-12 USDC owed is charged as 1e-6
  assert.equal(owed(1000, 0, 2e9, 0, { ...M, cumLossLong: 2e9 }), 0); // already settled up to the snapshot
});

test("a quote whose time has run out is not in the book: good-till-cancelled and unexpired orders stay", () => {
  const maker = PublicKey.default;
  const o = (price: number, expiresAt: number): ChainOrder => ({ maker, price, size: 1, ticks: price * 1000, lots: 1000, expiresAt });
  const now = 1_000_000;
  const book = [o(72.1, 0), o(72.0, now + 30), o(71.9, now), o(71.8, now - 60)];
  assert.deepEqual(
    live(book, now).map((x) => x.price),
    [72.1, 72.0],
  );
  // a book made only of expired quotes is an empty book
  assert.equal(live([o(72, now - 1)], now).length, 0);
});
