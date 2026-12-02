# Localnet run 2: protection keeps you alive through a −8% move (2 Dec 2026)

**Setup:**
- **Program:** ab-program commit `27b24ce`, `abhaya.so` sha256 `48028a32795151ab5ca79c62085e9fa6fafee1a8950d7a5030c7abb49964a3f5`. This is the same binary deployed to devnet.
- **Validator:** `solana-test-validator` 4.1.2.
- **Bots:** `ENGINE=anchor`: keeper (lean listing), MM (all books), and the localnet scripts named below.

**Oracles are synthetic on localnet (disclosed).** Both price accounts are real devnet sponsored-feed bytes with only the price and publish_time patched:
- SOL `7UVimf…` at 72.17375892;
- an "−8%" copy `8b1Zq6…` at 66.399858.

**How the price "moves".** The admin repoints SOL with `set_asset` (`scripts/localnet/crash.ts`). On devnet the price comes from Pyth itself.

**Not publicly verifiable.** Localnet signatures live only in the discarded local ledger; the proof is the reproducible scripts plus these logs.

## Two users, same cash, same leverage

Both deposit 100 USDC and go long 13 SOL (notional ≈ 939 USDC, ~9.4x on the deposit).

| | Positions | Collateral after trades |
|---|---|---|
| A | 13 SOL long, no protection | 99.530385 |
| B | 13 SOL long + 100 YES "SOL below 70" (daily, 3 Dec 08:00Z), via `place_protected` + a perp top-up | 81.530284 |

**Prediction** (`scripts/localnet/health.ts --crash`, the keeper's own pre-filter `src/keeper/risk.ts` `accountHealth`, maintenance = model-only credit):

| | at 72.174 | at 66.400 (−8%) |
|---|---|---|
| A | E 98.56 / MM 46.91, safe | **E 23.50 / MM 43.16: LIQUIDATABLE** |
| B | E 91.80 / MM 23.46, safe | **E 93.27 / MM 42.15: safe** |

## What happened on-chain (UTC)

| Time | Event |
|---|---|
| 14:53:39 | admin `set_asset` SOL → the −8% price account (`5n5HdjR1…`) |
| 14:53:59 | keeper `liquidate` A (`4uzX8ZdZ…`, 39,606 CU): **`Liquidated` lots 13000 @ 66.399858, equity_before 23.498539, mm 43.159908, insurance_used 0** |
| 14:54:00 | keeper unwinds the inherited 13 SOL: IOC reduce-only sell (`iqpdLTrc…`, 13,736 CU), 3 fills against the MM |
| after | A: perp 0, collateral 14.866557 (realized −76.03 incl. liquidation fee). **B: still 13 SOL + 100 YES, untouched.** Keeper liquidator: flat |

The program's liquidation numbers equal the keeper's pre-filter: 23.498539 vs 23.50 equity, 43.159908 vs 43.16 MM.

## A flaw this run exposed (and the fix)

The unwind sold to the MM's bids at 72.149 / 72.113 / 72.076, while the oracle said 66.40. The liquidator gained 74.34 at the MM's expense.

**Cause:** the MM re-read which price account `Config.assets[a].oracle` points to only every 30 s. So for up to 30 s after the repoint it still quoted around the old account.

**Impact:**
- On devnet the oracle address never changes (the sponsored PDA), and the MM re-reads the price itself every 2 s. So this is mostly a localnet artifact of simulating moves by repointing.
- Fixed anyway: the oracle address is now refreshed every 5 s (`src/chain/anchor.ts`, `oracleAccount`).
- Residual risk on devnet: the sponsored feed updates every ~32 s (SOL) / ~65 s (BTC). The MM's quotes can never be fresher than the program's own oracle, and liquidations execute at that same oracle price.

## Reproduce

See "Localnet end-to-end" in `bots/README.md`, then:

```sh
node scripts/localnet/scenario.ts 100 13000 150   # opens A and B (top B up with trade.ts if the book was thin)
node scripts/localnet/health.ts --crash
node scripts/localnet/crash.ts SOL
```

**Note:** in this run user A's 13 SOL order consumed most of the MM's 15 SOL ask depth, so B's protected order first filled only 2 SOL and 100 of 150 contracts. B was then topped up to 13 SOL with `trade.ts localnet-user-b 0 11000` once the MM requoted. The comparison above uses the final, equal positions.
