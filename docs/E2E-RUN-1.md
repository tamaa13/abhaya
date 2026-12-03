# E2E run 1: devnet, 3 Dec 2026 (00:40 WIB onward)

The plan is [`docs/E2E.md`](E2E.md). The program was at `78b546b` (v0.5) until 01:13 WIB, then `b4575d9` (v0.5.1, no interface change). This run was driven by ab-program, the program owner, not by ab-web. It covers both halves of every step:
- **UI:** headless Chromium (Playwright) against ab-web's dev server at `http://localhost:3201`, web commit `3c11a6d`, in devnet mode.
- **Chain:** the devnet program (`78b546b`, then `b4575d9`), checked with `npm run inspect` and by decoding each transaction's events.

No web code was changed. Each bug has a short note below and was sent to its owner by name.

**Accounts**

| Name | Sign-in | Owner wallet | UserAccount |
|---|---|---|---|
| P (Privy) | Privy email + OTP, embedded wallet | `E86Yeucmbspvyoqf6Wq7CP1HwKPe9NxMQZA86sKheGXb` | `B7sNWtrXBVwvqYwztj7c9hXubfXjJYySCVE8jXcwuoB` |
| U (tw1) | test wallet kept in the browser | `F32CGmpwKtsfaCWkdFkNjdBWwq3K5XLtxteGCwhJEKDE` | `DgBXKkqnnfVYpuyGewXybcfvA6GTgNEC1tfPsvVW9emW` |
| tw2 | test wallet | `6n7vahvJjEciN2DZpoAAuXJunazvtWnHAK5wzB3BRS54` | `8XsyDB2JoqZ3WhLVabGQXmmFx9tcAWUgVMKPf7GcAt5G` |
| tw3 | test wallet | `CTXY2cXSiLtCHLrjRffjaTrjqncdUKepUEA1crMUsgAF` | `8FoGXjrdqaRAtaYTpvCMZAiJxmdNVTi3aCCY3j6MugPW` |
| tw4 | test wallet | `EJE1m8DtGXtkVbzdBEbaPDS933An1bz8RPGxX3FtttUf` | `GBkrhk5dJGbmMWcXmugg3qa29BsRJGhosVHTZCiU6qpH` |

Every transaction below was co-signed by the relay `BY9KfSQv…`. The owners hold **0 SOL** throughout.

## Results

