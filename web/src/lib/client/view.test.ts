import assert from "node:assert/strict";
import { test } from "node:test";
import { skippedLine } from "./view";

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
