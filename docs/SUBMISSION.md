# Abhaya: hackathon submission

> Draft by ab-program; figures frozen by the PM on Fri 4 Dec. Every number below comes from `docs/PROOFS.md`, from the program's tests and devnet transactions, from the shared engine (`@abhaya/shared`, via the web app's 10 Oct evidence), or from a linked source. The figures that could still move were read again at the freeze; the list, with where to read each one again, is at the end.

## One-liner

Perpetual futures on Solana where the protection you buy sits in the same margin account as the position, so it lowers the margin and moves the liquidation price away, opened in one signature.

## The problem

On **10–11 October 2025**, **$19.13 billion** of leveraged crypto positions were force-closed in 24 hours, across **1,618,240 traders**. CoinGlass called it "the largest liquidation event in crypto history" ([Decrypt, 11 Oct 2025](https://decrypt.co/343941/bitcoin-ethereum-dogecoin-down-record-19-billion-crypto-liquidations)).

The worst of it took minutes. From 20:50 UTC on 10 October, **$6.93 billion** was liquidated in 40 minutes, **$3.21 billion** of it in the 60 seconds after 21:15 UTC ([CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained), citing Amberdata). Prices also split between venues: USDe traded at $0.65 on Binance only, because that venue priced it from its own order book ([CoinGecko](https://www.coingecko.com/learn/october-10-crypto-crash-explained); [Galaxy Research](https://www.galaxy.com/insights/research/cryptos-flash-crash-liquidation-binance-adl-auto-deleveraging)).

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

On the October night, the app's own ticket asked at 20:00 UTC and the shared engine run over that night's real Coinbase candles (a preview, not on-chain), as the docs page [10 October 2025, priced](https://abhayafi.vercel.app/docs/10-october-2025) shows it:
- A 10x long of **2.433 SOL**, bought at an average of **$205.54** (SOL was $205.44 at 20:00 UTC), is liquidated at **$193.54** without protection: at 20:59 UTC a wick dips to $193.06. SOL closed back above $193.54 at 21:30, 31 minutes later.
- With **80 contracts of "SOL below $195.00 at 08:00 UTC"** for **$1.60** in all (0.32% of the $500 position), its liquidation price is **$162.39**.
- The low was **$176.85** at 21:25 UTC, **$14.46** above it: the protected long stays open through the night, $33.41 over its maintenance margin at that minute's low.
- **Against a stop-loss** ([docs](https://abhayafi.vercel.app/docs/10-october-2025#why-not-a-stop-loss-or-more-margin)): a stop at $195.00 sells at 20:59 UTC for a loss of **$25.65**, locked in. At 23:40 UTC, where the record ends, the protected long is still open and **$10.95** up (the perp $27.77 down, its contracts counted at $40.32, less their $1.60 cost).
- **Against more margin:** without protection, the same $162.39 liquidation price takes **$121.99** of margin, 2.4 times the $49.98 of margin and $1.60 of protection the protected order takes.

## How it works

- **One margin account per wallet:** cash, a SOL and a BTC perp, up to 8 protection positions.
- **On-chain order books** for every market. The team's market maker quotes them around the model value and never through it: its bids sit strictly below fair value and its asks strictly above (bots `a708ebc`).
- **Pyth price feeds** (Pyth's sponsored price-feed accounts on Solana), checked inside every instruction: the feed, full verification, the age and the confidence. The age bound is six minutes on devnet, matched to Pyth's sponsored devnet feeds, which since 5 Dec update SOL only every few minutes; on mainnet each transaction would post a fresh Pyth update and the bound would be 30–60 s. Protection settles from the first Pyth price published at or after T, and anyone can settle it.
- **Auto-renew:** protection rolls into the next expiry before it lapses, only within a window and only up to a cost the user sets.
- **Sign-in with Google or an email code** (an embedded wallet is made for you), **or with your own Solana wallet** through Privy (tested end to end with Phantom; Phantom needs its Testnet Mode on, set to Solana Devnet, or it flags the app's devnet transactions as unsafe). A relay pays fees and rent, so users never hold SOL.
- **Two ways to trade, one signature each:**
  - **Simple:** size, leverage and a Protect switch; the ticket picks the protection and shows both liquidation prices.
  - **Pro:** the order book with depth and running totals (a click on a level prices the order), recent trades read from the program's own fill events, market and limit orders sized in the asset or in USDC, reduce-only, post-only, an order expiry, the protection's strike and expiry with its auto-renew cap, and tables for positions (liquidation with and without protection), open orders, history and funding.
  - The app follows the site's light or dark theme; colour only ever says direction or profit and loss.
- **Markets:** every protection contract is listed with its own order book and can be bought on its own: the daily and weekly ladders the ticket picks from, and hourly contracts around the price.
- **The keeper:** settles every market from Pyth at expiry, charges funding hourly, renews protection for users who opted in, and runs a liquidation watcher every 15 seconds, separate from its main loop, that sends with priority (bots `e932d6d`).

## Safeguards

- **Three independent AI review passes**, each by a fresh reviewer with its own proof-of-concept tests (`program/SECURITY.md` §8, §8b, §8c).
  - 1 critical, 3 high, 8 medium and 4 low findings, all fixed with regression tests except one documented medium.
  - The critical one (an off-market order that could drain the vault) is refused on devnet.
  - Not a professional audit; we say so.
- **Price band:** perp orders within ±5% (SOL) / ±2.5% (BTC) of the oracle.
- **Cash-backed resting orders.**
- **Order expiry:** the market maker's quotes stop filling by themselves if it goes down.
- **Liquidation values protection by model only,** so pulling bids can't trigger it.
- **Bad-debt waterfall:** the account's cash → the insurance fund (50,000 mock USDC on devnet, team-funded) → a loss socialized to the opposite side of the asset that lost → recorded bad debt; later payouts repay it.
- **Verify, not trust:** `npm run verify` checks, with no keys, that the deployed code is this source and that the vault holds at least everything owed (run at 12:27 UTC on 4 Dec: 876,272.646453 USDC held against 876,223.609154 owed; the insurance fund has paid out 88.79 USDC, with nothing socialized and no bad debt).
- **Tests:** 76 program tests on the deployed code, including two fuzzers that check solvency after every random step; 234 web tests, the Pro ticket's order math among them; 138 bot tests.

## Why Solana

- **One instruction can touch both books and run one margin check.** `place_protected` uses about 31,000 compute units, so a hedged position is atomic and cheap.
- **The margin engine runs on-chain in integer math:**
  - a full scenario check with 8 protection positions on the deployed 13-point grid costs about 40,000 compute units;
  - the same check in floating point does not fit in Solana's 1.4 million limit;
  - the heaviest instruction uses about 120,000.
- **Pyth's pull-oracle accounts** let the program check the price it uses (feed, verification level, age, confidence) inside the same instruction.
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
| Auto-renew by the keeper on its own, 4 h 07 m before expiry (the v0.5 window): 20 contracts closed and 20 reopened at the next expiry for 1.60 USDC, under the user's 8 USDC cap | [4d3qSbeB…](https://explorer.solana.com/tx/4d3qSbeBSwHsymsBdGZvaWbqfeMMaC4w8Sit4sU87sKZc19jdqmHE53MxY3mqLVZiqafCyXDUTqXqWcRAVZ8BxDL?cluster=devnet) |
| An expired order is never filled | [4axoerER…](https://explorer.solana.com/tx/4axoerERw8jg6y278KAP8KwKrWFCie3CZWxxQdAXYDpSN9HiLEqvTugpY5rYRFqf4rkUvbqkVev1XytdaN6QR2DP?cluster=devnet) |

The whole user flow has been run end to end through the web app, every on-chain effect checked by decoding the transactions:
- **Run 1** (development build): sign-in by email, faucet, protected long and short, close, auto-renew, BTC. All passed; two web bugs were found, then fixed and re-verified the same night (`docs/E2E-RUN-1.md`).
- **Run 2** (production, https://abhayafi.vercel.app): every flow passed on-chain. Of its three findings, R2-1 and R2-2 were fixed and re-verified on production; R2-3 (a settlement missing from History when the browser was closed during it) is fixed on production (web `33d9c9e`) and is re-checked in run 3 (`docs/E2E-RUN-2.md`).
- **Run 3** (production, 3 Dec): every step passed against the chain, including a 10-minute contract settled and claimed and an hourly No paying $20 into History. It made eight findings, F1–F8, mostly in the web app: a deposit 1¢ off "You pay now", a close that also withdrew without asking, gaps in History (`docs/E2E-RUN-3.md`).
- **Run 4** (production, 3 Dec, the fixes for run 3): F1–F7 and F9 passed; F8 passed on daily and weekly closes but not on a 10-minute contract sold in a falling market. It found two bot issues, fixed after the run: quotes on near-expiry books trailing a fast market (F10, reduced rather than removed) and a roll that bought the new leg without selling the old (F11) (`docs/E2E-RUN-4.md`).
- **By hand, with Phantom** (production, 4 Dec, Phantom in Testnet Mode): a protected long opened and closed, a withdrawal, a Pro limit order placed and cancelled, and an hourly contract bought. All passed.
- **Pro view on devnet,** with the email test account and a test wallet: a limit order that rests and is cancelled ([2Fdt7USm…](https://explorer.solana.com/tx/2Fdt7USm8ueToRo3rFVdL44fBjPJbDbLsHfnHNmjtAtU78aDVLKfoFsMMR7czsg9AjsNfMhA2SERAvdx7u8rsNHw?cluster=devnet), [32e6soVg…](https://explorer.solana.com/tx/32e6soVgBbqjsWqaYHcnxC1zz9WqSfxkuSH4AejFgJPPmzxVvvCkid2QcFtcjKZFN36CFneZ5FL2AHdbDY5NpTVa?cluster=devnet)), a limit order with an expiry ([i45bPucY…](https://explorer.solana.com/tx/i45bPucYzwgt1Y3d1oT578gnU5NRoRZWu8t1jD7td3hqPeyhGXX89YtmDQHSTPACqhqF9r4UrbaqRHQoZo3RMGu?cluster=devnet)), a protected order with an expiry and auto-renew ([3RYtZJv7…](https://explorer.solana.com/tx/3RYtZJv7k9UauUkwrJNaaCPrGiheSydnQBaNZ334ENysT4hcYZLcz2Bd68F2scz52MWpfE5kEaH1VaDdApY8CobS?cluster=devnet)), and a reduce-only close that also switches auto-renew off ([8GyHCvq6…](https://explorer.solana.com/tx/8GyHCvq65JwVZVaqLamZt2P52RbNs79zEetXjykHa8EpgZNTQpShDrDiY8uQG2HHuZh4vjM7DjM9Q16MFLJrqAe?cluster=devnet)).

## What's next

- **A professional audit** before any mainnet launch. Three independent reviews found and fixed real bugs, but they are not an audit.
- **A second oracle as a sanity check** (for example Chainlink next to Pyth): refuse a liquidation while the two disagree by more than a band, so one bad print can't close positions.
- **Before mainnet:**
  - a real insurance fund;
  - multisig and timelock control of upgrades, admin and keeper;
  - outside market makers.
- **Fresh prices in every transaction:** post a Pyth pull update inside each trade, liquidation and settlement, and tighten the age bound to 30–60 s. This needs a Pyth API key, which Hermes requires since August 2026.
- **Settlement at exactly T:** settle from a Pyth update published within 2 s of expiry. This needs a Pyth API key; today a late settlement uses a later price (flagged on-chain after 120 s).
- **The engine:**
  - a size-weighted book cap on initial protection credit (the one documented review finding);
  - liquidation sized to restore health rather than chosen by the liquidator.
- **Stop-loss and take-profit orders** on the mark price, reduce-only. Protection keeps a position open through a wick; a stop closes it during one. Traders should be able to hold both.
- **More assets,** using the same engine.

## Links

- **App (devnet):** https://abhayafi.vercel.app
- **Video (pitch, 1:56):** https://youtu.be/QnAtUdYo-2A
- **Repository:** https://github.com/tamaa13/abhaya
- **Docs:** https://abhayafi.vercel.app/docs
- **Proofs:** `docs/PROOFS.md`
- **Security:** `program/SECURITY.md`
- **Built with:** Anchor (the program), Pyth (prices), Helius (RPC for sends and critical reads), Privy (sign-in and embedded wallets), Next.js on Vercel (the app).
- **End-to-end runs:** `docs/E2E-RUN-1.md` to `docs/E2E-RUN-4.md`

## Figures frozen on Fri 4 Dec

Read again at the freeze, on main `b320f51`.

| What | Value at the freeze | Where to read it again |
|---|---|---|
| The October-night figures | 2.433 SOL at an average of $205.54 (SOL $205.44 at 20:00 UTC); $193.54 without protection; 80 × "SOL below $195.00" for $1.60; $162.39 with; low $176.85, $14.46 clear; stop at $195.00 −$25.65 vs protected +$10.95 at 23:40; $121.99 margin for the same liquidation price | The docs page `/docs/10-october-2025`, computed by `night("SOL")` in `web/src/lib/evidence/oct10.ts`; its page test fails if the page and the code disagree. They move when the market maker's quote constants or the keeper's listing rules change. |
| Vault and owed | 876,272.646453 held, 876,223.609154 owed; insurance paid out 88.79, no bad debt (12:27 UTC, 4 Dec) | `cd program && npm run verify` (public devnet RPC, no keys) |
| Program tests and deployed commit | 76 tests, all passing; code sha256 matches the recorded build of `b4575d9` | `cargo test` in `program/`; the build check in `npm run verify` |
| Web and bot tests | 234 web, 138 bots | `pnpm test` in `web/` and in `bots/` |
| End-to-end runs | runs 1–4 complete; a run by hand with Phantom on 4 Dec | `docs/E2E-RUN-1.md` to `docs/E2E-RUN-4.md` |

Fixed, not to refresh: the **$19.13B** figure is CoinGlass's 24-hour count as quoted by Decrypt; other outlets report $19.15–19.5B depending on the cutoff, so keep the one source we link.
