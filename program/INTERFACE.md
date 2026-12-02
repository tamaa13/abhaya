# Abhaya program interface (v0, 2 Dec 2026)

Status: interface-first. All account layouts and instruction signatures are in the IDL now; handlers that return `NotImplemented` (error 6000) are being filled in behind the same interface.
- **Import:** `program/client` (`@abhaya/program`): IDL, Anchor-generated types, PDA helpers, unit constants. Use with `@anchor-lang/core` 1.2.2.
- The IDL (`program/client/src/idl/abhaya.json`) is the source of truth. Changes after v0 are announced through the PM; layout changes bump `LAYOUT_VERSION`.
- **Implemented now:** `init_config`, `set_asset`, `set_sigma`, `init_market`, `close_market`, `init_user`, `faucet` (devnet), `deposit`, `set_auto_roll`, `sweep_fees`, `fund_insurance`, `init_replay_oracle`, `push_replay_price`, `read_oracle`.
- **Stubbed, coming next:** `withdraw`, `place_order(s)`, `cancel_order`, `cancel_all`, `place_protected`, `settle_outcome`, `settle_replay_outcome`, `claim`, `crank_funding`, `liquidate`, `pause_market`, `resume_market`, `roll_protection`.
- **The Book is inside the Market account.** Each market has exactly one book, so merging them means one account per leg in a margin check and one `close_market` to reclaim rent.

Program ID (devnet): `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`

## 1. Units and conventions

| Quantity | Unit | Notes |
|---|---|---|
| USDC amounts | micro-USDC (`_e6`), 6 dp | mock USDC mint on devnet |
| Prices | micro-USD per 1 whole base unit (`_e6`) | Pyth i64 × 10^expo converted exactly where needed |
| Order price | `price_ticks: u64` | `price_e6 = price_ticks × tick_e6` |
| Order size | `qty_lots: u64` | perp lots; for outcomes 1 lot = 1 contract |
| Outcome contract | pays 1 USDC = 1_000_000 at settlement | |
| Time | unix seconds (`i64`) | replay markets use the ReplayOracle clock |

### Per-asset market constants (proposal)

| Asset id | Market | tick | lot | `lots_per_unit` | notional per lot per tick |
|---|---|---|---|---|---|
| 0 | SOL-PERP | $0.001 (`tick_e6` 1_000) | 0.001 SOL | 1_000 | 1 micro-USDC (exact) |
| 1 | BTC-PERP | $0.10 (`tick_e6` 100_000) | 0.0001 BTC | 10_000 | 10 micro-USDC (exact) |
| 2 | SOL-PERP replay | as SOL | as SOL | | |
| 3 | BTC-PERP replay | as BTC | as BTC | | |
| any | outcome | 0.01 USDC (`tick_e6` 10_000), price_ticks 1..=99 | 1 contract | 1 | |

`tick_e6` is always a multiple of `lots_per_unit`, so fill notionals are exact integers and fills never round.

### Outcome semantics (matches @abhaya/shared)

- Each outcome market is (asset, side, strike K, expiry T), with side `1 = above` or `2 = below`.
  - "above K": YES pays iff S_T > K.
  - "below K": YES pays iff S_T < K.
  - At S_T == K both YES pay 0 and both NO pay 1.
- There is one merged YES/NO book per market, priced in YES terms:
  - A **bid** buys YES at p.
  - An **ask** sells YES at p, which is the same as buying NO at 1 − p.
  - A user's position is a signed `qty`: > 0 means YES contracts, < 0 means NO contracts.
- Outcome positions are always fully paid (no leverage on outcomes):
  - Opening YES at p costs p; opening NO costs 1 − p.
  - Pairs are minted and burned against the market escrow (1 USDC per pair).
- Resting outcome orders lock what they need:
  - the position, for the part of the order that closes an existing position;
  - cash (`locked_e6`), for the part that opens a new position.

## 2. PDAs

| Account | Seeds | Notes |
|---|---|---|
| Config | `["config"]` | singleton |
| Mock USDC mint | `["usdc_mint"]` | devnet only, 6 dp, mint authority = Config |
| Vault (token acct) | `["vault"]` | all user USDC + outcome escrow; authority = Config |
| Insurance (token acct) | `["insurance"]` | insurance fund; authority = Config |
| Market | `["market", asset u8, side u8, strike_e6 u64 LE, expiry_ts i64 LE]` | perp: side 0, strike 0, expiry 0 |
| UserAccount | `["user", owner Pubkey, sub_id u16 LE]` | each sub-account is its own margin account |
| ReplayOracle | `["replay_oracle"]` | prices + replay clock for replay assets |

