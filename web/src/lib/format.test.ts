// How an expiry is named (PM, 4 Dec: History said "at Fri 15:00" on a Friday for the next Friday's expiry).
import assert from "node:assert/strict";
import { test } from "node:test";
import { when } from "./format";

// (local times: the reader's own zone, whatever this machine's is)
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo, d, h, mi).getTime();
const FRI = at(2026, 11, 4, 12); // Friday 4 Dec 2026, noon

test("an expiry later today is named by its time alone", () => {
  assert.equal(when(at(2026, 11, 4, 15), FRI), "15:00");
});

test("an expiry a week away, on the same weekday, is named by its date: never a weekday that reads as today", () => {
  const s = when(at(2026, 11, 11, 15), FRI);
  assert.equal(s, "11 Dec 15:00");
  assert.doesNotMatch(s, /Mon|Tue|Wed|Thu|Fri|Sat|Sun/);
});

test("an expiry tomorrow, or in a few days, is named by its date too", () => {
  assert.equal(when(at(2026, 11, 5, 15), FRI), "5 Dec 15:00");
  assert.equal(when(at(2026, 11, 8, 8), FRI), "8 Dec 08:00");
});

test("a past expiry (a settled contract) is named by its date, or its time if it was today", () => {
  assert.equal(when(at(2026, 11, 3, 15), FRI), "3 Dec 15:00");
  assert.equal(when(at(2026, 11, 4, 8), FRI), "08:00");
});