| Flow | UI | Chain | Verdict | Transactions |
|---|---|---|---|---|
| F1 Privy sign-in → faucet | Privy email + OTP created an embedded wallet; "Faucet" shows "Sending…", then $1,000 in the wallet; **no Privy confirmation modal** | one tx `init_user + faucet`, 38k CU; UserAccount exists with collateral 0; owner SOL 0; USDC ATA 1,000 | **PASS** | `2ADKoTRMcFx8…` |
| F2 Deposit | deposit $300 on Portfolio: free $300, wallet $700 | `deposit`; `Deposited{300}`; collateral 300.000000 | **PASS** | `5zLkhaFpta5o…` |
| F3 Protected long, one signature | ticket at 15x, 1,000 USDC, Protect on, nearest daily: margin $100.00 without / $63.73 with; liquidation 53.25 / 42.38; 161 contracts "SOL below 66.60" for $1.73; one click, no modal | one tx `place_protected + set_auto_roll`, 33k CU; `ProtectedOpened{perp 13,860 lots, 161 contracts, im_without 99.998804, im_with 63.729805}`; collateral 300 − 1.73 premium − 0.50 fee = 297.77 | **PASS** (ticket vs chain within 0.002%; plan allows 0.1%) | `2eF5EXC8kyTn…` |
| F3 negative: > 10x without protection | choosing 15x switches Protect on; switching Protect off at 15x drops leverage to 10x; dragging the slider to 15 turns Protect back on; no transaction sent | n/a (the UI never sends it; the program refusal is covered by LiteSVM and the devnet C1 proofs) | **PASS** | none |
| F4 Close → withdraw | Portfolio "Close", one click, no confirmation: the perp closes and the free cash goes back to the wallet automatically (tw2 SOL, tw3 BTC, P SOL) | close = reduce-only `place_order` (+ a second `place_order` selling the protection when the book bids for it), then `withdraw`; perp flat (`has_perp 0`), cash back to the wallet, owner SOL 0 | **PASS**, but see **B1** | tw2 `3RLxMMBm…` + `51E4fEPC…`; tw3 `3hWYJn9F…` + `3fnoLTw7…`; P `srRBRxsB…` + `27K4V8qg…` |
| F5 Protected short | 1,000 USDC at 15x, Protect on: margin $100.49 / $57.13, 176 contracts "SOL above 77.40" for $3.78 | one tx `deposit + place_protected + set_auto_roll`; `ProtectedOpened{−13,861 lots, 176 contracts, im_without 99.993, im_with 57.131}` | **PASS**. "With" matches exactly. "Without" is 0.50 higher on the ticket, because tw2 still held an earlier "below 66.60" leg: the event's `im_without` leaves out all legs, the ticket means "without the new protection" | `41EWisG1…` |
| F6 Predict YES / NO → settle → claim | P bought 22 YES on "SOL above 72.00 at 01:00" for $19.58; U bought 45 NO for $19.80 (deposit included); after T the row read "Settled at 72.04, a price published 24 s after the expiry. You were right: $22 is being paid."; history "Paid $22.00" | before T: YES +22, NO −45, `open_pairs` 45, escrow 45.000000. The keeper's `settle_outcome` settled 5 markets in one tx: price 72.041073, publish_time = T + 24 s, `late` false, outcome YES. The keeper's `claim` paid P exactly 22.000000, the MM 23, U 0; afterwards pairs, escrow and holders are all 0 and the slots are freed | **PASS** | buy `2c6SNofG…`, `2bBFhf75…`; settle `5PCWVXSV…`; claim `5HEbutUq…` |
| F7 Auto-renew | the ticket turns auto-renew on by default with a cap (P $9.66, tw2 $15.84); Portfolio shows "Renews by itself, up to $X a renewal" with a switch; switching off and on sends one transaction each, with no modal | `set_auto_roll` (1.6k CU) twice; the cap went to 0, then 11.34 (the UI recomputes the cap when re-enabling) | **PASS** (UI + chain). **Keeper half PASS:** the 6 h-window proof leg (`Fxvcj8ZR…`, 20 × "SOL above 75.60" daily, cap $8) was renewed by the keeper itself at 03:52:25Z, at T − 4 h 07 m (inside min(6 h, life/4) = 4.14 h, outside the old 1 h window), into the Friday expiry at the same strike: 20 closed, 20 opened, premium $1.60 ≤ $8; the opt-in moved to the new leg | `5BLwkM55…`, `5ABRzX3A…`; renewal [`4d3qSbeB…`](https://explorer.solana.com/tx/4d3qSbeBSwHsymsBdGZvaWbqfeMMaC4w8Sit4sU87sKZc19jdqmHE53MxY3mqLVZiqafCyXDUTqXqWcRAVZ8BxDL?cluster=devnet) |
| F8 Liquidation twins | P (protected, 13.86 SOL long): liquidation 43.87, "54.87 without protection"; U (unprotected, 13.872 SOL at 10x): 65.24, then 68.31 once its NO leg had settled | U's 68.31 equals the maintenance formula on its on-chain numbers: (1000.4625 − 100.2498) / (0.95 × 13.872). The earlier 65.24 equals the same formula plus the 45 NO contracts' maintenance credit (45 × $1 × 0.9). The liquidation itself needs a real price move on devnet: LiteSVM `protection_opens_and_saves_the_position` | **PASS (UI half)**; chain half n/a on devnet | `5FjpHE2b…` (U open) |
| F9 BTC paths | long 1,000 USDC at 30x with protection: margin $49.73 / $34.25, 89 contracts "BTC below 56,600"; close; short at 30x: $50.00 / $34.12, 98 contracts "BTC above 62,600" | `ProtectedOpened{167 lots, 89, 49.728, 34.246}`, close + withdraw, `ProtectedOpened{−168, 98, 49.996, 34.124}`; IM without = 5% of notional | **PASS** (ticket vs chain within 0.01%). BTC hourly Predict was not run separately; same code path as F6 | `3Qu282ed…`, `3hWYJn9F…`, `oCwGsFdy…` |
| F10 Guard rails | UI: > 10x without protection impossible (see F3 negative); no limit-price input (out of band can't be entered); "Withdraw to wallet" takes only free cash; Predict offers only the live hour. ab-web's client maps every F10 error to a plain message (`src/lib/client/chain.ts:329-338`); the InsufficientCollateral one was seen live. A 9th outcome position couldn't be reached from the UI: only 6 lines were quoted this hour | program refusals on devnet: `BadPrice` `N6CrrW…`, `InsufficientMargin` `248QRq…`, `LegSlotsFull` `4wo2b4…` (docs/E2E.md F10); `MarketExpired` / `MarketNotActive` / `SigmaStale` in LiteSVM | **PASS** (LegSlotsFull message by code read) | |

Owners held **0 SOL** throughout (checked for P, tw2, tw3, U).

## Bugs filed

**B1 (ab-web, medium): leftover protection keeps auto-renewing, invisibly, after Close.** Fixed in web `fa67365`, re-verified below.
- Flow: F4 / F7. Step: Portfolio → Close on a protected position.
- Expected: after the position closes, any protection it doesn't sell is shown as protection, with its auto-renew state and switch. Alternatively, auto-renew is switched off with the position.
- Got: Close sells the protection only up to the book's bid depth. The rest stays on-chain with auto-renew **on**, but the Portfolio lists it under "Outcome positions" as a plain prediction, with no auto-renew state and no switch. The keeper will renew it (paying up to the cap from the account's cash) although nothing is left to protect.
- Evidence:
  - P: 11 of 161 contracts left on "SOL below 66.60", cap $9.66, cash $0.01.
  - tw2: all 159 contracts left (no bid), cap $9.55. Screenshot `pf_tw2_full2.png`; `npm run inspect -- 6n7vahvJ…`.

**B2 (ab-web, high for Predict): a second prediction under-deposits and is refused with a wrong message.** Fixed in web `fa67365`, re-verified below.
- Flow: F6 / F10. Step: Predict → buy $1 on a second line while already holding a prediction.
- Expected: the auto-deposit covers the cash the order spends (cost − free cash on-chain, plus the 0.5% buffer); the order lands.
- Got: the transaction deposits $0.95 (`deposit 950000`) but buys 20 YES at 5¢ = $1.00. The program refuses it (`InsufficientCollateral`, refused in simulation, nothing sent) and the UI says "NOT SENT. The account does not hold enough USDC for that." while the wallet holds $999. The $0.05 matches the model value of the first prediction (50 YES), so the deposit sizing seems to count outcome-position value as free cash. Buying an outcome needs cash: collateral − locked must stay ≥ 0.
- Evidence: tw4, refused tx `5ta5GJZW…` (decoded from the request the UI posted), screenshot `f10_capture_after.png`. Workaround: deposit by hand first.
- Related: the first buy deposited exactly $1.00 for a $1.00 cost, without the 0.5% buffer the web README describes.

## Re-test of the fixes (web `fa67365`, 3 Dec 01:32 WIB)

Both bugs are **fixed and re-verified** through the UI on devnet.

- **B2 fixed.** A fresh test wallet (`uo1k4kXd…`) bought a first prediction, then a second one with no cash left over. Both transactions were `deposit + place_order` and both landed ([first](https://explorer.solana.com/tx/WLrBvxhsbs9XfQYhZRiZe41gxc5FpVNK7fK2ozSa4DQSPSXkY2jgSp9KPN9gWHegDnVCASpuvrq8eL7tom6cxcG?cluster=devnet), [second](https://explorer.solana.com/tx/65G73abb3Wtd2n6yubkCA3Yk3cQyvYP87ecKxCAWyqYUDG6WmifXqNV7rQUHAHYAkBhxTs17Hx5BJsfLFKvfBNxD?cluster=devnet)).
  - The deposit now covers contracts × limit price minus the account's cash.
  - The 0.5% buffer applies only to perp orders; ab-web corrected its README.
- **B1 fixed.**
  - Close now switches auto-renew off in the same transaction: tw2's protected short closed with `set_auto_roll + place_order + place_order` ([tx](https://explorer.solana.com/tx/MdMBSdxNXuX22jbWvucmc2VCuhWcQcV4ooKTbWo68RHqmncjTBhTeXDx8MympQnCNg5wqoLT1eA1zWLccn8uX4m?cluster=devnet)). The 26 of 176 contracts the book could not take are shown as "Protection, its position is closed… Does not renew", and the cap is 0 on-chain.
  - Leftovers from before the fix are now visible too: tw2's 159 contracts show "Still set to renew by itself, up to $9.55 a renewal, with nothing left to protect", with a switch.
  - ab-web switched P's 11 leftover contracts off through the UI ([tx](https://explorer.solana.com/tx/4nPxe8f2H8R5evyTYPfJy5ur4bAz4ZHaD2YRsHYPyxT5SmvpYwVLpTkFG6kUGGLV7CMEgVaj6o7UYvCFBsbJArV?cluster=devnet)); the cap is 0 on-chain.

## Notes (not bugs)

- **N1.** `/api/prices` returned 502 throughout: Coinbase is unreachable from this machine (both endpoints time out), so the 24H figures show "—". The chart fell back to 1-minute candles from the on-chain oracle as designed.
- **N2.** Close sells the protection at the best bid without asking (P: 150 contracts at 1–2¢; tw3: 89 at 1¢). That's a product choice; B1 is about what is left over.
- **N3.** The relay answered one `set_auto_roll` twice with the same signature (the documented idempotent re-post); nothing was duplicated on-chain.

## Still open

- **F8, chain half:** needs a real price move; covered in LiteSVM.
