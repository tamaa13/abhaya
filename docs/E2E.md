# Abhaya end-to-end test plan (devnet)

This is the gate before registration and submission. **ab-web** runs the UI half with Playwright on devnet. **ab-program** verifies the on-chain half of every step. A step passes only when both halves pass.

- Program: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK` (devnet), interface [`program/INTERFACE.md`](../program/INTERFACE.md) v0.4.
- Before a run: `cd program && npm run verify` must print `ALL CHECKS PASSED` (code hash, solvency, insurance). Run it again after the run: it must still pass and the vault must still equal what is owed.
- On-chain check for a user: `cd program && npm run inspect -- <owner_wallet> [sub_id]`. It prints the sub-account (cash, locked, perps, legs, auto-roll caps) and the decoded events of its recent transactions.
- Units: USDC has 6 decimals; SOL-PERP 1 lot = 0.001 SOL, tick $0.001; BTC-PERP 1 lot = 0.0001 BTC, tick $0.10; outcome 1 contract pays 1 USDC, tick $0.01.
- Every user transaction is signed by the user (`owner`). Account creation is paid by the relay `payer` (`BY9KfSQvm2EUqJJFotW5F8qKEy2rsMbsCfBdCtkyech6`). **The user's wallet must hold 0 SOL throughout.**
- Each flow below records its tx signatures in the run log (`web/docs/e2e-run-<date>.md`, written by ab-web). ab-program appends its verdict for each step.

Legend: **UI** = what ab-web does and asserts in the browser; **Chain** = the instructions and signers expected; **Effect** = exact state changes and events ab-program checks.

---

## F1. Privy email sign-in → faucet

| | |
|---|---|
| UI | Sign in with a fresh Privy email. An embedded Solana wallet is created. Press "Get test USDC". |
| Chain | one tx: `init_user(sub_id = 0)` (signers: owner, payer) + `faucet(amount_e6 ≤ 10_000 USDC)` (signers: owner, payer) |
| Effect | UserAccount PDA `["user", owner, 0]` exists: owner = embedded wallet, collateral 0, no positions. The owner's USDC ATA exists and holds the faucet amount. **The owner's SOL balance is 0** (the relay paid rent and fees). |
| Pass | `inspect` shows the account with collateral 0. The owner's SOL balance is 0. The ATA balance equals the faucet amount. |

## F2. Deposit

| | |
|---|---|
| UI | Deposit X USDC. The portfolio shows equity X. |
| Chain | `deposit(X)` (owner) |
| Effect | `collateral_e6 += X`, `total_deposited_e6 += X`; the vault gains X; event `Deposited{amount_e6: X}`. |
| Pass | `inspect` collateral = X; `verify` still passes. |

## F3. Open long with protection (one signature) → liquidation lines

| | |
|---|---|
| UI | Trade ticket: long SOL, size S, toggle **Protect** on, with a strike K below spot and the nearest daily expiry. Before signing, the ticket shows the liquidation price without vs with protection, the margin without vs with, and the protection cost. Sign **once**. |
| Chain | **one** tx with `place_protected(perp: IOC bid S lots, outcome: IOC bid YES on "SOL below K at T")` (owner). remaining_accounts: perp Market, outcome Market, the SOL Pyth account, and the maker UserAccounts of both books. |
| Effect | `perps[0].base_lots = +S`; a leg on the outcome market with `qty = +N` (YES "below K"); fills: `Fill` events on both markets; `ProtectedOpened{perp_lots: S, contracts: N, im_without_e6, im_with_e6}` with `im_with < im_without`. Collateral falls by the protection premium + perp taker fee (5 bps). |
| Pass | The margin numbers on the ticket match `im_without_e6` / `im_with_e6` from the event within 0.1%. The ticket's liquidation lines follow from those numbers. Only one signature was requested. |
| Negative | Same size without protection, above 10x (SOL) / 20x (BTC): the program refuses with `InsufficientMargin`. The UI must show the margin error and send nothing else. |

## F4. Close → withdraw

| | |
|---|---|
| UI | Close the perp (market close) and, optionally, sell the protection. Then withdraw all free USDC. |
| Chain | `place_order(IOC, reduce_only, opposite side, |base| lots)` (owner); optional `place_order` on the outcome (sell YES, reduce_only); `withdraw(Y)` (owner) with remaining_accounts = the Markets of the remaining legs + the Pyth account |
| Effect | `perps[0].base_lots = 0`, `quote_e6 = 0`, realized PnL in `realized_pnl_e6`; `has_perp = 0`; after `withdraw`, `collateral −= Y`, the owner's ATA gains Y, `Withdrawn` event. |
| Pass | `inspect` shows a flat perp. The withdrawable amount the UI showed was accepted (a larger one is refused with `InsufficientMargin`). `verify` passes. |

## F5. Short with protection

As F3, but short SOL with protection "SOL above K at T" (YES above K, K above spot).

| | |
|---|---|
| Chain | `place_protected(perp: IOC ask S, outcome: IOC bid YES "above K")` |
| Effect | `base_lots = −S`; leg `qty = +N` on the "above K" market; `ProtectedOpened` with `im_with < im_without`. |
| Pass | as F3 |

## F6. Predict: buy YES / NO → settle → claim

| | |
|---|---|
| UI | Prediction page: buy YES on "SOL above K at T" (hourly). With a second user, buy NO on the same market ("buy NO at q" is sent as an ask on YES at 1 − q). Wait for T. The UI shows "settling…", then the result and the payout. |
| Chain | `place_order(IOC bid YES)` / `place_order(IOC ask YES)` (owner); after T, the keeper's `settle_outcome` with the **configured sponsored Pyth account**; `claim` (permissionless, the keeper or the UI) |
| Effect | Before T: the YES holder has `qty > 0`, the NO holder `qty < 0`; market `open_pairs` and `escrow_e6 = open_pairs × 1 USDC` are consistent. Settlement: `Settled{price_e6, publish_time ≥ T, outcome, late, expiry_ts}`, YES iff S_T > K (above) / S_T < K (below); both lose at S_T == K. Claim: the winner's `collateral += |qty| × 1 USDC`, the leg slot is freed, `Claimed{payout_e6}`; the loser gets 0 and the slot is freed. Once every holder has claimed, `escrow_e6 = open_pairs = holders = 0`. |
| Pass | The payout equals the contracts held × 1 USDC to the micro-unit. The settlement lag (publish_time − T) is shown and ≤ 120 s, otherwise `late` is flagged in the UI. `verify` passes. |

## F7. Auto-roll

| | |
|---|---|
| UI | On a protected position, turn on "Auto-renew protection, max cost $C". Before expiry the UI shows a warning if renewal was skipped. |
| Chain | `set_auto_roll(market = the leg's market, max_premium_e6 = C)` (owner). In the window `[T − min(6 h, life/4), T)` (v0.5; was 1 h) the keeper sends `roll_protection(close = 92% of model, open limit, contracts = 0)` (keeper signs, the user doesn't). |
| Effect | `set_auto_roll`: leg `roll_max_premium_e6 = C`. Roll: the old leg is closed (IOC, reduce-only), and a leg on the **same strike**, next expiry, same size is opened; the opt-in moves to the new leg; `ProtectionRolled{closed, opened, premium_e6 ≤ C}`. If the premium exceeds C, or there is no liquidity or no cash, the tx still succeeds and emits `RollSkipped{reason 1/2/3, est_premium_e6, max_premium_e6}` without trading. |
| Pass | Either `ProtectionRolled` with premium ≤ C and the new leg visible in `inspect`, or `RollSkipped` and the UI warning. Reference: devnet tx `5UhnNoFe…` (premium 3.2 USDC, cap 5). |

