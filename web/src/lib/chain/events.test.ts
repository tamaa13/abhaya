// The renewal events, parsed from the logs of two real devnet transactions (fixtures/roll-logs.json).
import assert from "node:assert/strict";
import { test } from "node:test";
import fx from "./fixtures/roll-logs.json";
import { rollEvents } from "./events";

test("a renewal: the old leg closed, the next one opened, for 3.20 USDC", () => {
  const ev = rollEvents(fx.rolled.logs);
  assert.equal(ev.length, 1, "fills in the same transaction are not renewal events");
  const e = ev[0];
  assert.equal(e.kind, "rolled");
  if (e.kind !== "rolled") return;
  assert.equal(e.premium, 3.2);
  assert.equal(e.closed, 10);
  assert.equal(e.opened, 10);
  assert.equal(e.user, "55KJZL68hLwXcEs2RpgAzmYWY9Gn9KKF9SUUFZ8k3etq");
  assert.notEqual(e.oldMarket, e.newMarket);
});

test("a skipped renewal: 6.10 estimated against a cap of 5.00, reason 1, nothing traded", () => {
  const ev = rollEvents(fx.skipped.logs);
  assert.deepEqual(
    ev.map((e) => e.kind),
    ["skipped"],
  );
  const e = ev[0];
  if (e.kind !== "skipped") return;
  assert.equal(e.reason, 1);
  assert.equal(e.est, 6.1);
  assert.equal(e.cap, 5);
  // it is the leg the renewal above had just opened
  const rolled = rollEvents(fx.rolled.logs)[0];
  assert.equal(e.oldMarket, rolled.kind === "rolled" ? rolled.newMarket : "");
});

test("no logs, or another program's logs: no events", () => {
  assert.deepEqual(rollEvents(null), []);
  assert.deepEqual(rollEvents(["Program 11111111111111111111111111111111 invoke [1]", "Program 11111111111111111111111111111111 success"]), []);
});
