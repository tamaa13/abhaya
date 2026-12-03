// Reading an account's history back from the chain: two real devnet histories (E2E run 3's wallet B, ab-web's test
// wallet), every transaction that touched the margin account or the owner's USDC account.
import assert from "node:assert/strict";
import { test } from "node:test";
import fx from "./fixtures/history-logs.json";
import { factsOf, type Fact } from "./history";

const [B, A] = fx.accounts;
const facts = (acc: typeof B, i: number): Fact[] => factsOf(acc.txs[i], acc.account, acc.owner);
const kinds = (f: Fact[]) => f.map((x) => x.k).join(",");

test("wallet B, whose History on a second browser was empty (F6) and missed the Pro open and the keeper's roll (F7)", () => {
  assert.equal(B.txs.length, 7);
  assert.deepEqual(facts(B, 0), [{ k: "created" }, { k: "faucet", amount: 1000 }]);
  // the Pro open: a short with "above" protection in one transaction, auto-renew on with its cap
  const open = facts(B, 1);
  assert.equal(kinds(open), "autoroll,deposit,fill,fill,protected");
  assert.deepEqual(open[0], { k: "autoroll", market: "Hk6M65HZkKNCa8hNdcJHMLTfqFJPYpQUGoyA5dGRstk5", cap: 13.2 });
  assert.deepEqual(open[2], { k: "fill", market: "Hk6M65HZkKNCa8hNdcJHMLTfqFJPYpQUGoyA5dGRstk5", buy: true, ticks: 5, lots: 88, fee: 0, maker: false });
  assert.equal((open[3] as Extract<Fact, { k: "fill" }>).buy, false);
  assert.equal((open[3] as Extract<Fact, { k: "fill" }>).lots, 7111);
  // the keeper's renewal, sent by the keeper: it touches the account, so it is in the account's history
  const roll = facts(B, 2).find((x) => x.k === "rolled");
  assert.deepEqual(roll, { k: "rolled", old: "Hk6M65HZkKNCa8hNdcJHMLTfqFJPYpQUGoyA5dGRstk5", next: "99UqhMV4ocYsfyToighTWme8DqJ3Jm2fsdEUBKexRz2a", closed: 88, opened: 88, premium: 0 });
  // auto-renew switched off (F3): no event says it, the instruction does
  assert.deepEqual(facts(B, 3), [{ k: "autoroll", market: "99UqhMV4ocYsfyToighTWme8DqJ3Jm2fsdEUBKexRz2a", cap: 0 }]);
  // 20 No: 20 Yes sold at 10¢
  assert.deepEqual(facts(B, 4), [{ k: "fill", market: "EHKtgQptSys7uwuP55TwhcfJVVGQ5tui2hjKQHHmSsSX", buy: false, ticks: 10, lots: 20, fee: 0, maker: false }]);
  // the keeper's claims pay two accounts in one transaction: only this account's is read
  assert.deepEqual(facts(B, 5), [{ k: "claimed", market: "99UqhMV4ocYsfyToighTWme8DqJ3Jm2fsdEUBKexRz2a", payout: 0 }]);
  assert.deepEqual(facts(B, 6), [{ k: "claimed", market: "EHKtgQptSys7uwuP55TwhcfJVVGQ5tui2hjKQHHmSsSX", payout: 20 }]);
});

test("wallet A: Simple opens and closes, withdrawals; nothing about another account is read as this one's", () => {
  assert.equal(A.txs.length, 12);
  assert.equal(kinds(facts(A, 3)), "autoroll,deposit,fill,fill,protected");
  assert.equal(kinds(facts(A, 4)), "autoroll,fill");
  assert.deepEqual(facts(A, 5), [{ k: "withdraw", amount: 51.08 }]);
  // read as another account, the same transactions say nothing
  for (const t of A.txs) assert.deepEqual(factsOf(t, B.account, B.owner), []);
});

test("a transaction with no logs or none of ours, or logs the parser refuses, is no facts", () => {
  assert.deepEqual(factsOf({ logs: [], ixs: [] }, B.account, B.owner), []);
  assert.deepEqual(factsOf({ logs: ["Program log: nothing of ours"], ixs: [] }, B.account, B.owner), []);
});
