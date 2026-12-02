// The chart's candles: live prices folded into five-minute candles, history laid under them, and the 24-hour
// figures read off the same candles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf, fold, merge, type Candle } from "./store";

const M5 = 300_000;
const T = Date.UTC(2026, 11, 2, 18, 0); // a five-minute boundary

test("a price is folded into its five minutes; the next five minutes open where the last closed", () => {
  let c: Candle[] = [];
  c = fold(c, T + 10_000, 72.1);
  assert.deepEqual(c, [[T, 72.1, 72.1, 72.1, 72.1]]);
  c = fold(c, T + 120_000, 72.4);
  c = fold(c, T + 200_000, 71.9);
  assert.deepEqual(c, [[T, 72.1, 72.4, 71.9, 71.9]]);
  c = fold(c, T + M5 + 1000, 72.0);
  assert.deepEqual(c[1], [T + M5, 71.9, 72.0, 71.9, 72.0]);
  // a price older than the newest candle changes nothing
  assert.equal(fold(c, T - M5, 80).length, 2);
});

test("history is laid under the live candles, and the candle they share opens where the history's did", () => {
  const history: Candle[] = [
    [T - 2 * M5, 71.0, 71.5, 70.8, 71.2],
    [T - M5, 71.2, 71.9, 71.1, 71.8],
    [T, 71.8, 72.3, 71.7, 72.2],
  ];
  // the page opened three minutes into the 18:00 candle and has seen 72.1, 72.4
  const live = fold(fold([], T + 180_000, 72.1), T + 240_000, 72.4);
  const out = merge(history, live);
  assert.equal(out.length, 3);
  assert.deepEqual(out[2], [T, 71.8, 72.4, 71.7, 72.4]);
  assert.deepEqual(out[0], history[0]);
  // no live candle yet: the history as it is
  assert.deepEqual(merge(history, []), history);
  // the history ends before the live candles begin: the first live candle opens at the history's last close
  assert.deepEqual(merge(history.slice(0, 2), live)[2], [T, 71.8, 72.4, 71.8, 72.4]);
});

test("the 24-hour figures come from the candles, and are absent until the candles reach back a day", () => {
  const now = T + 60_000;
  assert.equal(dayOf([[T, 72, 72, 72, 72]], now), null, "a chart that began when the page opened has no 24-hour figures");
  const day: Candle[] = [];
  for (let k = 300; k >= 0; k -= 1) day.push([T - k * M5, 70 + (k % 7), 70 + (k % 7) + 1, 70 + (k % 7) - 1, 70 + ((k + 1) % 7)]);
  const d = dayOf(day, now)!;
  const within = day.filter((c) => c[0] + M5 > now - 24 * 3600_000);
  assert.equal(within.length, 288 + 1, "24 hours of five-minute candles and the one in progress");
  assert.equal(d.open, within[0][1]);
  assert.equal(d.high, 77);
  assert.equal(d.low, 69);
});
