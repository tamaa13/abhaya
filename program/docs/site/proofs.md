---
title: Proofs
group: Background
order: 2
description: "Each claim we make, next to a devnet transaction you can open or a test you can run."
code:
  - docs/PROOFS.md
  - docs/E2E-RUN-1.md
---

The full index, with every transaction, is `docs/PROOFS.md`. Devnet amounts are mock USDC.

## Product

| Claim | Proof |
|---|---|
| One signature opens a perp and its protection; $100 opened 15 SOL (10.8x, past the 10x limit) | [tx](https://explorer.solana.com/tx/2gxmyQ8AA2MW2kdJd5mpSZAf2P9GikQuiY4aDc1Bahkw2XF2SnseQ6ras7VysR1n5PA1gdzj1BvAwW3QpT36NFKZ?cluster=devnet): margin 107.87 → 68.70 |
| Protection lowers margin: exactly 10x / 20x without, up to 20x / 40x with | tests `unprotected_is_exactly_10x_sol_20x_btc`, `protection_lowers_im_but_not_below_floor` |
| Protection moves the liquidation: at $69 the protected account is safe and the same unprotected one is liquidatable | test `protection_opens_and_saves_the_position` (equity 123.41 vs 51.22; 34.46 vs 51.75) |
| Pulling bids can't liquidate a protected account | same test, with every bid pulled |
| Auto-renew within the cap, skip above it | renewed [tx](https://explorer.solana.com/tx/5UhnNoFeZzF57LyYDfHGfm8FuCANUDBTgN1B1zMg9zX9GVzXUrtVDJKuxPQ43c1gcaegnyy19VjeYdwyYtmYSWiM?cluster=devnet), skipped [tx](https://explorer.solana.com/tx/h58kG73xLQVdSGvahXtX3Vh1gz1tWRPwG4V3uUXtB1MhyrjAJTjzcfkyX8QWykWF5FPmVuzFheQX9idXfX3YUcW?cluster=devnet) |
| Outcomes settle from Pyth after expiry; nobody can enter a price | [tx](https://explorer.solana.com/tx/4zHTYLfZ1LoUi68trKtzYW4x4X8rypSnFVQXHxv1xeV1NkXMzgjVKHB8HxcHqhQ8aCc4J3z4Mcywv7hgGaixRvTf?cluster=devnet): published 2 s after expiry, 5 markets in one transaction |
| Email users never need SOL | every transaction in E2E run 1: owners held 0 SOL throughout |

## Safety

| Claim | Proof |
|---|---|
| The vault holds exactly what the program owes | `npm run verify`, any time |
| The deployed code is this source | `npm run verify`: on-chain sha256 = the build of commit `b4575d9` |
| An off-market order can't drain the vault (review 1, C1) | refused on devnet: [tx](https://explorer.solana.com/tx/5yvab56bM1RfgGqYoaiAMe1WYg6eXY2hnhVwXB6wM4saGwwGybCxgJtw7QqsqEX3gyAUvRB4yUHjXg26o9mT2stp?cluster=devnet), [tx](https://explorer.solana.com/tx/2XiKgJKfxHvxGShHHtHb4MLCmtdQvMUk8XbsZjDozVCuFCut583Q3sGZ5PPwHt6MuMkYewvjA5jzskbMAfhMydkz?cluster=devnet) |
| A resting perp order needs cash, not protection credit (review 2, R2) | refused [tx](https://explorer.solana.com/tx/5mBboqdihijXUxUcWtbDGq1ZBrhZMDs6REWn1ijH8EV81d7WAGswuxqN7E74BTqwyDMiNRUYwQVyeDpnsWzBXZFp?cluster=devnet), cash-backed accepted [tx](https://explorer.solana.com/tx/W1hgQVU6okmkZ2oCtUfssgnZWCrVCaoa7p4MFLv8x4TLRRnzjRVmXBrLsaLedgkxbU5RZrVf6PNUunqArpAComi?cluster=devnet) |
| An expired order is never filled | placed [tx](https://explorer.solana.com/tx/2tPMQx43vnRB1CZN4SD5MphT23MtteS9biFuuUT7ZYjTSnVbhXaUUMwyqfGEHuE6JZEce6Ar4aapKCraMgegf7E2?cluster=devnet), then met by a taker after expiry: 0 fills, cancelled [tx](https://explorer.solana.com/tx/4axoerERw8jg6y278KAP8KwKrWFCie3CZWxxQdAXYDpSN9HiLEqvTugpY5rYRFqf4rkUvbqkVev1XytdaN6QR2DP?cluster=devnet) |
| Guard rails hold on devnet | out-of-band price, over-withdraw and a 9th outcome position refused (`docs/E2E.md`, F10) |
| The margin engine matches an independent reference | 504 price cases within 7.4e-6 of ab-bots' TypeScript; the bound is never below a 2,001-point brute force |

## End-to-end run on devnet

`docs/E2E-RUN-1.md`:
- The whole user plan (sign-in with email, faucet, deposit, protected long and short, close, an hour-long contract bought YES and NO through settlement and claim, auto-renew, BTC) was driven through the web app. Every on-chain effect was checked.
- Every flow passed. Two web-app bugs were found, fixed and re-verified the same night; the program had none.

## Not claimed

- **A devnet liquidation:** it needs a real price move across a liquidation price, and we don't fake prices. The proof is the tests above.
- **Settlement at exactly the expiry second:** see [Settlement and the oracle](/docs/settlement).
