// One asset's candles in one size, as the store keeps them: history pages and live prices, step by step.
// (The arithmetic underneath is tested in timeframes.test.ts.)
import assert from "node:assert/strict";
import { test } from "node:test";
import { KEEP, withNewest, withOlder, withPrice, type Candle, type HistoryBody, type Series } from "./store";

const M = 60_000;
const T0 = Date.UTC(2026, 11, 3, 3);
const empty = (minutes: number): Series => ({ candles: [], minutes, status: "loading", source: null, kind: null, loadingMore: false, exhausted: false });
const run = (n: number, first: number, minutes: number, p = 70): Candle[] => Array.from({ length: n }, (_, k) => [first + k * minutes * M, p, p + 1, p - 1, p] as Candle);
const body = (candles: Candle[], more = true, source = "Coinbase"): HistoryBody => ({ source, kind: "candles", candles, more });

test("live prices arrive before the history: the series starts from them, and the history is laid under it when it comes", () => {
  let s = empty(15);
  s = withPrice(s, T0 + 31 * M, 71.3).series;
  s = withPrice(s, T0 + 33 * M, 71.6).series;
  assert.deepEqual(s.candles, [[T0 + 30 * M, 71.3, 71.6, 71.3, 71.6]]);
  assert.equal(s.status, "loading");
  // the newest page: three candles, the last one the quarter of an hour that is still forming
  const page: Candle[] = [
    [T0, 70, 71, 69, 70.5],
    [T0 + 15 * M, 70.5, 72, 70.2, 71.8],
    [T0 + 30 * M, 71.8, 71.9, 71, 71.2],
  ];
  s = withNewest(s, body(page));
  assert.equal(s.status, "ok");
  assert.equal(s.source, "Coinbase");
  assert.equal(s.candles.length, 3);
  // it opens where the exchange's candle did, and closes on the live price
  assert.deepEqual(s.candles[2], [T0 + 30 * M, 71.8, 71.9, 71, 71.6]);
});

test("no source has the history: the series says so and keeps drawing from the live price; a later answer mends it", () => {
  let s = withNewest(empty(5), null);
  assert.equal(s.status, "none");
  s = withPrice(s, T0 + M, 70).series;
  assert.equal(s.candles.length, 1);
  s = withNewest(s, body([], false, "none"));
  assert.equal(s.status, "none");
  s = withNewest(s, body(run(3, T0 - 10 * M, 5)));
  assert.equal(s.status, "ok");
  assert.equal(s.candles.length, 3);
  // (and once it has been read, a read that fails later does not take it away)
  assert.equal(withNewest(s, null).status, "ok");
});

test("a candle goes by with no price (the tab slept): the series reports the hole so the history is read again, and nothing is made up", () => {
  let s: Series = { ...empty(1), status: "ok", candles: run(3, T0, 1) };
  const next = withPrice(s, T0 + 3 * M + 5000, 70.4);
  assert.equal(next.gap, false);
  s = next.series;
  const late = withPrice(s, T0 + 9 * M, 72);
  assert.equal(late.gap, true);
  // the price is still shown, in its own minute; the five minutes without a price have no candles
  assert.equal(late.series.candles.length, 5);
  assert.equal(late.series.candles[4][0], T0 + 9 * M);
  // the newest page read again fills them with the exchange's own
  const mended = withNewest(late.series, body(run(10, T0, 1, 71)));
  assert.equal(mended.candles.length, 10);
  assert.deepEqual(mended.candles.map((c) => c[0]), run(10, T0, 1).map((c) => c[0]));
  assert.equal(mended.candles[9][4], 72);
});

test("going back: an older page goes in front; an empty one, or one that adds nothing, ends the history", () => {
  let s: Series = { ...empty(60), status: "ok", candles: run(4, T0, 60), loadingMore: true };
  s = withOlder(s, body(run(3, T0 - 3 * 60 * M, 60, 60)));
  assert.equal(s.candles.length, 7);
  assert.equal(s.candles[0][0], T0 - 3 * 60 * M);
  assert.equal(s.loadingMore, false);
  assert.equal(s.exhausted, false);
  // a read that failed is not the end of the history
  const failed = withOlder({ ...s, loadingMore: true }, null);
  assert.equal(failed.exhausted, false);
  assert.equal(failed.loadingMore, false);
  assert.equal(withOlder(s, body([], false)).exhausted, true);
  assert.equal(withOlder(s, body(run(2, T0, 60))).exhausted, true);
  // and the series stops growing at what it keeps
  const full: Series = { ...s, candles: run(KEEP - 1, T0, 60) };
  assert.equal(withOlder(full, body(run(5, T0 - 5 * 60 * M, 60))).exhausted, true);
});

test("after a hole too long for one page to bridge, what was older goes, and can be read again", () => {
  const old: Series = { ...empty(1), status: "ok", candles: [...run(5, T0 - 1000 * M, 1), [T0 + 4 * M, 70, 70, 70, 70]], exhausted: true };
  const s = withNewest(old, body(run(5, T0, 1)));
  assert.equal(s.candles[0][0], T0);
  assert.equal(s.candles.length, 5);
  assert.equal(s.exhausted, false);
});