**Sub-accounts.**
- A normal user uses `sub_id = 0`. Their perp and protection must be in the same sub-account; that is the product.
- The MM bot spreads its outcome inventory over as many sub-accounts as it needs.
- A sub-account is either live or replay (`replay` flag, fixed at init). It can only trade markets with the same flag.

## 3. Accounts (zero-copy, little-endian, offsets include the 8-byte discriminator)

### UserAccount (1_120 bytes)

Fields at fixed offsets, for `getProgramAccounts` memcmp filters:

| Offset | Field | Type |
|---|---|---|
| 0 | discriminator | [u8; 8] |
| 8 | owner | Pubkey |
| 40 | sub_id | u16 |
| **42** | **has_perp** | u8 (1 iff any perp `base_lots != 0`) |
| 43 | replay | u8 |
| 44 | bump | u8 |
| 45 | leg_count | u8 |
| 46 | _pad | [u8; 2] |
| 48 | collateral_e6 | i64 (realized USDC; may go < 0 only inside liquidation) |
| 56 | locked_e6 | u64 (cash reserved by resting outcome orders) |
| 64 | total_deposited_e6 | u64 |
| 72 | total_withdrawn_e6 | u64 |
| 80 | roll_max_premium_e6 | u64 (0 = auto-roll off) |
| 88 | _reserved | [u8; 8] |
| 96 | perps | [PerpPosition; 4], indexed by asset id, 48 bytes each |
| 288 | legs | [OutcomePosition; 8], 96 bytes each, unused slots zeroed |
| 1056 | _reserved | [u8; 64] |

`PerpPosition` (48 bytes):
- `base_lots: i64` (signed)
- `quote_e6: i64`: signed cost basis, −Σ fills; `entry = −quote / base`
- `funding_snapshot: i64`: Market.cum_funding at the last settle
- `open_bid_lots: u64`
- `open_ask_lots: u64`
- `realized_pnl_e6: i64`

`OutcomePosition` (96 bytes):
- `market: Pubkey`
- `qty: i64` (+YES / −NO)
- `locked_qty: u64`: contracts of the held side reserved by resting closing orders
- `cost_e6: i64`: net cash paid, for PnL display
- `strike_e6: u64`
- `expiry_ts: i64`
- `open_bid_lots: u64`
- `open_ask_lots: u64`
- `asset: u8`
- `side: u8`
- `_pad: [u8; 6]`

### Market (header 216 bytes + book 8_192 bytes = 8_416 bytes with discriminator, rent ≈ 0.022 SOL on devnet)

Header fields (exact offsets will be in the IDL):
- Market definition:
  - `strike_e6`, `expiry_ts`, `ln_strike_q32`, `tick_e6`, `lots_per_unit`, `next_order_id`
- Perp state:
  - `cum_funding` (i64, 1e-12 USDC per lot), `last_funding_ts`
  - `last_funding_rate_ppm` (per hour), `open_interest_lots`
- Outcome state:
  - `escrow_e6`, `open_pairs`, `settle_price_e6`, `settle_publish_time`
  - `holders` (u32: user accounts with a leg here)
- Overrides and counts:
  - `sigma_override_bps` (u32, 0 = use asset σ), `bid_count`, `ask_count`
- Flags (u8 each):
  - `asset`, `side` (0 perp, 1 above, 2 below)
  - `series` (0 perp, 1 hourly, 2 daily, 3 weekly, 4 demo10m, 5 replay)
  - `status` (0 active, 1 paused, 2 settled), `outcome` (0 unset, 1 YES won, 2 NO won)
  - `replay`, `settled_late`, `bump`

Book: `bids: [Order; 64]` (best first: price desc, then order_id asc) and `asks: [Order; 64]` (price asc, then order_id asc). Only the first `bid_count` / `ask_count` entries are live.

`Order` (64 bytes):
- `user: Pubkey`: the UserAccount PDA, not the wallet
- `order_id: u64`
- `client_order_id: u64`
- `price_ticks: u64`
- `qty_lots: u64`: remaining

### Config

