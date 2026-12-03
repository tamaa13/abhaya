# E2E run 2: production web app on devnet, 3 Dec 2026 (09:31 WIB onward)

The plan is [`docs/E2E.md`](E2E.md). This run uses the **production** web app, with the same headless harness as [run 1](E2E-RUN-1.md):
- **UI:** headless Chromium (Playwright) against **https://abhayafi.vercel.app**. Production was `main` `67b3f94` (fee payer from the environment; Google sign-in added) until about 09:49 WIB, then **`36d83da`** (the full web branch: B1/B2 fixes, Markets, Docs). The blocked items were re-run on `36d83da`. Fresh browser profiles were used, except P, which is the same Privy account as in run 1.
- **Chain:** the devnet program `b4575d9` (v0.5.1), checked with `npm run inspect` and by decoding each transaction's events.

No web code was changed. Bugs are listed below and were sent to their owners by name.

**Accounts**

| Name | Sign-in | Owner wallet |
|---|---|---|
| P | Privy email + OTP (the Privy test account), embedded wallet | `E86Yeucmbspvyoqf6Wq7CP1HwKPe9NxMQZA86sKheGXb` |
| tw1 | test wallet, fresh | `AcM8yXPTQLVTpxyXNoW8H2yzNLYUC6PEygU5XjTdXdou` |
| tw2 | test wallet, fresh | `7fdng48udBVTKeiXpX9dMyT4RRAxbkDPdpCeGps28iL7` |
| tw3 | test wallet, fresh | `znDdbCr3pR64e8eyiF3sjv9aSdZPpZ4WMz6CCfrYFJP` |
| tw4 | test wallet, fresh | `3GYLwkjA1YazPUJLusd7E8CQVW4qsgfHr12eRF5KvAj9` |

Every transaction was co-signed by the production relay `BY9KfSQvm2EUqJJFotW5F8qKEy2rsMbsCfBdCtkyech6` (topped up with +1.0 SOL at 09:14 WIB, tx `5SdsW64X…`). Owners held **0 SOL**.

## Results

| Flow | UI | Chain | Verdict | Transactions |
|---|---|---|---|---|
| Load | no failed requests and no console errors on Portfolio, Trade or Predict. The price history loads (24 h figures shown) | — | **PASS** | — |
| F1 Privy sign-in → faucet | "Continue with Google, email or a wallet" opens Privy (Google, email, Phantom, Solflare). Email + 6-digit OTP signs in to embedded wallet `E86Y…eGXb`. **No Privy origin error, no confirmation modal** | `faucet` (the account already existed), 14.8k CU; owner SOL 0; USDC 1,998.82 | **PASS** | `3UsdW4tK…` |
| F1 account creation via the production relay | the test-wallet sign-in, then Faucet, for two fresh wallets | one tx each, `init_user + faucet` | **PASS** | tw1 `4NtDZdgH…`, tw2 `FtZTTdtL…` |
| F2 Deposit | $300 | `deposit` | **PASS** | `54kBWHmB…` |
| F3 Protected long (tw1, 1,000 USDC at 15x, strike picked) | margin ticket vs chain | one tx `deposit + place_protected + set_auto_roll`, 45k CU; `ProtectedOpened{14,080 lots, 159 × "below 68.00", im 99.9997 → 49.9998}` | **PASS** | `5mdnKXxX…` |
| F3 with no strike picked | see **R2-1**: with Protect on at 15x, the ticket preselects no strike when "no protection [is] worth its price". On an empty account the button reads "Lower leverage to 10x" and nothing is sent. On P, which had $299 free, it read "Open long" and sent a plain `place_order` | P: unprotected 14.088 SOL long (the account was only ~3x, so the program accepted it) | UI note **R2-1** | `5d4fq1uQ…` |
| F3 negative: > 10x without protection | switching Protect off at 15x drops leverage to 10x; nothing sent | — | **PASS** | none |
| F5 Protected short (tw2, 15x, strike picked) | | one tx `deposit + place_protected + set_auto_roll`; `ProtectedOpened{−14,080 lots, 176 contracts, 99.9997 → 49.9998}` | **PASS** | `3sEmR35V…` |
| F4 Close → withdraw | one click: close, then withdraw | on `67b3f94`: tw1 `place_order + place_order`, then `withdraw`. On **`36d83da`**: tw2 **`set_auto_roll + place_order + place_order`**, then `withdraw`; the 26 leftover contracts show "does not renew", with cap 0 on-chain | **PASS** on `36d83da` (R2-2 fixed by the deploy) | `67b3f94`: tw1 `4WYbdx5V…` + `468FuCHE…`; `36d83da`: tw2 `3YcGKFMX…` + `61hgiZqR…` |
| F6 YES / NO → settle → claim | P bought 35 YES on "SOL above 71.00 at 10:00" for $19.60; tw1 bought 38 NO for $19.76. After settlement, see **R2-3**: the winning NO position vanished from Contracts, and History has no settlement or payout line | keeper `settle_outcome` at T + **5 s** (published 03:00:05Z), price 70.923568 < 71.00 → **NO**, `late` false (market `A6fwKh1M…`). Keeper `claim`: tw1 **38.000000**, P 0, MM 0 (`5uNYWSko…`). Then `close_market` (rent 0.022 SOL back to the keeper, `MLPQyRZx…`): holders, escrow and pairs were all 0 first | **PASS on-chain**; UI **R2-3** | buys `WS7kck8r…`, `fw5rn4nX…`; settle `x7eg35uK…`; claim `5uNYWSko…`; close `MLPQyRZx…` |
| F7 Auto-renew switch | Portfolio switch off, then on: one transaction each, no modal | `set_auto_roll` × 2 | **PASS** | `5YNSVoMJ…`, `h4FnnYkA…` |
| F8 Twins | P (unprotected, apart from an old 11-contract leg): liquidation 53.12, "53.86 without protection". tw1 (protected): 57.62, "70.88 without protection" | tw1's 70.88 equals the maintenance formula on its on-chain numbers: (1,000.7782 − 52.6896) / (0.95 × 14.08) | **PASS (UI half)** | — |
| F9 BTC | long 1,000 USDC at 30x with protection; close; short at 30x with protection | long `ProtectedOpened{168 lots, 81 contracts, 49.78 → 24.89}`; close sold the protection and withdrew; short: the first attempt was refused in the relay's simulation (`InsufficientMargin`, see note N2), the retry passed: `{−168, 86, 49.83 → 24.91}` vs ticket 49.85 / 24.93 | **PASS** | `3LnhAXYJ…`, `29afUqSn…` + `MEpGiamk…`, `3icTS7qM…` |
| F10 Guard rails | same UI as run 1: no limit-price input, withdraw only of free cash, > 10x unprotected impossible (F3 negative) | program refusals as in `docs/E2E.md` F10 | **PASS** | — |
| R2-2 re-check on `36d83da` | tw1's leftover from before the fix (9 contracts, cap $14.31) now shows "Still set to renew… nothing left to protect" with a switch; switched off through the UI | `set_auto_roll` → cap 0 on-chain | **PASS** | `5BFiXhtt…` |
| Nav and docs on `36d83da` | `/predict` → `/markets` ("The contracts behind Protect"); nav Trade / Markets / Portfolio / Docs; all 17 program docs pages return 200 with the right titles; no failed requests or console errors | — | **PASS** | — |
| B2 re-check | a fresh wallet bought two predictions in a row with no spare cash: both `deposit + place_order`, both landed | — | **not reproduced on production** | `3TWtCGhr…`, `4KQJms8M…` |

