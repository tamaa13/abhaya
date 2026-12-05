# Abhaya program: security notes

Status: **hackathon devnet build. Not audited.** This file is the authors' self-review plus three independent AI review passes (§8, §8b, §8c). The first found a critical bug, and all three found economic holes; all are fixed or documented here. It is not a professional audit. Do not deploy to mainnet or hold real funds with it.

- Program: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK` (devnet). Commits are referenced inline.
- Upgrade authority: a single devnet deployer key (`NoXPcq…`). On mainnet this would be a multisig with a timelock.
- Scope of this review: `programs/abhaya/src` (Anchor 1.2.2). Out of scope: the off-chain keeper, market-maker bots and web app; Anchor, SPL Token and the Pyth receiver (trusted dependencies); the Solana runtime.

## 1. Threat model

| Actor | Can do | Must not be able to |
|---|---|---|
| Any user | open sub-accounts, deposit, withdraw, trade, protect, claim, settle, crank funding, liquidate others | withdraw more than their margin allows; create value; avoid margin by omitting or substituting accounts; settle at a price of their choosing; liquidate a healthy account; take someone else's funds |
| Market maker | same as a user, many sub-accounts | lock others out of the book; be filled without paying |
| Keeper (ab-bots key) | create/close markets, set σ, roll **opted-in** protection within the user's cap | move user funds, set prices, roll without opt-in or beyond the cap, close a market anyone is still owed from |
| Admin (deployer key) | configure assets and risk parameters, rotate the keeper, pause a market | set or override any price (impossible by construction); pause a market with a live oracle; re-scale open positions (lots/tick are frozen once a perp exists) |
| Oracle (Pyth) | publish prices | be substituted: feed id, receiver owner and `Full` verification are checked on every read |

Trust assumptions:
- Pyth prices are correct.
- The keeper sets a sane σ; σ only moves the outcome model, never a perp price. If σ goes stale, new risk pauses (§4).
- The admin chooses sane risk parameters.

## 2. Authority matrix (checked in code)

| Instruction | Signer / authority check |
|---|---|
| `init_config` | `admin` signer becomes admin (see L9, front-running of a fresh deploy) |
| `set_asset`, `set_keeper`, `pause_market`, `resume_market` | `has_one = admin` on Config |
| `set_sigma`, `init_market`, `close_market`, `roll_protection` | `has_one = keeper` on Config |
| `init_user` | `owner` signer; PDA seeds include the owner key |
| `deposit`, `withdraw`, `place_order(s)`, `cancel_*`, `place_protected`, `set_auto_roll` | `has_one = owner` on the UserAccount |
| `faucet` (devnet feature only) | owner signer; mint authority is the Config PDA |
| `liquidate` | `liquidator.owner == liquidator_owner` signer; target ≠ liquidator |
| `settle_outcome`, `claim`, `crank_funding`, `sweep_fees`, `fund_insurance`, `resolve_bankruptcy`, `cancel_unbacked`, `prune_expired` | permissionless by design; each only moves value according to fixed rules (`cancel_unbacked` only for accounts failing the initial check, `prune_expired` only for expired orders) |

Every instruction that creates an account takes a separate `payer` signer, so a relay can pay rent without gaining authority over the account.

## 3. Account, oracle and arithmetic validation

- **Program accounts** (`Config`, `Market`, `UserAccount`) are loaded through Anchor `AccountLoader`, which checks the owner and the 8-byte discriminator.
  - Config, Vault, Insurance and the mint are PDA-checked with seeds.
  - Markets can only be created by `init_market` (keeper), so any program-owned `Market` is genuine.
  - There is one perp market per asset, recorded in Config.
- **`remaining_accounts`:**
  - Markets are accepted only if program-owned with the Market discriminator, and are matched by key to the legs and perp markets the account actually holds. A missing one fails with `MissingMarginAccount`.
  - Oracles are accepted only if the key equals `Config.assets[a].oracle`.
  - Maker UserAccounts must match the resting order's `user` and be writable.
  - Markets already borrowed by the instruction are skipped, so there is no double borrow.
- **Token accounts:** vault and insurance are PDA-checked. User token accounts are constrained to the configured mint (deposit also to the owner's authority). Transfers out of the vault are signed by the Config PDA.
- **Oracle reads (margin, funding, liquidation):**
  - `Account<PriceUpdateV2>`: owner = Pyth receiver.
  - Feed id must match.
  - `VerificationLevel::Full`.
  - Age ≤ `max_oracle_age_sec`: 360 s for SOL and BTC on devnet since 5 Dec 2026 (was 90 s / 120 s), matched to the sponsored feeds' heartbeat, which slowed to ~4–5 min for SOL. The cost: trades, liquidations and settlement can use a price up to six minutes old. Acceptable on devnet with mock money; on mainnet the price would be a fresh pull update posted in the same transaction, with a bound near 30–60 s.
  - Confidence ≤ 2% of price.
  - Price > 0.
- **Settlement:** same feed, Full, conf and price checks; publish_time ≥ T; flagged `settled_late` beyond T + 120 s. The YES/NO decision compares at full Pyth precision, so a tie at K resolves both YES to 0.
- **Arithmetic:**
  - Release builds keep `overflow-checks = true`.
  - Hot loops in the margin engine use `wrapping_mul` only where the bound is proven in a comment, and those bounds are now enforced by position caps (A1).
  - u128/i128 are used for every notional and scenario sum.
- **Rounding** is always against the account:
  - losses and IM rounded up; credits rounded down;
  - funding and socialized loss: payers round up, receivers down;
  - liquidation transfer price rounded against the target;
  - partial-close cost basis rounded down.
  - Model values are widened by 1e-5 per contract.
  - Fills themselves never round (tick_e6 is a multiple of lots_per_unit).

## 4. Invariants we test

Every step of the randomized test (`tests/fuzz.rs`) checks the invariants below: 12 seeds × 400 random actions by default, and a 40 seeds × 600 steps run on commit `d9fa6e2`. The actions cover orders on 2 perps + 3 outcome markets, cancels, deposits, withdrawals, price random walks, funding, liquidations, and settle + claim. The end-to-end tests (`tests/e2e.rs`) check the conservation invariant (1) after every step as well.

1. **No value created.** The vault always holds at least everything owed: Σ collateral + Σ perp quote (Σ base = 0, so this equals Σ uPnL) − unsettled funding − unsettled socialized loss + Σ outcome escrow + Σ fees. The difference is rounding dust ≥ 0.
2. **Perp positions net to zero** per market, and `open_interest_lots` equals Σ longs.
3. **Outcomes:** YES outstanding = NO outstanding = `open_pairs`. Escrow = pairs × 1 USDC before settlement and = unclaimed winners × 1 USDC after.
4. **Reservations are exact:** `locked_e6` = Σ worst-case cash of the account's resting outcome orders. Open-lot counters equal the resting orders on the books.
5. **Bookkeeping:** books are sorted by price-time; `holders` counts exactly the accounts with a leg on the market; `has_perp` and `leg_count` are exact.
6. **Markets drain:** after settlement and claims, escrow, pairs, holders and both books are zero, and the market can be closed.

Margin-engine properties (`src/math/margin.rs`, `tests/vectors.rs`):
- Unprotected IM is exactly 10% (SOL) / 5% (BTC).
- IM never falls below the protected floor (5% / 2.5%).
- The interval bound is never less conservative than a 2001-point brute force over 400 random portfolios.
- A strike placed between grid points cannot buy unearned credit.
- 504 fair values and 7 margin cases match the independent TypeScript reference (`@abhaya/shared`) within 7.4e-6, and the program is always the more conservative side.

## 5. Findings fixed during the self-audit (commit `5085d45`, tests in `tests/audit.rs` and `tests/e2e.rs`)

| # | Finding | Fix | Test |
|---|---|---|---|
| A1 | Positions could grow past the range where the margin engine is exact. The engine clamps a size of 2^36 perp lots or u32::MAX contracts, so a larger position would be under-margined. The perp cap is unreachable under margin today; the leg cap was reachable. | Order entry refuses any order whose worst case (position + all resting + new) exceeds the caps (`BadQty`) | `a1_position_caps` |
| A2 | `set_asset` could change `lots_per_unit` / `tick_e6` after positions exist, silently re-scaling every open notional | Frozen once the asset's perp market exists | `a2_set_asset_cannot_rescale_live_positions` |
| A3 | Settlement did not apply the confidence check used everywhere else | conf ≤ 2% of price at settlement | `a3_settlement_confidence_check` |
| A4 | Book-full DoS: 64 one-contract orders (64 × $0.01 of reserved cash) could lock a market maker out of a book side | A strictly better order evicts the worst resting order, releasing its owner's reservation (owner passed writable); otherwise `BookFull` | `a4_book_full_eviction` |
| A5 | Bad debt beyond the insurance fund was undefined: left as negative collateral, borne by whoever withdrew last | Waterfall (since v0.4 in `resolve_bankruptcy`): own collateral → insurance → socialized loss to the opposite side of the asset that produced it, through a one-sided per-lot index → `Config.bad_debt_e6`. Covered amount recorded as `debt_e6` | `bad_debt_gap_through_bankruptcy`, `r3_*`, `r5_*` |
| A6 | With a book-capped credit, liquidation could be triggered by pulling bids from a thin outcome book | Maintenance values protection by the model only; initial checks keep min(bid, model) | `protection_opens_and_saves_the_position` |
| A7 | Self-trade cancel freed the taker's leg slot mid-match (found by the fuzz test) | The slot is never freed while in use | `fuzz_invariants` |

The following were found by the **independent review (§8)** and fixed in commit `d9fa6e2` (deployed to devnet in tx `wwGxcfVS…`):

| # | Root cause (one line) | Fix | Test |
|---|---|---|---|
| **C1** critical | Perp order prices had no band around the oracle, and resting orders were margined at the oracle only, so a taker could sell into a bid at u32::MAX ticks and withdraw the vault (PoC: $102k → 0). | Perp orders must lie within ±2× the IM buffer of the oracle (SOL ±5%, BTC ±2.5%). Resting orders the oracle has left behind are cancelled at match time, never filled. Initial margin charges band × resting notional, so a fill at the band edge is pre-funded. | `c1_offmarket_order_cannot_drain_vault`, `c1_stale_out_of_band_order_is_cancelled_not_filled`, `c1_resting_orders_carry_band_charge` |
| **H1** high | Insurance covered the whole account's mark-to-market deficit after a partial liquidation, so a 1-lot self-liquidation bought a free option on the insurance fund (PoC: deposit $80, withdraw $99.63). | Insurance and socialized loss cover a deficit only once the account holds no perp on any asset. Liquidator rewards are paid only from the target's remaining equity. | `h1_partial_liquidation_gets_no_insurance`, `bad_debt_gap_through_bankruptcy` |
| **H2** high | `settle_outcome` accepted any receiver-owned PriceUpdateV2, so someone posting their own Hermes update could pick a favourable tick after T. | Only the asset's configured (sponsored) price account can settle. | `h2_settlement_only_from_configured_price_account` |
| **M2** medium | `roll_protection` let the keeper (who also runs the MM) replace an in-the-money leg with far-OTM protection at near-zero premium. | Same strike only; contracts ≤ the old size; the close must be ≥ 90% of the leg's model value. | `m2_roll_constraints` |
| L-a low | Fill notional cast `as i64` could wrap in theory | `i64::try_from` → `MathOverflow` | covered by existing fill tests |
| L-b low | A Pyth `conf` that didn't convert counted as 0 (passed the check) | An unconvertible conf now counts as infinitely wide (fails) | `oracle` unit tests |

Devnet state after the fix (`scripts/devnet/check_solvency.ts`, run right after the upgrade):
- The vault held exactly what the program owes: 397,947.19 USDC, surplus 0. That equals total deposits minus total withdrawals.
- No account had negative collateral, perps net to zero, and the largest quote was 7,303 USDC (MM inventory).
- **No drain happened before the fix.** The off-band order path was refused on devnet with `BadPrice` (txs in the README).

## 6. Compute headroom

From `cu_report_per_instruction` and `worst_case_compute_units`. All values are well under the 200k per-instruction default, so clients never need a compute-budget instruction.

| Path | CU |
|---|---|
| typical: deposit / place_order (1 fill) / place_protected / withdraw | 11k / 17k / 31k / 26k |
| typical: settle_outcome / claim / crank_funding / close_market / cancel_all | 4.8k / 2.2k / 5.7k / 3.9k / 2.5k |
| roll_protection (devnet, real books) | 11.5k |
| worst case, 8 legs + 2 perps: 5-maker sweep / resting order / withdraw / liquidate | 66k / 74k / 81k / 88k |

## 7. Known limitations (honest list)

- **L1. Makers are not re-margined at fill.**
  - Resting perp orders pass the initial check at their worst side, including a band charge, and must be backed by free cash (R2). They only fill inside the oracle band (C1), and anyone may cancel the orders of an account that fails the initial check (`cancel_unbacked`).
  - Residual: cash backing can still be eroded by realized losses on the other asset or by funding before someone cancels.
  - Outcome makers reserve worst-case cash, so their fills are always funded.
- **L2. Reserved outcome cash is not segregated from perp losses.** Realized perp losses can take collateral below `locked_e6`. A later outcome maker fill is then paid from an under-water account, and the deficit flows into the liquidation / bad-debt waterfall.
- **L3. Funding uses the book mid,** which a thin book lets anyone move. Impact is capped at 500 ppm/hour (0.05%/h).
- **L4. Settlement uses the sponsored price at call time.** `settle_outcome` reads the configured sponsored price account (after H2) when it is called and requires publish_time ≥ T. That account holds only the latest update, so **if settlement is late, the price used is the one at the time of the call, not the price at T.**
  - Normal case: the keeper settles within seconds (devnet lag 2 s, `npm run verify` prints it). A slow settler can still choose among the few sponsored updates published since T (SOL ~32 s, BTC ~65 s cadence).
  - Anything later than T + 120 s is flagged `settled_late` (on the Market account and in the `Settled` event, which since v0.4 also carries `expiry_ts`).
  - Mitigation: redundant settlers. The keeper, a standby keeper and the web app's auto-settle all call the permissionless `settle_outcome` right after T.
  - Ideal fix, deferred: post a Pyth update whose publish_time lies in [T, T + 2 s] (Hermes, prev_publish_time < T ≤ publish_time) and settle from it. That needs a Pyth API key, which we don't have.
- **L5. σ is a keeper parameter,** not an on-chain estimator. If σ is older than 6 h, new model-reliant risk pauses; liquidation keeps the last σ.
- **L6. (fixed in v0.4)** Bankrupt accounts keep their outcome legs, but the covered amount is recorded as `debt_e6`, and claims repay it first (into the fee pool, swept to insurance). Remaining limitation: only claims repay debt. New deposits and perp profits of that account don't.
- **L7. Liquidation is a takeover at the oracle price,** not a sale on the book. It needs a liquidator with margin, and the liquidator chooses the size: there is no "liquidate to health" sizing.
- **L8. Book capacity** is 64 orders per side. Eviction (A4) needs the evicted owner's account in the transaction.
- **L15. Order expiry (v0.5) cleans up lazily.**
  - An expired order can never fill and sets no price: the outcome credit cap (best bid), the funding mid, the post-only cross check and the roll estimate all read the live book. So an expired high bid can't keep other accounts' protection credit up, and a dead quote can't steer funding.
  - It keeps its owner's reservations (open lots, cash backing, outcome escrow) until it is removed: by a taker that passes the owner's account, by the owner (`cancel_order` / `cancel_all`), or by anyone with `prune_expired`. That errs on the safe side for solvency; the cost falls on the owner.
  - A taker that doesn't pass the owner steps past the dead order, so the book can be "crossed with dead orders" (a live order resting beyond an expired one). Book readers should skip orders with `expires_at != 0 && expires_at <= now`.
  - Expiry uses the cluster clock (`Clock::unix_timestamp`), which can differ from wall-clock time by seconds; market makers should keep a margin. `expires_at` is a u32 (year 2106).
  - "Expired never fills" assumes the cluster clock never goes backwards (review 3, I3).
  - A maker that never prunes its dead orders keeps paying cash backing for them; if that makes it fail the initial check, `cancel_unbacked` lets anyone cancel all its orders on that market, live ones included (I1).
  - `cancel_order` by client id prefers a live order over an expired one with the same client id (F2). Order ids wrap after 2^32 − 1 (F1), so an id is unique per market only among orders placed within that span.
  - Rolling the program back to v0.4 while time-in-force orders rest would make them good till cancelled (I4): prune or cancel them first.
- **L16. Wider auto-roll window (v0.5: min(6 h, life/4), was 1 h).** Daily and weekly legs can roll from T − 6 h.
  - The M2 floor (close at ≥ 90% of model) then applies to a leg with more time value left, so the keeper may give up up to 10% of a larger amount. The user's per-roll premium cap still bounds the net cost of every roll.
  - R4a scales with the window: the new expiry must lie beyond the new leg's own window. On its own that didn't bound a chain, because the window depends on the new market's creation time, which the keeper picks (review 3, F3). Since `b4575d9` a leg also rolls only into the same or a slower series cadence, at least one period later, so a daily leg rolls at most once a day.
- **L9. `init_config` can be front-run** on a fresh deployment: the first caller becomes admin. Mitigation on devnet is that Config was initialized in the same session as the deploy. A production fix ties `init_config` to the program's upgrade authority.
- **L10. Single keys:**
  - The upgrade authority, admin and keeper are single devnet keys.
  - The faucet mints unlimited mock USDC (≤ 10k per call); it exists only in builds with the `devnet` feature.
  - USDC is a mock mint.
- **L12. (review M1) The book cap on *initial* outcome credit can be spoofed.**
  - A user can place a high YES bid from another sub-account and cancel it in the same transaction, so the cap effectively becomes "model" for withdrawals and new risk.
  - The haircut and σ accuracy bound what can be extracted.
  - Maintenance and liquidation never use the book (A6), so this cannot cause liquidations.
  - A proper fix uses a size-weighted price for the held quantity, ignoring orders placed in the same slot.
- **L13. (review, operational)**
  - When σ is stale, accounts with a perp and legs can't withdraw until they reduce the perp (`SigmaStale`, by design: "pause new risk").
  - An account exposed to both assets can't be liquidated while either feed is stale.
  - An expired but unsettled leg is valued at its intrinsic value at the current price until someone settles it.
  - Funding's book mid can be nudged with 1-lot orders (capped at 500 ppm/h).
  - Many 1-lot top-of-book orders from distinct sub-accounts can make Limit orders fail (a maker account is missing) or stop IOC orders early.
  - Socialized loss has no per-account cap, so it can cascade into further liquidations.
- **L14. The insurance fund is team-funded with devnet mock USDC** (50,000, tx `C4e3zbf1…`). Mainnet would need a real fund. Until 2 Dec ~23:25 WIB it was empty, so bad debt would have gone straight to step 3 (socialized loss). `fund_insurance` is permissionless.
- **L11. Not covered:** formal verification, economic attack simulation (for example oracle manipulation on mainnet liquidity), and audits of the off-chain keeper, market maker and web relay.

## 8. Independent review

On 2 Dec 2026 a second, independent AI reviewer read the program source cold. It was given the code and INTERFACE.md, not this file or our conclusions. It reviewed commit `5085d45`, wrote LiteSVM proofs of concept in a scratch copy, and reported:

| Finding | Severity | Status |
|---|---|---|
| C1: off-market resting perp order drains the vault | critical (PoC) | **fixed** `d9fa6e2` (§5) |
| H1: insurance pays the deficit of a partially liquidated account | high (PoC) | **fixed** `d9fa6e2` |
| H2: the settler can choose the settlement update | high | **fixed** `d9fa6e2` (residual: L4) |
| M1: the initial-credit book cap can be spoofed | medium | documented (L12) |
| M2: the roll premium cap doesn't bound a keeper-controlled roll | medium | **fixed** `d9fa6e2` |
| fill notional cast; conf conversion | low | **fixed** `d9fa6e2` |
| stale σ blocks withdraw; one stale feed blocks liquidation of dual-asset accounts; expired-unsettled valuation; funding mid nudging; book griefing; uncapped socialized loss; per-market cancel on liquidation | low / info | documented (L3, L13) |

Its "checked and correct" list covered:
- signer and authority checks; PDA and mint validation;
- account aliasing; remaining_accounts filtering;
- oracle validation; escrow algebra; claim/settle idempotence; close-market preconditions;
- rounding direction; funding conservation; overflow settings.

This review is **not a professional audit**. Our thanks to the reviewer: C1 was a vault-draining bug that our own self-audit and a 12-seed fuzz test had missed. The fuzz test generates prices near the oracle, which is exactly the blind spot C1 lived in.

### 8b. Second independent review (3 Dec 2026, v0.3 → fixes in commit `4b53023`)

A second, fresh AI reviewer read the v0.3 diff (`27b24ce..d9fa6e2`) plus the matching engine and liquidation paths cold. It had not seen the first review or this file. It wrote 7 LiteSVM proofs of concept and found no vault-draining bug, but found these economic holes, all now fixed with regression tests in `tests/audit.rs`:

| # | Severity | Root cause (one line) | Fix | Test |
|---|---|---|---|---|
| R2 | high (PoC) | A resting perp order could outlive the margin backing it (backed by outcome-leg credit that expired worthless, or kept on the other perp market through a bailout), and a sibling could fill it: a free option on the insurance fund. | Resting perp orders must be backed by free **cash** at unprotected IM + band; liquidation cancels the target's orders on every perp market; permissionless `cancel_unbacked` for accounts failing the initial check | `r2_liquidation_cancels_orders_on_other_perp`, `r2b_resting_orders_need_cash_and_can_be_cancelled_when_unbacked` |
| R1 | medium (PoC) | Reduce-only fills skipped margin checks, so an under-margined account could dump its position to a sibling at the band edge and leave the hole to insurance. | Below IM, a reduce-only fill must keep E ≥ 0 and not lower E − MM | `r1_reduce_only_band_dump_is_refused` |
| R3 | medium (PoC) | The socialized loss went to whichever market made the account flat, so a 1-lot BTC position could route a SOL bankruptcy onto BTC longs. | `resolve_bankruptcy` routes the loss to each asset in proportion to its recorded liquidation loss | `r3_socialized_loss_routed_to_the_loss_making_asset` |
| R5 | medium (PoC) | The bailout counted unsettled leg value, so legs expiring worthless afterwards left negative collateral that no waterfall step recorded: a hidden shortfall. Our conservation check netted negatives and missed it. | Deficit = cash shortfall; covered amount recorded as `debt_e6` and repaid first from later claims; new harness check `check_no_shortfall` (no netting) | `r5_kept_legs_repay_debt_and_leave_no_hidden_shortfall` |
| R4a | medium (PoC) | The keeper could chain rolls through 1-second-apart expiries and charge the per-roll cap repeatedly. | The new expiry must exceed the new leg's own roll window | `r4a_no_chain_rolls` |
| R4b | medium (PoC) | A roll sold the whole leg but could re-open 1 contract. | Close exactly what is re-opened | `r4b_roll_closes_only_what_it_reopens` |

Documented, not changed:
- A bankrupt account pays the liquidator nothing (rewards only from remaining equity), so the incentive to liquidate deeply bankrupt accounts is the keeper's duty, not profit.
- The socialized loss is applied when `resolve_bankruptcy` runs, so the paying side can exit before that transaction. The keeper resolves immediately after the last liquidation.
- If `floor < buffer` were ever configured, the band could exceed MM (today floor = buffer).

### 8c. Third independent review (3 Dec 2026, v0.4 → v0.5; fixes in commit `b4575d9`)

A third, fresh AI reviewer read the v0.5 diff (`4b53023..78b546b`: order time in force, `prune_expired`, the u32 order id + `expires_at` layout, the index-cursor matcher, live-book pricing, the 6 h roll window) cold, with the code it touches. It wrote 15 LiteSVM tests, including a targeted fuzz with random maker subsets (missing, read-only, writable): 3 modes × 16 seeds × 2,500 steps. That fuzz checks every fill against the pre-transaction book.

It found **no critical or high issue**: no expired order filled or set a price, no reservation leaked, and conservation and no-shortfall held throughout. Its findings, all fixed with tests in `tests/review3.rs` (its PoCs rewritten to assert the fix):

| # | Severity | Root cause (one line) | Fix | Test |
|---|---|---|---|---|
| F3 | medium (PoC), **pre-existing since v0.4**, keeper only | R4a measured the new leg's window from the new market's `created_ts`, which the keeper chooses. Markets listed seconds before each expiry therefore allowed a chain of rolls (PoC: 3 rolls in 6 s, the user paid 120 USDC). | A leg rolls only into the same or a slower series cadence, at least one period of the old series later (hourly 1 h, daily and weekly 24 h, demo 10 min). A daily leg rolls at most once a day. | `f3_keeper_chain_rolls_are_refused` |
| F1 | low (PoC), new in v0.5 | `order_id` became u32 and placement failed after 2^32 resting orders. The single perp market per asset can't be re-created, so its book would be dead for good (≈ 894 SOL of griefing, or years of honest use). | Ids wrap within 1..=u32::MAX; time priority comes from the book position, and lookups are per user | `f1_order_ids_wrap_instead_of_exhausting` |
| F2 | low (PoC) | `cancel_order` by client id cancelled the first match in book order, even an expired duplicate, so a requoting maker's live quote survived its cancel and filled. | A live match is preferred; an expired match is cancelled only if no live one exists | `f2_cancel_by_client_id_prefers_the_live_order` |
| I2 | info | An evicted order that had expired was reported as "evicted" | Reported with reason 3 (expired) | `evict_worst_with_dead_worst_order` |

Documented, not changed (L15, L16):
- **I1.** Unpruned dead orders keep costing their owner. A maker that never prunes can fail the initial check, and then `cancel_unbacked` cancels its live orders too.
- **I3.** "Expired never fills" assumes the cluster clock never goes backwards (documented by `info_clock_regression_would_revive_unpruned_order`).
- **I4.** Downgrading to v0.4 while time-in-force orders rest would make them good till cancelled: prune or cancel them before any rollback.
- **I5.** Clients should pass the owners of all crossing orders rather than guess expiry from wall-clock time.
- **I6.** The 6 h window gives the keeper more timing discretion against the σ-based 90% floor; the per-roll cap still binds each roll.

**Totals across the three AI reviews:** 1 critical, 3 high, 8 medium, 4 low. All are fixed except M1 (documented as L12). None of this is a professional audit, and the number of real findings each fresh pass turned up is itself the argument for one before mainnet.