Contents:
- Roles: `admin`, `keeper`, `replay_authority`
- Token accounts: `usdc_mint`, `vault`, `insurance`
- Fees: `taker_fee_bps` (perp, proposal 5), `liq_fee_bps` (proposal 100: half to the liquidator, half to insurance), `pending_fees_e6`
- `assets: [AssetConfig; 4]`

`AssetConfig` fields:
- `oracle: Pubkey`
  - Live assets: the Pyth `PriceUpdateV2` account (devnet sponsored feed).
  - Replay assets: the ReplayOracle.
- `feed_id: [u8; 32]`, `perp_market`
- Volatility and risk ranges: `sigma_bps`, `range_bps`
- Margin: `buffer_bps`, `floor_bps`, `haircut_bps`, `strike_eps_bps`
- Oracle and funding limits: `max_oracle_age_sec`, `funding_cap_ppm_per_hour`
- Lots, grid and flags: `lots_per_unit`, `tick_e6`, `grid_n`, `grid_mult_e9[13]`, `grid_ln_q32[13]`, `replay`, `enabled`

### ReplayOracle

Fields: `replay_ts` (replay clock), `prices_e6[4]`, `conf_e6[4]`, `source_publish_ts[4]` (the original historical minute), `source_hash` (sha256 of the candle file), `speed` (replay seconds per real second, informational).
- Written only by `replay_authority`.
- Only markets/assets with `replay = 1` read it.

## 4. Margin (DESIGN §4, as implemented in `src/math/margin.rs`)

Per asset, for one sub-account:
- **Scenarios:**
  - Grid of `grid_n = 13` price points over ±`range_bps` (the 7 primary points plus midpoints).
  - Plus K(1 − δ) and K(1 + δ) for each leg strike inside the range, with δ = `strike_eps_bps` = 5.
- **Valuation at each point:**
  - Perp: linear PnL.
  - Each outcome leg: model value of the held side; P(S_T > K) = N(d), d = (ln(S/K) − σ²τ/2)/(σ√τ); intrinsic at τ = 0.
  - Values are widened by ±1e-5 per contract against the account.
- **Worst case, interval bound** (each component is monotone in S):
  `worst = min over adjacent points of [ min(perp_i, perp_i+1) + (1−h) Σ_legs min(leg_i, leg_i+1) ]`
- **Requirements:**
  - `IM = buffer + max(worst_loss, floor)`
  - `MM = ceil(IM / 2)`
  - An asset with no perp has IM 0, because outcomes are fully paid.
- **Equity:** `E = collateral − locked + Σ perp uPnL (at oracle) + Σ leg credit`, where leg credit = |q| × min(best bid for the held side, model) × (1 − h).
  - Funding is settled into collateral whenever the account is touched.
- **Initial check** (place order, withdraw):
  - Requirement: `E ≥ IM`.
  - Open perp orders count at their worst side: IM is evaluated at `base + open_bids` and `base − open_asks`, and the larger is used.
- **Liquidation:** permissionless when `E < MM`.

| Constant | SOL | BTC |
|---|---|---|
| range_bps | 750 | 375 |
| buffer_bps | 250 | 125 |
| floor_bps | 250 | 125 |
| unprotected IM | 10% (10x) | 5% (20x) |
| min IM with protection | 5% (20x) | 2.5% (40x) |
| haircut_bps | 1000 | 1000 |
| σ (initial, keeper-updated) | 6000 bps | 4000 bps |
| grid_n | 13 | 13 |
| strike_eps_bps | 5 | 5 |
| model error widening | 1e-5 per contract | same |

All of these numbers are verified in `src/math/margin.rs` tests (10x / 20x exact, floor holds, grid-gaming case blocked, bound ≥ 2001-point brute force on 400 random portfolios).

## 5. Instructions

Signer rule (from ab-web): every instruction that creates an account or needs rent/fees takes a separate **`payer: Signer` (mut)**. The user signs as **`owner: Signer`**. Email/Privy users therefore never need SOL; the server relay co-signs as payer.

`remaining_accounts` for margin: pass the Market account of every leg the sub-account holds, plus the perp Markets it has positions/orders in (any order). The program finds them by key and fails with `MissingMarginAccount` if one is missing. For order matching, also pass the UserAccounts of the makers you expect to cross; matching stops with `MakerAccountMissing` if one is absent (IOC remainder is cancelled; Limit fails).