## Bugs filed

**R2-2 (ab-web + PM, medium): the B1 fix is not in production.** **Fixed by the deploy of `main` `36d83da`, re-verified above.**
- Expected: Close switches auto-renew off for the position's protection, as web `fa67365` does (verified in run 1).
- Got: production `main` (`67b3f94`) does not contain `fa67365`. tw1's close sent `place_order + place_order` with no `set_auto_roll`, and left 9 contracts of "SOL below 68" with auto-renew on (cap $14.31) and no position. Check with `npm run inspect -- AcM8yXPT…`.
- Fix: merge web `fa67365` into `main` and redeploy.

**R2-1 (ab-web, low, UX): at 15x with Protect on, the ticket can send an unprotected order.** Fixed on web `bd982b5` (+ `5c48037`, which restores two files that commit deleted by mistake), **live on production `main` `fb6b155` and verified at 10:05 WIB**: on P, Trade SOL long 1,000 USDC with Protect on, at 15x the ticket now has a protection in force by default and the button reads "Open long with protection" (it read "Open long" before); nothing was sent. The fix's rules: past 10x / 20x the default protection is always in force, with none the button is disabled ("Choose a protection to trade above 10x"), and at or under the limit it says "Open long without protection".
- When the ticket finds "no protection worth its price", no strike is preselected.
- On an account that already has enough free margin, the button reads "Open long" and sends a plain order, while the slider still shows 15x and "past 10x: with protection only".
- The label is honest and the program's margin check holds: the account was ~3x. But the screen reads as a 15x protected order.
- Suggestion: say "Open long without protection" on the button in that state, or show the account's actual leverage.

**R2-3 (ab-web, medium): a settlement and its payout are invisible if the browser wasn't open when they happened.**
- Flow: F6. Step: open Portfolio after the hour has settled.
- Expected: the position shows its result ("Settled at 70.92, published 5 s after the expiry. You were right: $38"), and History records the payout, as in run 1, where the page was open during settlement.
- Got: tw1 won 38 NO contracts. The keeper settled them, claimed $38.000000 into tw1's margin account and closed the market within about a minute. Afterwards the position is gone from Contracts, and History has no settlement or payout line; the cash just went up by $38. P (lost 35 YES) also has no record of the result.
- Cause (likely): History is this browser's log plus what it sees change. Once the market account is closed there is nothing left to see.
- Suggested fix: read the user's sub-account transactions (`getSignaturesForAddress` on the UserAccount PDA) and decode `Claimed` / `Settled` from the keeper's transactions, as the app already does for `RollSkipped`. `npm run inspect` does exactly this.
- Evidence: owner `AcM8yXPT…`, claim `5uNYWSko…`, close `MLPQyRZx…`; screenshot `r2_f6_tw1.png`.

## Notes (not bugs)

- **N1.** On `67b3f94` production still showed "Predict"; since `36d83da` it is Markets (see above).
- **N2.** A 30x protected BTC short was refused once in the relay's simulation (`InsufficientMargin`; nothing landed). The UI said "the price moved against the order … try again", and the retry a minute later passed. The market maker re-quotes every 60 s and the BTC oracle updates about every 65 s, so a quote can change between preview and block.
