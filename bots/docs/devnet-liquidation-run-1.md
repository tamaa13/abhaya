# Devnet liquidation run 1: twins on real prices (started 2 Dec 2026)

**Goal (PM):** show on devnet, with **real Pyth prices only** (the oracle is never touched), that an unprotected leveraged long gets liquidated by the keeper on an adverse move, while an identical long with protection stays open.

**Setup:**
- Program: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK` at ab-program commit `27b24ce` (sha256 `48028a32…`).
- Oracle: the Pyth-sponsored SOL/USD `PriceUpdateV2` on devnet, `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`.
- Market maker and keeper: this repo's `pnpm mm` and `pnpm keeper` (ENGINE=anchor), running against devnet.
- Script: `scripts/twins.ts` (tag `sol1`).
- Health log: [`devnet-liquidation-run-1.health.jsonl`](devnet-liquidation-run-1.health.jsonl), one line every 2 minutes, computed with the keeper's own pre-filter (`src/keeper/risk.ts` `accountHealth`).

## A constraint that shapes the setup

The program runs the **initial** margin check (equity ≥ IM) on `withdraw` and on every order. So an account can never be withdrawn to "just above maintenance". The tightest honest setup is equity ≈ IM. From there a 10x SOL long needs a real move of about **−5.4%** before equity < MM (MM = IM / 2) and the keeper may liquidate it.

## The twins

| | A (unprotected) | B (protected) |
|---|---|---|
| owner | `DY3MRQLxwEyQnBeidKZTsTHRGDh6QvQyeyfY9iqCmNJ4` | `7qV3RScpsjJj7kZ6ujSnm21GjFW3eP7Z7M7bWvsSo9tx` |
| UserAccount (sub 0) | `DTqaqVNkhpFoS7auoKNWjoySS65WVLWV8t9n7TLYFy3j` | `FJarLo7wqZ32DNcuDp3akDb4hFdkvRt5BhHQTRmUfJVG` |
| deposit | 1,000 USDC (devnet faucet) | 1,000 USDC |
| perp | long 50 SOL, avg 72.010 | long 50 SOL, avg 72.057 |
| protection | none | 690 YES "SOL below 61.2", weekly (4 Dec 08:00Z), $15.20; + 100 YES "below 64.8" weekly (pending, see below) |
| withdrawn | 624 USDC | 624 USDC (same net cash as A) |

### Transactions (devnet)

| step | tx |
|---|---|
| A opens 50 SOL long (IOC vs the MM) | [`tRutEXK9…`](https://explorer.solana.com/tx/tRutEXK97yiMV77qA2o44s6icesARw4baooJZkzqF1bypqAaMXTvc2Z2CtNZv8Y4qPGYvJr1scGuccAGBiaFRtz?cluster=devnet) |
| B opens 50 SOL long + 690 protection in one `place_protected` (`ProtectedOpened` IM without 359.13 vs with 341.10) | [`2HxysUjc…`](https://explorer.solana.com/tx/2HxysUjcXyEWZMC7Rnjvxy9Ju4W1XiLwXEcH5cKFrjWx9TkHcWonQmj1gJopQyHGbfK8CuVCdgpv8FEkrWgcGCkN?cluster=devnet) |
| A withdraws 624 | [`4bjmBr2i…`](https://explorer.solana.com/tx/4bjmBr2iqew6kiXBqYv5SJfgrJnWbcedZdkUXYyE8K95sgXe1waPEDjXc7tBa4EqSgYjqbraH5cJDixhBohWLYLT?cluster=devnet) |
| B withdraws 624 | [`3dLpFfT1…`](https://explorer.solana.com/tx/3dLpFfT17G67DGXQ8CyN634KpyScP1cKdohvohYSy2RuTjP46V9oJbQ4n2w1nyqDsnJN1nD6esfVpRfTjrfPi3ur?cluster=devnet) |

### Health right after the withdrawals (15:34:45Z, SOL 71.816)

| | equity (maintenance) | MM | equity / MM | liquidation price (shared model) |
|---|---|---|---|---|
| A | 364.51 | 179.54 | 2.03 | **67.92 (−5.4%)** |
| B | 347.44 | 170.47 | 2.04 | 65.09 (−9.4%) with the 61.2 leg alone |

## Finding: a far strike alone leaves a "valley"

With only the −15% strike, B's liquidation price is −9.4%, not the ~−15% the protection audit predicted for the same contracts per SOL.

- **Why:** between about −9% and −15%, the perp loss grows faster than the −15% contract gains value. B also has ~3% less effective equity than the audit case, because its entry was 0.24 above the oracle. Together these open a liquidatable pocket above the strike.
- **Fix:** add a nearer rung. 100 YES "below 64.8" (≈$3) moves B's liquidation to ≈53.4 (−25.6%) in the shared model.
- **Product consequence:** the ticket's default protection must be chosen on the user's real equity, checking the whole path to the target distance, not just one far strike. Told ab-web.

## Timeline

| time (UTC) | SOL | event |
|---|---|---|
| 15:33 | ~71.9 | A and B opened |
| 15:34 | 71.816 | both withdraw 624; health log starts |

(continues in the health log; the keeper's `liquidate` tx and B's state at that moment will be added here)