## F8. Liquidation (twins)

Two demo accounts with the same perp position: twin **U** is unprotected near the 10x cap; twin **P** is the same perp plus protection.

| | |
|---|---|
| UI | Portfolio shows both twins' liquidation prices (P's further away). When the price crosses U's liquidation price, U shows "liquidated" and P shows "protection saved this position". |
| Chain | The keeper's `liquidate(target = U's sub-account, perp_market, max_lots)` for each perp of U (the other perp market passed writable if U rests orders there); then, if U is left with a cash shortfall, the keeper's `resolve_bankruptcy(U)`. The same `liquidate` on P fails with `NotLiquidatable` (not sent, or sent and refused). |
| Effect | U: `Liquidated{equity_before_e6 < mm_e6, lots, price_e6 = oracle}`; U's resting perp orders cancelled on both markets; U's perp → 0 lots; the liquidator's sub-account takes the lots at the oracle price; fee: half to the liquidator, half to the fee pool, paid only out of U's remaining equity. If U's cash is then short, `resolve_bankruptcy` emits `BankruptcyResolved{deficit, insurance, socialized[2], bad_debt}` (+ `SocializedLoss` per asset), sets U's cash to its reservations and records `debt_e6`. P: unchanged. |
| Pass | U was liquidated while P was not, at the same oracle price; `verify` passes afterwards (the insurance balance reduced by exactly `BankruptcyResolved.insurance_e6`, if any). |
| Note | On devnet this needs a real price move across U's liquidation price (we can't set Pyth prices). The deterministic proof of the same mechanics is LiteSVM `tests/e2e.rs::protection_opens_and_saves_the_position` (at $69: protected E 123.4 vs MM 51.2; unprotected E 34.5 vs MM 51.75) and `bad_debt_gap_through_bankruptcy`. |

## F9. BTC paths

Repeat F3 (long + "BTC below K"), F4, F5 (short + "BTC above K") and F6 (BTC hourly) on BTC.

| | |
|---|---|
| Effect | As above, with asset id 1: BTC Pyth account `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`, lots of 0.0001 BTC, tick $0.10, caps 20x unprotected / up to 40x protected, price band ±2.5%. |
| Pass | as the SOL flows; IM without protection = 5% of notional |

## F10. Guard rails (negative checks; the UI must show a clear message, nothing changes on-chain)

The UI prevents most of these, so ab-program proves the program-side refusal with a script (`program/scripts/devnet/e2e_negative.ts`: a fresh 0-SOL account; each refusal is sent with preflight skipped, so it lands on-chain) or, where devnet can't produce the state, with a LiteSVM test.

| Action | Expected program error | On-chain proof (3 Dec 2026, v0.4) |
|---|---|---|
| Perp limit order more than ±5% (SOL) / ±2.5% (BTC) from the Pyth price | `BadPrice` | devnet [N6CrrW…](https://explorer.solana.com/tx/N6CrrWjgNiYm2y8W3ki7EFVY9y8PfRYSBxYR8cYq6y6cMMPfKnk2op1vRr8TKFuy4AxkcQ1NcqfnL1QtaPqJYRR?cluster=devnet) (SOL bid 8% above the oracle) |
| Withdraw more than free margin | `InsufficientMargin` | devnet [248QRq…](https://explorer.solana.com/tx/248QRqPRWmxf7mKWM6FDXFSHmbCMatP7P79Lp8npreJX6rBYLNEFNUd33kwC3Tr5zjcTDPoPJdWwWMkAaiiCh3G4?cluster=devnet) (all but 1 USDC while long 10 SOL) |
| A 9th outcome position in one sub-account | `LegSlotsFull` | devnet [4wo2b4…](https://explorer.solana.com/tx/4wo2b4DCQo2iqW1ZjWYQ7x5KBBSMsBopAEHXxhQ464bxCZ89CujtCzN1EL4T63aYZgE7kQawxugQ3u1PF8Wfq7Qy?cluster=devnet) |
| Trade an outcome after T (not yet settled) | `MarketExpired` | LiteSVM `tests/e2e.rs::outcome_trading_stops_at_expiry_and_after_settlement` (on devnet the keeper settles within seconds of T) |
| Trade an outcome after settlement | `MarketNotActive` | the same test (on devnet settled markets are closed by the keeper soon after the last claim) |
| Open new protected risk while σ is older than 6 h | `SigmaStale` | LiteSVM `tests/e2e.rs::stale_sigma_pauses_new_risk_but_not_liquidation` (devnet σ is refreshed hourly) |

---

**Sign-off.** Each flow gets a row in the run log with: UI pass/fail, tx signatures, the on-chain verdict (from `inspect` / `verify`), and notes. The gate passes when F1–F9 pass on devnet and F10 shows the right messages.
