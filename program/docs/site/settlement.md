---
title: Settlement and the oracle
group: Concepts
order: 3
description: "Outcome contracts settle from Pyth's sponsored devnet price feed at or after expiry, permissionlessly; nobody can enter a price, and late settlement is flagged."
code:
  - program/programs/abhaya/src/instructions/outcome.rs
  - program/programs/abhaya/src/engine/oracle.rs
---

## The oracle

Abhaya reads **Pyth** price accounts that Pyth keeps updated on Solana devnet ("sponsored" feeds):

| Feed | Account | Updates about every |
|---|---|---|
| SOL/USD | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` | 32 s |
| BTC/USD | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | 65 s |

Every read checks that:
- the account is the one configured for that asset;
- it is fully verified (`Full`);
- its feed id is right;
- it is fresh enough: at most 360 s old (devnet, matched to how often Pyth's sponsored feeds update there);
- its confidence interval is at most 2% of the price.

**There is no instruction that lets anyone enter a price**, the team included.

## Settling an outcome

After expiry T, anyone may call `settle_outcome`. The program:

1. requires the asset's **configured** sponsored price account (no other Pyth account is accepted);
2. requires its `publish_time` to be **at or after T**;
3. compares the price with the strike at full Pyth precision:
   - "above K": YES wins if the price is **above** K;
   - "below K": YES wins if the price is **below** K;
   - **exactly at K, NO wins on both sides**;
4. flags the settlement **late** if the price was published more than **120 s after T**.

The keeper settles every expired market within seconds. On devnet, the latest settlements were published 2 s and 24 s after expiry ([tx](https://explorer.solana.com/tx/4zHTYLfZ1LoUi68trKtzYW4x4X8rypSnFVQXHxv1xeV1NkXMzgjVKHB8HxcHqhQ8aCc4J3z4Mcywv7hgGaixRvTf?cluster=devnet), [tx](https://explorer.solana.com/tx/5PCWVXSVjeVZkbFacYPeEKX57AZfFnPet92uFgUNST7qCLVJy7zUGFss9eyswm41kACT96L3u1hLaEXEVB274Apn?cluster=devnet)). The `Settled` event records the price, its publish time, the expiry and the late flag, so anyone can audit the lag. `npm run verify` prints it.

## Claiming

`claim` is permissionless; the keeper claims for everyone after settlement.
- Each winning contract pays **$1** into the holder's margin account. A losing one pays nothing.
- The position's slot is freed either way.
- If the account owes debt from an earlier bankruptcy, the payout repays that first ([Bad debt and insurance](/docs/bad-debt-and-insurance)).

Every contract is fully backed: when a YES and a NO meet, the two sides pay exactly $1 into the market's escrow. Escrow always equals open pairs × $1 before settlement, and unclaimed winners × $1 after.

> **Note.** Settlement uses the sponsored price **when it is called**. That account holds only the latest update, so a settlement made late uses the price at the time of the call, not the price at T. Redundant settlers (the keeper, a standby keeper and the web app) keep that window to seconds. The exact-T fix needs a Pyth API key. See [Limits, stated](/docs/limits).
