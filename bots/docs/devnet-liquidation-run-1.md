# Devnet liquidation run 1: twins on real prices (started 2 Dec 2026)

**Goal (PM):** show on devnet, with **real Pyth prices only** (the oracle is never touched), that an unprotected leveraged position gets liquidated by the keeper on an adverse move, while an identical position with protection stays open.

**Setup:**
- Program: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`.
  - Opened on ab-program commit `27b24ce` (sha256 `48028a32…`).
  - Upgraded to `178f1fe` (v0.2, auto-roll) during the run. The margin rules are unchanged.
- Oracles: the Pyth-sponsored devnet `PriceUpdateV2` accounts, SOL `7UVimf…` and BTC `4cSM2e…`.
- Market maker and keeper: this repo's `pnpm mm` and `pnpm keeper` (ENGINE=anchor), running against devnet. Transactions are sent through Helius; reads go to the public RPC.
- Script: `scripts/twins.ts`, with three pairs: `sol1`, `btc1l`, `btc1s`.
- Health log: [`devnet-liquidation-run-1.health.jsonl`](devnet-liquidation-run-1.health.jsonl), every 2 minutes.
  - It uses the keeper's own pre-filter (`src/keeper/risk.ts` `accountHealth`).
  - Rows before 15:44Z hold the SOL pair only, keyed `A`/`B`. Later rows key every pair as `<tag>:A` / `<tag>:B`.

## A constraint that shapes the setup

The program runs the **initial** check (equity ≥ IM) on `withdraw` and on every order. So an account can never be withdrawn to "just above maintenance". The tightest honest setup is equity ≈ IM. Liquidation (equity < MM, with MM = IM / 2) then needs a real adverse move of about **5.4% for SOL 10x** and **2.6% for BTC 20x**.

## The twins

Each pair deposits 1,000 test USDC per account, opens the same perp, and withdraws the **same** amount from both accounts, so net cash is equal. B also holds protection.

| pair | A (unprotected) | B (protected) | withdrawn (each) |
|---|---|---|---|
| `sol1` SOL long | 50 SOL @ 72.010 | 50 SOL @ 72.057 + 690 × "below 61.2" + 100 × "below 64.8" (weekly, 4 Dec 08:00Z) | 624 |
| `btc1l` BTC long | 0.05 BTC @ 59,322.5 | 0.05 BTC @ 59,350.9 + 120 × "below 55,000" + 60 × "below 57,200" (weekly) | 848 |
| `btc1s` BTC short | −0.05 BTC @ 59,238.5 | −0.05 BTC @ 59,238.3 + 240 × "above 63,800" + 60 × "above 61,600" (weekly) | 841 |

**Accounts:**

| | A owner / UserAccount | B owner / UserAccount |
|---|---|---|
| `sol1` | `DY3MRQLx…` / `DTqaqVNkhpFoS7auoKNWjoySS65WVLWV8t9n7TLYFy3j` | `7qV3RScp…` / `FJarLo7wqZ32DNcuDp3akDb4hFdkvRt5BhHQTRmUfJVG` |
| `btc1l` | `Hw1Cm8mj…` / `Gs5QReSFbG13pdgHrHAUK6yBiDHoze1MizKWumDGKdWv` | `3xjmMwzA…` / `GcohMgPFeKUjLMkNs8VgTq5U71Y5VJXwFz4ieMZYEysm` |
| `btc1s` | `EeXsGepa…` / `EsC7QL2Qmjut24QrAddjvtkaVVc1wQDsCLRX2uY4oM9r` | `4n3Twop4…` / `Es7x6x5RUPNLxt59JM7ecC3529aAuRVTiF4Pvog9VT4J` |

### Liquidation prices after setup (shared model, 15:44:48Z: SOL 71.826, BTC 59,350.8)

| pair | A | B |
|---|---|---|
| `sol1` | 67.922 (**−5.44%**) | 53.409 (**−25.64%**) |
| `btc1l` | 57,756 (**−2.69%**) | 56,275 (**−5.18%**) |
| `btc1s` | 60,867 (**+2.56%**) | 63,827 (**+7.54%**) |

A real move into the gap between A and B liquidates A, and the keeper should send `liquidate`, while B stays open.

### Transactions (devnet explorer)

| step | tx |
|---|---|
| sol1 A opens 50 SOL long | [`tRutEXK9…`](https://explorer.solana.com/tx/tRutEXK97yiMV77qA2o44s6icesARw4baooJZkzqF1bypqAaMXTvc2Z2CtNZv8Y4qPGYvJr1scGuccAGBiaFRtz?cluster=devnet) |
| sol1 B `place_protected` 50 SOL + 690 × below 61.2 (`ProtectedOpened` IM 359.13 → 341.10) | [`2HxysUjc…`](https://explorer.solana.com/tx/2HxysUjcXyEWZMC7Rnjvxy9Ju4W1XiLwXEcH5cKFrjWx9TkHcWonQmj1gJopQyHGbfK8CuVCdgpv8FEkrWgcGCkN?cluster=devnet) |
| sol1 A withdraws 624 | [`4bjmBr2i…`](https://explorer.solana.com/tx/4bjmBr2iqew6kiXBqYv5SJfgrJnWbcedZdkUXYyE8K95sgXe1waPEDjXc7tBa4EqSgYjqbraH5cJDixhBohWLYLT?cluster=devnet) |
| sol1 B withdraws 624 | [`3dLpFfT1…`](https://explorer.solana.com/tx/3dLpFfT17G67DGXQ8CyN634KpyScP1cKdohvohYSy2RuTjP46V9oJbQ4n2w1nyqDsnJN1nD6esfVpRfTjrfPi3ur?cluster=devnet) |
| sol1 B adds 100 × below 64.8 (fills the valley, see below) | [`2mivoNB3…`](https://explorer.solana.com/tx/2mivoNB3aJuZ8Chqz1AZq1zQBux1X4XRbmUdAeCLY1fUjTaEVbtDqP1cQx9n4uzaNBpWhnMbpqs9LqZEuGsyz5EU?cluster=devnet) |
| btc1l A opens 0.05 BTC long | [`3auG3kES…`](https://explorer.solana.com/tx/3auG3kESWpjC6QBuqRkmo8P23kk8yDDJ7RKnDTqTk4pAQ2R4Gv4vjU4vExfkyF3iksqYjayKReRJxSG2BQSPFC3L?cluster=devnet) |
| btc1l B `place_protected` 0.05 BTC + 120 × below 55,000 (IM 148.30 → 136.60) | [`3zii1HEq…`](https://explorer.solana.com/tx/3zii1HEqh3MqPV7jZBbfwmoMy32AvxfQj4sJGuA4cGeMuLKHF5s7omE88F3GyJxHFtgTaDJgXncBfibMiP7WB6FD?cluster=devnet) |
| btc1l B adds 60 × below 57,200 | [`5CQ2yvdC…`](https://explorer.solana.com/tx/5CQ2yvdC1hNe419AyU9jKHJCUke7jdD3dut3WTEW816TZHXR4GTfM5ouVGkiKVTXrARUNqtpt1ofbX35n6uXPVt2?cluster=devnet) |
| btc1s A opens 0.05 BTC short | [`57cKX1Ee…`](https://explorer.solana.com/tx/57cKX1EeWfAG3DgroTX3Uujr2akWaeDeaZ2uJt5XRsqgmpnzNDeq8fQsoNEU2kS4TyeUBXAd9YHZ7vujPzwJaGWi?cluster=devnet) |
| btc1s B `place_protected` (landed **twice**, see incident) | [`5c2K35cT…`](https://explorer.solana.com/tx/5c2K35cTe36dLgz4ZGc5CMR56TyN5pLYCtZ8GbJTWpkcQxNaDxVUy7KpBkosz4QXg8qX6m4dhvpMFkFxzQTVbTDY?cluster=devnet) |
| btc1s B reduce-only buy-back of the extra 0.05 BTC | [`46EV3MMs…`](https://explorer.solana.com/tx/46EV3MMswu86F14oACLUeD5nkhA79LSbiszLVGBCQWFYH4YhjT2bNzboxwvdEkWHmhAkhh8FZkG1kj1hmEw3EtSC?cluster=devnet) |
| btc1s B adds 60 × above 61,600 | [`3mJj7Fot…`](https://explorer.solana.com/tx/3mJj7FotgTotKWczNTQqUhoia4hD6SoekWDHpharh2QFHdo9L9YyYPDrwYVwrxK4Pp86TQMUKfZDLvVx3vW79NEZ?cluster=devnet) |
| btc1l A / B withdraw 848 | [`5DX9PvnR…`](https://explorer.solana.com/tx/5DX9PvnRck3v7xhL1usDUyQs5Qdm7o1zu2r5HLi91BwKkxsyY5h6Cg22XnrzWr6g5WFoxp89wSqetMbzPUDfie8q?cluster=devnet) / [`51XxQFPX…`](https://explorer.solana.com/tx/51XxQFPXi9cvNCBnSL92xPBg6VTk7s4Lr3uhMhqygQ2LgVKYucSyhRJPpZVb3sLGGjc8omwP6M539ffWcLTmN5Nr?cluster=devnet) |
| btc1s A / B withdraw 841 | [`7YJoqNx2…`](https://explorer.solana.com/tx/7YJoqNx25wTHDeBfGVftaV3C7XnJqvnGkjVerHhZC9AjJZcXkYdwZHTmD8GsmokDroSXXuGcGvwKLEZVKC3EjjD?cluster=devnet) / [`3CQxMrop…`](https://explorer.solana.com/tx/3CQxMropVtHH2FL2prhZDBSBuKfcxBBNq2GGqkrrjUEaLAbeCAMC8ve8RVkcsYNeCjnwV1gu6eeGbkCcGqgSidr3?cluster=devnet) |

## Findings so far

1. **A far strike alone leaves a "valley".**
   - With only the −15% strike, sol1 B's liquidation price was −9.4%, not the ~−15% the protection audit predicted for the same contracts per SOL.
   - Why: between about −9% and −15%, the perp loss grows faster than the far contract gains value. B also has ~3% less effective equity than the audit's ideal case, because its entry was 0.24 above the oracle.
   - Fix: 100 × "below 64.8" (≈$3) moved it to −25.6%.
   - Consequence: the ticket's default must be chosen with `liquidationPrice()` on the real post-trade portfolio, possibly with 2 rungs. ab-web has been told.
2. **Incident: a retry doubled a position.**
   - btc1s B's `place_protected` hit HTTP 429 during *confirmation* on the public RPC, but the transaction had landed. My shell retry sent it again.
   - Result: B was short 0.10 BTC with 240 contracts.
   - Fixed: the extra 0.05 BTC was bought back reduce-only (tx above). B keeps the extra 120 "above 63,800" contracts, ≈$4.80 more premium, which is why its liquidation distance (+7.54%) is wider than the BTC long B's.
   - Prevention: `twins.ts open` now refuses if the account already has a perp position, and withdraw retries only on errors from before the send.

## Timeline

| time (UTC) | SOL | BTC | event |
|---|---|---|---|
| 15:33 | ~71.9 | | sol1 A and B opened |
| 15:34 | 71.816 | | sol1 withdrawals; health log starts |
| 15:40–15:43 | | ~59,340 | btc1l and btc1s opened, protection added, withdrawals |
| 15:44:48 | 71.826 | 59,350.8 | all three pairs live (liquidation prices above) |

(continues in the health log; each keeper `liquidate` tx and the B account's state at that moment will be added here)
