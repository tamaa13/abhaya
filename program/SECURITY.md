# Abhaya program: security notes

Status: **hackathon devnet build. Not audited.** This file is the authors' self-review plus one independent review pass. It is not a professional audit. Do not deploy to mainnet or hold real funds with it.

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
| `settle_outcome`, `claim`, `crank_funding`, `sweep_fees`, `fund_insurance` | permissionless by design; each only moves value according to fixed rules |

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
  - Age ≤ `max_oracle_age_sec` (90 s SOL, 120 s BTC on devnet).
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

Every step of the randomized test (`tests/fuzz.rs`) checks the invariants below: 12 seeds × 400 random actions covering orders on 2 perps + 3 outcome markets, cancels, deposits, withdrawals, price random walks, funding, liquidations, and settle + claim. The end-to-end tests (`tests/e2e.rs`) check the conservation invariant (1) after every step as well.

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
| A5 | Bad debt beyond the insurance fund was undefined: left as negative collateral, borne by whoever withdrew last | Waterfall: own collateral → insurance → socialized loss to the opposite side through a one-sided per-lot index → `Config.bad_debt_e6`. Bankrupt accounts pay only the liquidator's half of the fee | `bad_debt_gap_through_bankruptcy` |
| A6 | With a book-capped credit, liquidation could be triggered by pulling bids from a thin outcome book | Maintenance values protection by the model only; initial checks keep min(bid, model) | `protection_opens_and_saves_the_position` |
| A7 | Self-trade cancel freed the taker's leg slot mid-match (found by the fuzz test) | The slot is never freed while in use | `fuzz_invariants` |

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
  - Resting perp orders pass the initial check at their worst side when placed. A fill after a large price move can leave the maker below IM (but it is still subject to liquidation).
  - Outcome makers reserve worst-case cash, so their fills are always funded.
- **L2. Reserved outcome cash is not segregated from perp losses.** Realized perp losses can take collateral below `locked_e6`. A later outcome maker fill is then paid from an under-water account, and the deficit flows into the liquidation / bad-debt waterfall.
- **L3. Funding uses the book mid,** which a thin book lets anyone move. Impact is capped at 500 ppm/hour (0.05%/h).
- **L4. Settlement uses "the first valid update at or after T" that someone submits.**
  - With Pyth sponsored feeds (SOL ~32 s, BTC ~65 s cadence), whoever settles first could choose among the few updates published before it lands.
  - Our keeper settles immediately, and anything later than T + 120 s is flagged `settled_late`.
  - An exact-T proof (posting the Hermes update with prev_publish_time < T ≤ publish_time) needs a Pyth API key we don't have.
- **L5. σ is a keeper parameter,** not an on-chain estimator. If σ is older than 6 h, new model-reliant risk pauses; liquidation keeps the last σ.
- **L6. Bankrupt accounts keep their outcome legs.** If a leg later pays out, the account profits after insurance or the opposite side covered its deficit.
  - Planned fix: a `debt_e6` field set to the covered amount. Claims and settlements credited to the account first repay the insurance fund until it is zero.
  - Not built: it needs token accounts in `claim` / `withdraw`, which changes the interface.
- **L7. Liquidation is a takeover at the oracle price,** not a sale on the book. It needs a liquidator with margin, and the liquidator chooses the size: there is no "liquidate to health" sizing.
- **L8. Book capacity** is 64 orders per side. Eviction (A4) needs the evicted owner's account in the transaction.
- **L9. `init_config` can be front-run** on a fresh deployment: the first caller becomes admin. Mitigation on devnet is that Config was initialized in the same session as the deploy. A production fix ties `init_config` to the program's upgrade authority.
- **L10. Single keys:**
  - The upgrade authority, admin and keeper are single devnet keys.
  - The faucet mints unlimited mock USDC (≤ 10k per call); it exists only in builds with the `devnet` feature.
  - USDC is a mock mint.
- **L11. Not covered:** formal verification, economic attack simulation (for example oracle manipulation on mainnet liquidity), and audits of the off-chain keeper, market maker and web relay.

## 8. Independent review

An independent reviewer read the program source cold (it was given the code and spec, not this file) and reported findings. They are listed below with the action taken.

_(pending; filled in when the review is complete)_
