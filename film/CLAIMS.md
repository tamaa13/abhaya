# Claims: every line the film shows, and where it comes from

Numbers are the engine's own (the 10 October page is generated from `web/src/lib/evidence/oct10.ts`, and
`web/src/lib/evidence/oct10Page.test.ts` fails if the page and the engine disagree). Page lines refer to
`web/content/docs/10-october-2025.md` at the commit this table was written with. Transactions are on Solana devnet.

## v4.1 (1:56): the zooms on the story points, every frame native (Tama, 4 Dec)

The product is one session on one new devnet account (test wallet 83pS…e16n), recorded 4 Dec 2026;
the order is vqF8FonSYqq9hGL3HoZxKUW8C4F2q8uFWxpECgMu6PP6vU9bP7y1jaTK8TG9HkkEfX6amJfFmNCVzTQCkXMWriJ. Every figure on screen was checked by `film/tools/verify5.ts`
(42 checks, 42 passed) against the transaction, the accounts read
back from public devnet, the margin engine run on them (at the oracle price and protection books snapshotted at that
moment), and the screen's own sums; the order panel was read every 100 ms from 10x to the press. Results: the take's
`verify5.json` (film/clips, not in git).

| Time | On screen | Verified against | Status |
|---|---|---|---|
| 0:00 | "Right trade." | The hook (Tama). | Hook |
| 0:02 | "Wrong wick." | 10 Oct 2025, 20:59 UTC: SOL's minute opened at $199.34 and fell to $193.06, under the 10x long's $193.54 liquidation price (docs page "10 October 2025, priced", line 134; web/src/lib/evidence/oct10.ts). | Verified |
| 0:05 | The five voices' phrases | Their own words, exact (whisper word timings); sources and seconds in film/CREDITS.md. | Exact words |
| 0:23 | "And $19 billion was liquidated." | Said in the first voice: Laura Shin, Unchained, 12 Oct 2025, "…$19 billion in liquidation…" (CREDITS #1); Forbes's and Decrypt's headlines on the wall. | Verified |
| 0:33 | "LIQ. 10X LONG 193.54" · "LIQUIDATED · $193.54 · 20:59 UTC" · "BACK ABOVE BY 21:30" | The evidence (oct10.ts on ab-bots' Coinbase one-minute candles): $500 at 10x, 2.433 SOL at an average of $205.543 at 20:00 UTC; liquidated at 20:59; back above $193.54 at 21:30 (page lines 33-44). | Verified |
| 0:41 | "The price came back." / "The position didn't." | Page line 44. | Verified |
| 0:47 | "So we put protection" / "in the same margin account." | The order below: its ProtectedOpened event puts the SOL perp and the protection in one margin account, 6JyE…, in the one instruction place_protected; the account read back holds both. | Verified |
| 0:59 | "Nothing to install: we set up a Solana wallet for you and pay the network fees." | fee payer BY9K…, not the user's wallet 83pS… | Verified |
| 1:03 | "$1,000.00 in wallet" (header) → later "$937.34 in wallet" | faucet $1,000 − deposit $62.66 = $937.34; chain balance now $937.34 | Verified |
| 1:05 | "a position of 7.374 SOL (about $500)" | Fill 7374 lots = 7.374 SOL | Verified |
| 1:05 | About $500: 500 | $50 at 10x | Verified |
| 1:10 | Protect off: "Liquidation price 63.88" (a marker under it), then the switch | engine, the same account without its legs: 63.88 | Verified |
| 1:10 | Protect on: "Liquidation price 53.56" (a marker under it), "63.88 without protection" | engine on the account read back from chain: 53.56 | Verified |
| 1:10 | "Pays out if SOL is below 57.40 on … Costs $8.73." | outcome market 3VjA…: below 57.4 | Verified |
| 1:10 | Expiry (WIB): 11 Dec 15:00 | market expiry 2026-12-11T08:00:00.000Z = 11 Dec 15:00 WIB | Verified |
| 1:10 | Protection cost: 8.73 | Fill: 97 contracts × $0.09 = $8.73 | Verified |
| 1:10 | You pay now: 62.66 | Deposited $62.66 | Verified |
| 1:10 | Its parts add up: 50.00 + 8.73 + 3.93 | screen arithmetic | Verified |
| 1:14 | "Your liquidation price moves away." | The ticket: 63.88 without protection → 53.56 with it (engine on the account read back: 53.56 · 63.88). | Verified |
| 1:16 | Cost a day: 1.24 | $8.73 / 7.019 days to expiry = $1.244 | Verified |
| 1:16 | Share of the position a day: 0.25 | 1.244 / $501.15 = 0.248% | Verified |
| 1:16 | Time to expiry: 7d 0h | 1796976000 − screen time = 7d 0h | Verified |
| 1:19 | "For $1.24 a day." | $8.73 / 7.019 days to expiry = $1.244 (the figure on screen at the press: unchanged from the switch on, see below). | Verified |
| 1:21 | Order panel, read every 100 ms from 10x to the press: 66 reads, 0 changes besides Protect's own | the panel's text from 84.83 s to 91.79 s of the recording; the switch at 89.02 s (its own change allowed for 0.6 s); 1 earlier pass(es) re-quoted and were not used | Verified |
| 1:21 | Ticket rows from Protect on to the press: unchanged: 20 of 20 the same | each row at protect, figures and button landings = the row at the press | Verified |
| 1:21 | At the press: you pay now: 62.66 | Deposited $62.66 | Verified |
| 1:21 | At the press: protection cost: 8.73 | Fill $8.73 | Verified |
| 1:21 | At the press: position size: 7.374 | Fill 7.374 SOL | Verified |
| 1:21 | At the press: liquidation: 53.56 · 63.88 | engine on the account after: 53.56 · 63.88 | Verified |
| 1:24 | "DONE · Position and protection opened." | tx vqF8FonS…: no error; deposit, place_protected, set_auto_roll; events Deposited, Fill ×2, ProtectedOpened | Verified |
| 1:26 | "One signature." / "Perp and protection, one margin account." | One transaction, vqF8FonSYqq9hGL3HoZxKUW8C4F2q8uFWxpECgMu6PP6vU9bP7y1jaTK8TG9HkkEfX6amJfFmNCVzTQCkXMWriJ: deposit, place_protected, set_auto_roll; events Deposited, Fill (perp), Fill (protection), ProtectedOpened; fee payer the relay; the account read back holds the perp and the 97 contracts. | Verified |
| 1:30 | Portfolio, zoomed: "LIQUIDATION 53.56 · 63.88 without protection" | engine: 53.56 · 63.88 | Verified |
| 1:34 | Portfolio, zoomed: "ACTIVE · … left · Renews by itself, up to $26.19 a renewal" | leg 97 contracts, below 57.4, 11 Dec 15:00 WIB, cost $8.73, market active, 7d 0h left, roll ceiling $26.19 (account: 26.19) | Verified |
| 1:37 | Portfolio unchanged through its piece: the same text at the read, at the position's shot and at the end | the page's text at pf:full = at the end of the piece; the positions row before and after its shot and at the end | Verified |
| 1:37 | Equity (Portfolio): $58.70 | engine on the account at the Portfolio's oracle price 67.8199: 58.70 | Verified |
| 1:37 | Margin used (Portfolio): 39.68 | engine: 39.68 | Verified |
| 1:37 | Free (Portfolio): 19.02 | engine: equity − margin used = 19.02 | Verified |
| 1:37 | Nearest liquidation (Portfolio): 21.0% | (67.82 − 53.56) / 67.82 = 21.03% | Verified |
| 1:37 | Portfolio's own sum: margin used + free = equity: 39.68 + 19.02 = $58.70 | the three are rounded separately: within a cent | Verified |
| 1:37 | Positions row: size, entry: 7.374 SOL, 67.96 | Fill 7.374 SOL at 67.9620 | Verified |
| 1:37 | Positions row: price: 67.82 | oracle at the Portfolio: 67.8199 | Verified |
| 1:37 | Positions row: result: −$1.05 | engine: -1.0482 | Verified |
| 1:37 | History: size: 7.374 | Fill 7.374 SOL | Verified |
| 1:37 | History: price: 67.96 | Fill 67962 ticks × 0.001 = 67.9620 | Verified |
| 1:37 | History: fee: 0.25 | Fill taker fee $0.250576 | Verified |
| 1:37 | History: contracts and payout: 97 / $97 | 97 contracts × $1 | Verified |
| 1:37 | History: strike and expiry: 57.40, 11 Dec 15:00 | below 57.4, 11 Dec 15:00 WIB (market expiry 2026-12-11T08:00:00.000Z) | Verified |
| 1:37 | History: protection cost: 8.73 | $8.73 | Verified |
| 1:37 | History and renew row: renewal ceiling: 26.19 | set_auto_roll max_premium on chain $26.19 (3 × $8.73 = 26.19, rounded up by the app: 26.19) | Verified |
| 1:37 | History: paid in: 62.66 | Deposited $62.66 | Verified |
| 1:38 | "Same night. Same long. With protection." | The evidence (oct10.ts): the same 10x long at 20:00 UTC, with the 12-hour protection the ticket picked that evening. | Verified |
| 1:40 | "LIQ. WITH 12-HOUR PROTECTION 162.39" · "12-HOUR PROTECTION · $1.60" · "Still open at 23:40" · "+$10.95" | Page lines 39, 41, 42, 134 (at 23:40 SOL $194.13: perp $27.77 down, contracts $40.32, less $1.60); the nearest expiry that evening, 12 hours (PM, 4 Dec). | Verified |
| 1:47 | "Built on Solana." · "Order books on-chain · Pyth prices · one transaction" | The program on devnet: the order filled against the books kept in its market accounts (the transaction's Fill events, decoded by verify5); it reads Pyth price accounts (web/src/lib/server/oracle.ts); one transaction: vqF8FonS…. | Verified |
| 1:50 | "Perps that don't get liquidated by a sudden wick." · abhayafi.vercel.app | The site's title (web/src/lib/siteMeta.ts); on the evidence, the protected long was never liquidated that night. | Tagline |

## v4 (1:59): every figure verified (Tama, 4 Dec: "pastiin datanya bener")

The product is one session on one new devnet account (test wallet 6QF9…8bHC), recorded 4 Dec 2026;
the order is 3mc7DYXrzSChRSbFCDrQki6gSGEBswzKmfEzFqZLb2auchT2cV6M4FKKLNbCVZtgKsUhvVXDXHZMBsrPre7UHX1R. Every figure on screen was checked by `film/tools/verify4.ts`
(44 checks, 44 passed) against the transaction, the accounts read
back from public devnet, the margin engine run on them (at the oracle price and protection books snapshotted at that
moment), and the screen's own sums. Results: `film/clips/captures-v4/verify4.json`.

| Time | On screen | Verified against | Status |
|---|---|---|---|
| 0:00 | "Right trade." | The hook (Tama). | Hook |
| 0:02 | "Wrong wick." | 10 Oct 2025, 20:59 UTC: SOL's minute opened at $199.34 and fell to $193.06, under the 10x long's $193.54 liquidation price (docs page "10 October 2025, priced", line 134; web/src/lib/evidence/oct10.ts). | Verified |
| 0:05 | The five voices' phrases | Their own words, exact (whisper word timings); sources and seconds in film/CREDITS.md. | Exact words |
| 0:23 | "And $19 billion was liquidated." | Said in the first voice: Laura Shin, Unchained, 12 Oct 2025, "…$19 billion in liquidation…" (CREDITS #1); Forbes's and Decrypt's headlines on the wall. | Verified |
| 0:34 | "LIQ. 10X LONG 193.54" · "LIQUIDATED · $193.54 · 20:59 UTC" · "BACK ABOVE BY 21:30" | The evidence (oct10.ts on ab-bots' Coinbase one-minute candles): $500 at 10x, 2.433 SOL at an average of $205.543 at 20:00 UTC; liquidated at 20:59; back above $193.54 at 21:30 (page lines 33-44). | Verified |
| 0:42 | "The price came back." / "The position didn't." | Page line 44. | Verified |
| 0:48 | "So we put protection" / "in the same margin account." | The order below: its ProtectedOpened event puts the SOL perp and the protection in one margin account, E4AW…, in the one instruction place_protected; the account read back holds both. | Verified |
| 1:00 | "Nothing to install: we set up a Solana wallet for you and pay the network fees." | fee payer BY9K…, not the user's wallet 6QF9… | Verified |
| 1:05 | "$1,000.00 in wallet" (header) → later "$937.27 in wallet" | faucet $1,000 − deposit $62.73 = $937.27; chain balance now $937.27 | Verified |
| 1:09 | "a position of 7.444 SOL (about $500)" | Fill 7444 lots = 7.444 SOL | Verified |
| 1:13 | "Pays out if SOL is below 57.40 on … Costs $9.50." | outcome market 3VjA…: below 57.4 | Verified |
| 1:13 | Expiry (WIB): 11 Dec 15:00 | market expiry 2026-12-11T08:00:00.000Z = 11 Dec 15:00 WIB | Verified |
| 1:13 | Protection cost: 9.50 | Fill: 95 contracts × $0.10 = $9.50 | Verified |
| 1:17 | You pay now: 62.73 | Deposited $62.73 | Verified |
| 1:17 | Its parts add up: 50.00 + 9.50 + 3.23 | screen arithmetic | Verified |
| 1:17 | Liquidation price, with protection (ticket's quote): 53.00 | engine on the account read back from chain: 53.00 | Verified |
| 1:17 | Liquidation price, without protection (ticket's quote): 63.27 | engine, the same account without its legs: 63.27 | Verified |
| 1:20 | "Your liquidation price moves away." | The ticket: 63.27 without protection → 53.00 with it (engine on the account read back: 53.00 · 63.27). | Verified |
| 1:22 | Cost a day: 1.34 | $9.50 / 7.105 days to expiry = $1.337 | Verified |
| 1:22 | Share of the position a day: 0.27 | 1.337 / $500.44 = 0.267% | Verified |
| 1:22 | Time to expiry: 7d 2h | 1796976000 − screen time = 7d 2h | Verified |
| 1:25 | "For $1.34 a day." | $9.50 / 7.105 days to expiry = $1.337 (the figure on screen at the press: unchanged from Protect on, see below). | Verified |
| 1:27 | Ticket rows from Protect on to the press: unchanged: 20 of 20 the same | each row at protect, figures and button landings = the row at the press | Verified |
| 1:27 | At the press: you pay now: 62.73 | Deposited $62.73 | Verified |
| 1:27 | At the press: liquidation: 53.00 · 63.27 | engine on the account after: 53.00 · 63.27 | Verified |
| 1:29 | "DONE · Position and protection opened." | tx 3mc7DYXr…: no error; deposit, place_protected, set_auto_roll; events Deposited, Fill ×2, ProtectedOpened | Verified |
| 1:32 | "One signature." / "Perp and protection, one margin account." | One transaction, 3mc7DYXrzSChRSbFCDrQki6gSGEBswzKmfEzFqZLb2auchT2cV6M4FKKLNbCVZtgKsUhvVXDXHZMBsrPre7UHX1R: deposit, place_protected, set_auto_roll; events Deposited, Fill (perp), Fill (protection), ProtectedOpened; fee payer the relay; the account read back holds the perp and the 95 contracts. | Verified |
| 1:36 | Equity (Portfolio): $59.34 | engine on the account at the Portfolio's oracle price 67.1629: 59.34 | Verified |
| 1:36 | Margin used (Portfolio): 38.82 | engine: 38.82 | Verified |
| 1:36 | Free (Portfolio): 20.52 | engine: equity − margin used = 20.52 | Verified |
| 1:36 | Nearest liquidation (Portfolio): 21.1% | (67.16 − 53.00) / 67.16 = 21.09% | Verified |
| 1:36 | Portfolio's own sum: margin used + free = equity: 38.82 + 20.52 = $59.34 | the three are rounded separately: within a cent | Verified |
| 1:36 | Positions row: size, entry: 7.444 SOL, 67.23 | Fill 7.444 SOL at 67.2270 | Verified |
| 1:36 | Positions row: price: 67.16 | oracle at the Portfolio: 67.1629 | Verified |
| 1:36 | Positions row: result: −$0.48 | engine: -0.4774 | Verified |
| 1:36 | Positions row: liquidation: 53.00 · 63.27 without | engine: 53.00 · 63.27 | Verified |
| 1:36 | Renew row: 95 · 57.40 · 11 Dec 15:00 · 95 · 9.50 · 7d 2h · 28.50 | leg 95 contracts, below 57.4, 11 Dec 15:00 WIB, cost $9.50, market active, 7d 2h left, roll ceiling $28.50 (account: 28.5) | Verified |
| 1:36 | History: size: 7.444 | Fill 7.444 SOL | Verified |
| 1:36 | History: price: 67.23 | Fill 67227 ticks × 0.001 = 67.2270 | Verified |
| 1:36 | History: fee: 0.25 | Fill taker fee $0.250219 | Verified |
| 1:36 | History: contracts and payout: 95 / $95 | 95 contracts × $1 | Verified |
| 1:36 | History: strike and day: 57.40, Fri 15:00 | below 57.4, Fri 15:00 WIB | Verified |
| 1:36 | History: protection cost: 9.50 | $9.50 | Verified |
| 1:36 | History and renew row: renewal ceiling: 28.50 | set_auto_roll max_premium $28.50 (= 3 × $9.50: 28.50) | Verified |
| 1:36 | History: paid in: 62.73 | Deposited $62.73 | Verified |
| 1:40 | "Same night. Same long. With protection." | The evidence (oct10.ts): the same 10x long at 20:00 UTC, with the 12-hour protection the ticket picked that evening. | Verified |
| 1:43 | "LIQ. WITH 12-HOUR PROTECTION 162.39" · "12-HOUR PROTECTION · $1.60" · "Still open at 23:40" · "+$10.95" | Page lines 39, 41, 42, 134 (at 23:40 SOL $194.13: perp $27.77 down, contracts $40.32, less $1.60); the nearest expiry that evening, 12 hours (PM, 4 Dec). | Verified |
| 1:49 | "Built on Solana." · "Order books on-chain · Pyth prices · one transaction" | The program on devnet; its books are on-chain (the Pro book read against the market account at the same moment matched: verify4, Book 1-3); it reads Pyth price accounts (web/src/lib/server/oracle.ts); one transaction: 3mc7DYXr…. | Verified |
| 1:53 | "Perps that don't get liquidated by a sudden wick." · abhayafi.vercel.app | The site's title (web/src/lib/siteMeta.ts); on the evidence, the protected long was never liquidated that night. | Tagline |

## v3 (1:50)

| Time | On screen | Source | Status |
|---|---|---|---|
| 0:00 | "Right trade." | The hook (Tama). | Hook. |
| 0:02 | "Wrong wick." | The 20:59 UTC minute opened at $199.34 and fell to $193.06, under the $193.54 liquidation price (page line 134; minute table line 54). | Supported. |
| 0:05–0:23 | The five voices' phrases | Their own words, exact, cut and timed from whisper word timings (`film/tools/timeline3.py`); sources and seconds in CREDITS.md. | Exact words. |
| 0:23 | "And $19 billion was liquidated." | Said in the first voice: Laura Shin, Unchained, 12 Oct 2025: "…in which we saw $19 billion in liquidation occur" (CREDITS #1); and Forbes's and Decrypt's headlines on the wall. | Supported (a clip says it, PM 4 Dec). |
| 0:35 | The night: "LIQ. 10X LONG 193.54"; "LIQUIDATED · $193.54 · 20:59 UTC"; "BACK ABOVE BY 21:30" | Page lines 33–44: $500 at 10x, 2.433 SOL at an average of $205.543 at 20:00 UTC; liquidated at 20:59; SOL closed back above $193.54 at 21:30 (`backAbove`). | Supported. |
| 0:43 | "The price came back." / "The position didn't." | Page line 44. | Supported. |
| 0:49 | "So we put protection" / "in the same margin account." | `place_protected` puts the perp and its outcome contract in one margin account in one instruction (`program/programs/abhaya/src/instructions/trade.rs`); the product move shows it (tx below). | Supported. |
| 0:59–1:32 | The live app, production devnet, 4 Dec 2026 about 09:15 WIB, a new test wallet (JDbN…nWdh) funded by the app's Faucet ($1,000 test USDC, tx 2kmgQdtwRvZgmKqyUBEFY1drVonD7QdSbnL1BQKcZaqZNuJVCAashSqs2hYoSc13bJ1mJw7KbTkJES1nG5Mvit61): the sign-in dialog ("Nothing to install: we set up a Solana wallet for you and pay the network fees."); SOL, Simple, $50, 10x, Protect switched on: "Pays out if SOL is below 58.20 on 11 Dec 15:00. Costs $8.64."; "You pay now $61.56"; liquidation 54.17 (64.52 without protection); "$1.19 a day, 0.24% of the position a day, for 7d 5h"; "DONE · Position and protection opened."; Pro's order book; "Renews by itself, up to $25.92 a renewal"; History: "Opened a long of 7.301 SOL at 68.51. Fee $0.25. With protection: 96 contracts that pay $96 if SOL is below 58.20 at Fri 15:00, for $8.64. It renews by itself, up to $25.92 a renewal. $61.56 paid in from your wallet." | What the screen showed during the recording (`film/capture/product.py` prints it; `film/clips/captures-v3/product-marks.json`). The order: one transaction, 2PcDb3RQSSt9drfMvQZjudMPYJfM4V5CoNfMWv7HNhs7ojyMCBidG3tuzwZ4y1c6ktw1nowphrRCS5mWKwTrrovL (deposit, the long with its protection, auto-renew). The take is the PM's "SOL 10x, Protect on" (approved take: 62.99 → 52.63, $1.21 a day; re-recorded at twice the pixels so the camera can move in, and on a new wallet so the account shows only this order). | Supported. |
| 1:32 | The proof: "LIQ. WITHOUT PROTECTION 193.54"; "LIQ. WITH 12-HOUR PROTECTION 162.39"; "WITHOUT: LIQUIDATED 20:59"; "12-HOUR PROTECTION · $1.60"; "Still open at 23:40"; "+$10.95" | Page lines 39, 41, 42, 134 (at 23:40 SOL $194.13: perp $27.77 down, contracts $40.32, less $1.60). "12-hour": the evidence runs on that evening's nearest expiry, 12 hours away (page intro; PM 4 Dec). | Supported. |
| 1:40 | "Built on Solana." / "Order books on-chain · Pyth prices · one transaction" | The program on devnet (`program/docs/site/program-and-addresses.md`); its markets keep their books on-chain (Pro's book is read from them); it reads Pyth price accounts (`web/src/lib/server/oracle.ts` line 1, Config.assets[].oracle); one transaction: the order above. | Supported. |
| 1:44 | "Perps that don't get liquidated by a sudden wick." · abhayafi.vercel.app | The tagline (site title, `web/src/lib/siteMeta.ts`); on the evidence, the protected long was never liquidated that night (page line 42). | Tagline. |

## v2 (2:45, superseded)

| Time | On screen | Source | Status |
|---|---|---|---|
| 0:00 | "Right trade." | The hook (Tama). The lines after it carry the data: liquidated at 20:59, back above the liquidation price at 21:30 (page line 44). | Kept as the hook (PM, 4 Dec). |
| 0:03 | "Wrong wick." | The 20:59 UTC minute opened at $199.34 and fell to $193.06, under the $193.54 liquidation price (page line 134; minute table line 54). | Supported. |
| v2 0:05 | The five voices (Laura Shin, Haseeb Qureshi, Coin Bureau, Satraj Bambra, Bloomberg Crypto) | Their own words, exact, with the seconds used: `film/CREDITS.md`. Figures they state are theirs, attributed on screen. | Exact words. |
| v1 0:06 | "19 billion is what's reported that was liquidated" | CoinDesk, 17 Oct 2025, C19tevnK1Rk, 02:24.58–02:27.23 (whisper.cpp word timings, cut in the silence between words), Satraj Bambra. | Exact words. |
| 0:09 | "the largest liquidation cascade ever in crypto's history" | Same, 01:50.42–01:54.40. | Exact words. |
| 0:16 | "A 10x SOL long." | Page lines 33–37: $500 at 10x, 2.433 SOL bought at an average of $205.543 at 20:00 UTC. | Supported. |
| 0:16 | "Liquidated at $193.54, 20:59 UTC." | Page lines 39, 42, 44. | Supported. |
| 0:21 | "By 21:30, SOL was back above it." | Page line 44: "SOL closed back above that level at 21:30, 31 minutes later" (lib/evidence/oct10.ts `backAbove`). | Supported. |
| 0:24 | "The price came back. The position didn't." | Page line 44: "…; the position was gone by then." | Supported. |
| v2 0:36 | "So we put protection in the same margin account." | The product: `place_protected` puts the perp and its outcome contract in one margin account in one instruction (`program/programs/abhaya/src/instructions/trade.rs`; devnet tx 5Q4MyMdv… in the captures). | Supported. |
| v2 1:12 | "Here it is, live on Solana devnet." | https://abhayafi.vercel.app on devnet; the captures are recorded there (CREDITS.md). | Supported. |
| 0:26 | "Perps that don't get liquidated by a sudden wick." | The tagline (site title, `web/src/lib/siteMeta.ts`). On the evidence: the protected long was never liquidated that night (page line 42). | Tagline. |
| 0:34 | "One margin account: the perp and its protection." | `program/docs/site/protection-and-liquidation.md` (the engine prices both in the same scenarios); `web/src/lib/engine/margin.ts` (the shared engine, one account's portfolio). | Supported. |
| 0:34 | "Liquidation price: $193.54 → $162.39, for $1.60." | Page lines 39 and 41 (80 contracts "SOL below $195.00" for $1.60). | Supported. |
| 0:34 | "A hedge on another venue can't move your liquidation price." | The margin check reads one account's positions only (`web/src/lib/engine/margin.ts`, `program/programs/abhaya/src/math/margin.rs`): a contract held elsewhere is not in it. | Supported (by construction). |
| 0:58 | "Perp and protection: one Solana transaction." | Devnet tx 46jSgtCB7iT74q6HB4V93utA6vCBKmhetmAW2a1fku2gNaMcvuHrA3SMTw3JY13yZvecycDQBkH4BnszSudjUEQn (Simple: deposit, place_protected, set_auto_roll in one signature); Pro: 55dNTwvRizJcqDy2kaLbtgnP1hfYmDweCf4nCqBMt35pnLN95uh2V7XiZnaSvyewHhQXCuEbQHY7WPhwetcX5WUt. | Supported; the capture shows a fresh one. |
| 1:15 | "Protection counts at its model value from the Pyth price, not at a bid someone can pull." | `web/src/lib/client/view.ts` line 33 (the liquidation check counts legs at model value, so a market maker pulling its bids cannot make a protected account liquidatable); `program/docs/site/proofs.md` line 20 (test `protection_opens_and_saves_the_position`, with every bid pulled). | Supported (PM's wording, 4 Dec). |
| 1:28 | "A stop at $195.00: −$25.65, locked in." | Page line 134: fills at $195.00 in the 20:59 minute; 2.433 × (195.00 − 205.543) = −25.65, before slippage and fees. | Supported (the film must say "before slippage and fees" in its small print). |
| 1:28 | "More margin instead: $121.99." | Page line 136. | Supported. |
| 1:28 | "Protection: $1.60." | Page line 41. | Supported. |
| 1:45 | "Sign in with Google or an email." | `web/src/components/shell/SignInModal.tsx` line 5. | Supported. |
| 1:45 | "No wallet to install. Fees paid for you." | Privy's embedded wallet; the relay pays every fee (`web/src/lib/server/relay.ts` line 4). | Supported. |
| 1:45 | "Simple, or Pro with the book." | `web/src/components/trade/TradeShell.tsx` (the Simple / Pro switch). | Supported. |
| 1:45 | "Auto-renew, with a cap on what it costs." | set_auto_roll's max_premium_e6 (`program/client/src/idl/abhaya.json`); the keeper skips a renewal over the cap (`RollSkipped`). | Supported. |
| 2:05 | "Same night, with protection: still open, $10.95 up at 23:40." | Page line 134 (at 23:40 SOL $194.13: perp $27.77 down, contracts $40.32, less $1.60). | Supported. |
| 2:20 | "$1.60" / "193.54 → 162.39" | Page lines 39 and 41. | Supported. |
| 2:20 | "16 of 17" (protection legs renewed by the keeper in 24 h) | `bots/README.md` line 211 (ab-bots 929e96a, on main 20d4c2c): 2 Dec 16:38:54Z – 3 Dec 16:30Z, 17 legs, 16 rolled, 1 lapsed (not enough free collateral), from `node scripts/roll-report.ts bots/logs/keeper.log`. | Supported. |
| 2:30 | "Built on Solana." | The program on devnet (`program/docs/site/program-and-addresses.md`). | Supported. |

## v2's pending shot (folded into v3's product move)

| Shot | On screen (production devnet, recorded 4 Dec 2026, about 03:50 WIB) | Source | Status |
|---|---|---|---|
| "Pick the dip you want covered." (chosen, PM 4 Dec: option c, the story asset) | Simple, SOL, 10x, $50, Protect switched on: "Pays out if SOL is below 58.20 on 11 Dec 15:00. Costs $9.00."; liquidation 52.63 (62.99 without protection); "Protection cost $1.21 a day, 0.24% of the position a day, for 7d 10h". Recorded on production devnet 4 Dec 2026, about 04:15 WIB, after the default expiry became the cheapest per day (web 99e7ee9) and the keeper listed the 11 Dec weekly. | `film/player/media/cap-pick-sol.mp4` (`film/capture/capture.py` shot `picksol`); the figures as the ticket printed them during the capture. | Ready; folded in with Tama's notes. |
| (fallback) "Pick the dip you want covered." | Pro, BTC, 10x, $495: strike table; picked by hand "below 49,200": 41 contracts, $0.82, 0.36% of the position a day, "3.2× value"; liquidation 47,490 → 43,568; auto-renew on, cap $5. The v2 shot (Simple, SOL 20x, "below 63.80", $13.59 a day, 1.38%) is replaced. | `film/player/media/cap-pick-v3.mp4` (`film/capture/capture.py` shot `pickpro`); the figures as the ticket printed them during the capture. | Ready; folded in with Tama's notes. The rung carries a "3.2× value" label because devnet's 1¢ price floor is far above a far strike's model value. |

Done in v3 (PM, 4 Dec): wherever the film shows the $1.60 protection of 10 Oct 2025, a mono label "12-hour protection" (the evidence runs on that night's nearest expiry, 12 hours; today's default would be a weekly one).