| Instruction | Args | Signers | Notes |
|---|---|---|---|
| `init_config` | fees, roles | admin, payer | creates Config, mock USDC mint (devnet), vault, insurance |
| `set_asset` | asset_id, AssetParams | admin | oracle, feed id, risk params; grid built on-chain |
| `set_sigma` | asset_id, sigma_bps | keeper | σ updater |
| `init_market` | asset, side, strike_e6, expiry_ts, series, sigma_override_bps | keeper, payer | PDA as above; perp: side 0/strike 0/expiry 0 |
| `close_market` | | keeper | settled outcome market with `holders == 0`; rent → keeper |
| `pause_market` / `resume_market` | | admin | pause only allowed if the oracle is stale > 30 min |
| `init_user` | sub_id, replay | owner, payer | |
| `faucet` | amount_e6 (≤ 10_000 USDC) | owner, payer | **devnet build only** (`--features devnet`); mints mock USDC to owner's ATA (created if needed, payer pays) |
| `deposit` | amount_e6 | owner | from owner's USDC ATA to vault |
| `withdraw` | amount_e6 | owner | margin check; vault → owner's ATA |
| `place_order` | OrderArgs | owner | see below |
| `place_orders` | market, Vec<OrderArgs> (≤ 8) | owner | batch for the MM, one margin check at the end |
| `cancel_order` | order_id or client_order_id | owner | |
| `cancel_all` | | owner | all of this sub-account's orders on one market |
| `place_protected` | perp OrderArgs, outcome OrderArgs | owner | outcome leg first, then perp, one margin check; emits `ProtectedOpened` |
| `crank_funding` | | anyone | once per hour per perp market |
| `liquidate` | max_lots | anyone (liquidator owner) | target E < MM; cancels target's perp orders; liquidator takes the perp at the oracle price ± liq fee; insurance covers negative equity |
| `settle_outcome` | | anyone | live: `PriceUpdateV2` with Full verification, matching feed, first `publish_time ≥ T`; `settled_late = 1` + event if publish_time > T + 120 s. replay: ReplayOracle with replay_ts ≥ T. Never an admin-entered price |
| `claim` | | anyone (crank) | pays a settled leg into the user's collateral, releases their resting orders on that market, frees the leg slot |
| `set_auto_roll` | max_premium_e6 | owner | 0 = off (stretch goal) |
| `roll_protection` | | keeper | close expiring leg, buy next expiry within max premium (stretch goal) |
| `init_replay_oracle` / `push_replay_price` | prices, replay_ts, source_hash | replay_authority | replay only |
| `read_oracle` | max_age_sec | — | spike; stays as a health check |

`OrderArgs`:
- `side: u8`: 0 bid/buy, 1 ask/sell
- `price_ticks: u64`
- `qty_lots: u64`
- `order_type: u8`: 0 Limit, 1 IOC, 2 PostOnly
- `client_order_id: u64`
- `reduce_only: u8`

Matching:
- Price-time priority, partial fills.
- PostOnly that would cross is rejected (not repriced).
- Self-trade: the resting order is cancelled.
- Maker fee 0, taker fee `taker_fee_bps` on perps, 0 on outcomes (proposal).

## 6. Events (Anchor `emit!`)

- Trading:
  - `OrderPlaced`: market, user, order_id, client_order_id, side, price_ticks, qty_lots
  - `OrderCancelled`
  - `Fill`: market, maker, taker, maker_order_id, price_ticks, qty_lots, taker_side, taker_fee_e6
- Funds: `Deposit`, `Withdraw`
- Perp lifecycle:
  - `FundingUpdated`: market, rate_ppm, cum_funding, oracle_e6, mid_e6
  - `Liquidated`: user, liquidator, asset, lots, price_e6, equity_before_e6, mm_e6, insurance_used_e6
- Outcome lifecycle:
  - `Settled`: market, price_e6, publish_time, outcome, late
  - `Claimed`: market, user, payout_e6
- Protection: `ProtectedOpened`: user, perp_market, outcome_market, perp lots, contracts, IM without vs with protection

## 7. Rent (devnet, measured 2 Dec 2026)

| Account | Bytes | Rent |
|---|---|---|
| UserAccount | 1_120 | ~0.0032 SOL |
| Market | 8_416 | ~0.022 SOL |

Market rent is reclaimed by `close_market`.
