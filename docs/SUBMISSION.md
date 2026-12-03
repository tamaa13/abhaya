# Abhaya: hackathon submission (draft for the PM and Tama to edit)

> Draft by ab-program. Every number below comes from `docs/PROOFS.md`, from the program's tests and devnet transactions, from the shared engine (`@abhaya/shared`, via the web app's 10 Oct evidence), or from a linked source. Items to confirm before submitting are listed at the end.

## One-liner

Perpetual futures on Solana where the protection you buy sits in the same margin account as the position, so it lowers the margin and moves the liquidation price away, opened in one signature.

## The problem

On **10–11 October 2025**, **$19.13 billion** of leveraged crypto positions were force-closed in 24 hours, across **1,618,240 traders**. CoinGlass called it "the largest liquidation event in crypto history" ([Decrypt, 11 Oct 2025](https://decrypt.co/343941/bitcoin-ethereum-dogecoin-down-record-19-billion-crypto-liquidations)).

Most of it happened in minutes. From 20:50 UTC on 10 October, **$6.93 billion** was liquidated in 40 minutes, **$3.21 billion** of it in the 60 seconds after 21:15 UTC ([CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained), citing Amberdata). Prices also split between venues: USDe traded at $0.65 on Binance only, because that venue priced it from its own order book (same source).

On SOL, one-minute candles show the shape of it. Coinbase fell from 205.87 at 20:50 UTC to a low of **176.85** at 21:25; Binance touched **168.79** at 21:28. The two venues were up to about 10% apart during the cascade (`bots/fixtures/replay-2025-10-10.diff.md`).

**The mechanics that turn a wick into a loss:**
- A perp is liquidated the moment its equity touches maintenance, at whatever the price is in that minute.
- A trader who bought a put elsewhere to cover the position gets no credit for it: that venue doesn't see it, so the hedge doesn't lower the margin or move the liquidation price.
- The position is closed at the bottom of the wick, and the hedge pays out later, separately.

## What Abhaya is

A Solana program with two things in one margin account:

1. **Perps**: SOL-PERP and BTC-PERP against the Pyth price.
2. **Protection**: a contract that pays $1 at time T if the price is below K (for a long) or above K (for a short).

## The key mechanism

The margin engine prices the perp and its protection **in the same scenarios**. So:
- **The margin falls.** Unprotected, SOL needs 10% (10x) and BTC 5% (20x). With protection, as low as 5% (20x) and 2.5% (40x).
- **The liquidation price moves away.** As the price falls, the protection's value counts toward equity, at its model value: no book, no wick.
- **One signature.** `place_protected` buys the protection and opens the perp in one instruction, with one margin check.

Worked example (test `protection_opens_and_saves_the_position`, against the real program binary):
- $100 cannot open a 15 SOL long at $72 alone: margin **$108**.
- With 100 contracts of "SOL below $70" it opens: margin **$54**.
- At $69 the protected account is safe (equity **$123.41** vs maintenance **$51.22**). The same position without protection would be liquidated (**$34.46** vs **$51.75**).

On the October night, the shared engine run over the real Coinbase candles (a preview, not on-chain):
- A 10x long of 2.433 SOL at 205.44 is liquidated at 20:59 UTC at **194.63** without protection.
- With 80 contracts of "SOL below 190" costing **$3.00** (0.60% of the position), its liquidation price is **163.48**. It stays open through the 176.85 low.

## How it works

- **One margin account per wallet:** cash, a SOL and a BTC perp, up to 8 protection positions.
- **On-chain order books** for every market; the team's market maker quotes them.
- **Pyth pull oracle,** read and verified inside every instruction. Protection settles from Pyth at T, and anyone can settle it.
- **Auto-renew:** protection rolls into the next expiry before it lapses, only within a window and only up to a cost the user sets.
- **Email sign-in:** an embedded wallet, plus a relay that pays fees and rent, so users never hold SOL.

## Safeguards

- **Three independent reviews**, each by a fresh reviewer with its own proof-of-concept tests.
  - 1 critical, 3 high, 8 medium and 4 low findings, all fixed with regression tests except one documented medium.
  - The critical one (an off-market order that could drain the vault) is refused on devnet.
  - Not a professional audit; we say so.
- **Price band:** perp orders within ±5% (SOL) / ±2.5% (BTC) of the oracle.
- **Cash-backed resting orders.**
- **Order expiry:** the market maker's quotes stop filling by themselves if it goes down.
- **Liquidation values protection by model only,** so pulling bids can't trigger it.
- **Bad-debt waterfall:** the account's cash → the insurance fund (50,000 mock USDC on devnet, team-funded) → a loss socialized to the opposite side of the asset that lost → recorded bad debt; later payouts repay it.
- **Verify, not trust:** `npm run verify` checks, with no keys, that the deployed code is this source and that the vault holds at least everything owed (last run: 408,938 USDC held against 408,937.999998 owed).
- **Tests:** 76 program tests, including two fuzzers that check solvency after every random step.

## Why Solana

- **One instruction can touch both books and run one margin check.** `place_protected` uses about 31,000 compute units, so a hedged position is atomic and cheap.
- **The margin engine runs on-chain in integer math:**
  - a full scenario check with 8 protection positions on the deployed 13-point grid costs about 40,000 compute units;
  - the same check in floating point does not fit in Solana's 1.4 million limit;
  - the heaviest instruction uses about 120,000.
- **Pyth's pull oracle** lets the program verify the price it uses inside the same transaction.
- **Fee payers** let an email user trade without ever holding SOL.
- **Low fees and fast blocks** make a full on-chain order book and hourly funding practical.

## What's live on devnet

Program `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`, built from commit `b4575d9`.

| What | Transaction |
|---|---|
| $100 opens a 15 SOL long (10.8x) plus protection in one signature; margin 107.87 → 68.70 | [2gxmyQ8A…](https://explorer.solana.com/tx/2gxmyQ8AA2MW2kdJd5mpSZAf2P9GikQuiY4aDc1Bahkw2XF2SnseQ6ras7VysR1n5PA1gdzj1BvAwW3QpT36NFKZ?cluster=devnet) |
| Same flow from the web app with an email account (1,000 USDC at 15x): margin $100.00 → $63.73 on the ticket and on-chain | [2eF5EXC8…](https://explorer.solana.com/tx/2eF5EXC8kyTni2rwLGNKCHSCJUDMHigM1ByYtVe26SdxCoG4Vzy58nFgcARwwf4D1Zsorz7eLMj6eyeKSJhNJPn6?cluster=devnet) |
| Protection auto-renewed within the user's cap (3.2 of 5 USDC); skipped above it | [5UhnNoFe…](https://explorer.solana.com/tx/5UhnNoFeZzF57LyYDfHGfm8FuCANUDBTgN1B1zMg9zX9GVzXUrtVDJKuxPQ43c1gcaegnyy19VjeYdwyYtmYSWiM?cluster=devnet), [h58kG73x…](https://explorer.solana.com/tx/h58kG73xLQVdSGvahXtX3Vh1gz1tWRPwG4V3uUXtB1MhyrjAJTjzcfkyX8QWykWF5FPmVuzFheQX9idXfX3YUcW?cluster=devnet) |
| Settlement from Pyth, 2 s after expiry, 5 markets in one transaction | [4zHTYLfZ…](https://explorer.solana.com/tx/4zHTYLfZ1LoUi68trKtzYW4x4X8rypSnFVQXHxv1xeV1NkXMzgjVKHB8HxcHqhQ8aCc4J3z4Mcywv7hgGaixRvTf?cluster=devnet) |
| Hourly funding against the Pyth index | [3yQxSNX9…](https://explorer.solana.com/tx/3yQxSNX94FSfcbzsPaeAqBAWmMUq1LNThFeamB3fsSLKetUCmrcX3eSbeef8HfsuJm51UsuVwdtTGa9vhVmSAcMX?cluster=devnet) |
| The review's critical path refused | [5yvab56b…](https://explorer.solana.com/tx/5yvab56bM1RfgGqYoaiAMe1WYg6eXY2hnhVwXB6wM4saGwwGybCxgJtw7QqsqEX3gyAUvRB4yUHjXg26o9mT2stp?cluster=devnet) |
| An expired order is never filled | [4axoerER…](https://explorer.solana.com/tx/4axoerERw8jg6y278KAP8KwKrWFCie3CZWxxQdAXYDpSN9HiLEqvTugpY5rYRFqf4rkUvbqkVev1XytdaN6QR2DP?cluster=devnet) |

The whole user flow was run through the web app on devnet, and every on-chain effect checked: sign-in by email, faucet, protected long and short, close, auto-renew, BTC. All passed. Two web bugs were found, then fixed and re-verified the same night (`docs/E2E-RUN-1.md`).

## What's next

- **Before mainnet:**
  - a professional audit;
  - a real insurance fund;
  - multisig and timelock control of upgrades, admin and keeper;
  - outside market makers.
- **Settlement at exactly T:** settle from a Pyth update published within 2 s of expiry. This needs a Pyth API key; today a late settlement uses a later price (flagged on-chain after 120 s).
- **The engine:**
  - a size-weighted book cap on initial protection credit (the one documented review finding);
  - liquidation sized to restore health rather than chosen by the liquidator.
- **More assets,** using the same engine.

## Links

- **Demo:** _(placeholder)_
- **Video:** _(placeholder)_
- **Repository:** _(placeholder)_
- **Docs:** `/docs` in the app (source `program/docs/site/`)
- **Proofs:** `docs/PROOFS.md`
- **Security:** `program/SECURITY.md`
- **End-to-end run:** `docs/E2E-RUN-1.md`

## To confirm before submitting

1. **The October-night figures** (2.433 SOL, 194.63, 80 contracts, $3.00, 163.48) come from the web app's engine preview (`web/src/lib/evidence/oct10.ts`) as of web `3c11a6d`. They move when the keeper's listing or the market maker's quote constants change. Ask ab-web for the current output.
2. **The $19.13B figure** is CoinGlass's 24-hour count as quoted by Decrypt. Other outlets report $19.15–19.5B depending on the cutoff. Keep the one source we link.
3. **The verify numbers** (vault, owed) change with every deposit: re-run `npm run verify` the day of submission.
4. **The 76 tests and `b4575d9`**: re-check if the program changes again.
