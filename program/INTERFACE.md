# Abhaya program interface (v0.5.1, 3 Dec 2026)

**v0.5.1 (third review fixes, commit `b4575d9`; no layout, argument, event or error changes):**
- **Order ids wrap** within 1..=u32::MAX instead of failing after 2^32 resting orders. Ids are per-market labels: time priority is the book position, and `cancel_order` by id is per user.
- **`cancel_order(0, client_order_id)`** cancels a live order with that client id before an expired one; an expired match is cancelled only if no live one exists.
- **`roll_protection`: series cadence rule.** The new market's series must have the same or a slower cadence than the old one, and its expiry must be at least one period of the old series later. Periods: hourly 1 h, daily 24 h, weekly 24 h (the Friday daily), demo 10 min. Otherwise `WrongMarket`.
  - Allowed: hourly → next hourly, daily → next daily, daily → Friday weekly, weekly → next daily.
  - Refused: daily → hourly, and anything less than one old period later. This replaces nothing; R4a and M2 still apply.
- An evicted order that had already expired is reported with `OrderCancelled.reason` 3 (expired).

**v0.5 (order time in force, wider roll window; commit `78b546b`; no account size changes, no change to existing instruction arguments):**
- **New `place_orders_with_expiry(orders: Vec<OrderArgs>, expires_at: i64)`**: same accounts and remaining_accounts as `place_orders`.
  - Every order in the batch expires at `expires_at` (unix seconds). The batch is refused with `OrderExpired` if it lands at or after `expires_at` (this also protects IOC orders that land late). `expires_at` must be in `1..=u32::MAX`, otherwise `InvalidParams`.
  - A resting order can fill only while the cluster clock < `expires_at`. Afterwards it is cancelled (reservation released, `OrderCancelled` reason 3) when a taker meets it and passes its owner's UserAccount, or via `prune_expired`. A taker that doesn't pass the owner steps past it.
  - `place_order`, `place_orders` and `OrderArgs` are **unchanged**: their orders are good till cancelled.
- **New `prune_expired`** (permissionless). Accounts: market (mut); remaining_accounts: owners' UserAccounts (writable). It cancels every expired order whose owner is passed and fails with `OrderNotFound` if there is none. Suggested for the keeper on each cycle.
- **`Order` (book entry) layout:** `order_id: u64` became `order_id: u32` + `expires_at: u32` (same 64 bytes; `client_order_id`, `price_ticks`, `qty_lots` unchanged).
  - Old orders read as `expires_at = 0` (good till cancelled) with the same id.
  - TS: `order.orderId` and `order.expiresAt` decode as `number`, not `BN`.
  - With the v0.4 IDL, an expiring order's `orderId` reads as `id + expires_at × 2^32` (price and size stay correct). Switch to the v0.5 IDL before relying on order ids.
- **Live book:** expired orders don't count as best bid/ask for the outcome credit cap, the funding mid or the post-only cross check. UIs should hide orders with `expires_at != 0 && expires_at <= now`.
- **Events:** `OrderCancelled.reason` (new last field): 0 owner, 1 self-trade, 2 out of band, 3 expired, 4 evicted from a full book, 5 forced (liquidation, `cancel_unbacked`), 6 market settled. `OrderPlaced.expires_at` (new last field; 0 = good till cancelled).
- **New error** (appended): `OrderExpired`.
- **Auto-roll window:** `min(6 h, life/4)` before expiry (was `min(1 h, life/4)`). The new market's expiry must exceed the old one by more than the new leg's window, now up to 6 h. Daily → next daily and weekly → next weekly are fine; hourly-lived legs keep life/4.

**v0.4 (second review, commit `4b53023`; no account size changes):**
- **Resting perp orders must be backed by free cash:** (collateral − locked) ≥ Σ resting lots × oracle / lots_per_unit × (range + buffer + band) bps. Outcome-leg credit and unrealized profit don't count. Failure → `InsufficientCollateral`. Market makers: keep that much free USDC per perp quote book.
- **`liquidate`** no longer takes `vault`, `insurance` or `token_program`; `config` is read-only. It cancels the target's resting orders on **every** perp market. If the target has orders on the other perp, pass that Market **writable** in remaining_accounts, otherwise `MissingMarginAccount`. It no longer covers any deficit; it records per-asset liquidation losses (`UserAccount.liq_loss_e6`, `liq_side`).
- **New `resolve_bankruptcy`** (permissionless). Accounts: config, target, sol_perp_market, btc_perp_market (both mut), vault, insurance, token_program.
  - Runs when the target holds no perp position and no resting perp order (`StillHasPositions` otherwise) and cash < locked (`NotBankrupt` otherwise).
  - Waterfall: insurance, then socialized loss per asset weighted by `liq_loss_e6`, then `Config.bad_debt_e6`.
  - The covered amount becomes `UserAccount.debt_e6`. Emits `BankruptcyResolved` (+ `SocializedLoss`).
  - Keeper: call it right after the last liquidation of a bankrupt account.
- **New `cancel_unbacked`** (permissionless). Accounts: config, target (mut), market (mut) + the target's margin context. It cancels the target's resting orders on that market if the target fails the initial check; otherwise `AccountHealthy`.
- **`claim`** repays `debt_e6` first: the repayment goes to the market fee pool (then `sweep_fees` → insurance); emits `DebtRepaid`.
- **Reduce-only perp orders** of an account below IM must keep equity ≥ 0 and must not lower E − MM (no dumping at the band edge). Otherwise `InsufficientMargin`.
- **`roll_protection`:**
  - The new market's expiry must exceed the old one by more than the new leg's roll window (`min(1 h, life/4)`; from v0.5 `min(6 h, life/4)`); otherwise `WrongMarket`.
  - The close sells exactly `contracts`; the rest of the old leg is kept to settle.
- **`Settled`** has a new field `expiry_ts`.
- **New errors** (appended): `StillHasPositions`, `NotBankrupt`, `AccountHealthy`.
- **New UserAccount fields** (from reserved): `debt_e6`, `liq_loss_e6[2]`, `liq_side[2]`.

**v0.3 (security fixes, commit `d9fa6e2`; no account size changes, new fields come from reserved bytes):**
- **Perp price band.** Every perp order must be priced within ±2× the asset's IM buffer of the oracle (SOL ±5%, BTC ±2.5%); otherwise it fails with `BadPrice`. During matching, a resting order outside the band of the current oracle is **cancelled** (`OrderCancelled`), not filled. Pass the oracle in `remaining_accounts` for every perp order.
- **Resting perp orders carry a band charge in initial margin:** IM += band × (open_bid + open_ask lots) × oracle / lots_per_unit. Market makers need that much extra equity for their quotes.
- **`settle_outcome`** must pass the asset's configured price account (`Config.assets[a].oracle`, the sponsored feed). Any other PriceUpdateV2 fails with `BadOracle`.
- **`roll_protection`:** the new market must have the **same strike**; `contracts` ≤ the old size; a non-zero `close_price_ticks` must be ≥ 90% of the leg's model value in held-side terms, else `BadPrice`.
- **Liquidation:**
  - Rewards are paid only out of the target's remaining equity.
  - Insurance and socialized loss cover a deficit only when the target holds no perp on any asset.
  - Bad-debt waterfall: own collateral → insurance → socialized loss (one-sided per-lot index) → `Config.bad_debt_e6`.
- **New fields:**
  - `Market.cum_loss_long`, `Market.cum_loss_short` (i64, 1e-12 USDC per lot);
  - `UserAccount.loss_snap_long[2]`, `UserAccount.loss_snap_short[2]`;
  - `Config.total_socialized_e6`, `Config.bad_debt_e6`.
- **New event** `SocializedLoss{market, bankrupt, paying_side (0 longs / 1 shorts), amount_e6, per_lot_e12, open_interest_lots}`.
- **Equity** also subtracts unsettled socialized loss: |base| × (cum_loss_side − snapshot), rounded up.

**v0.2.1 (additive):** `close_market` can also close an EMPTY unsettled outcome market before T − 300 s (`CLOSE_UNSETTLED_BEFORE_EXPIRY_SEC`), so the keeper can re-centre ladders without rent float. Rent now must go to the keeper. New event `MarketClosed`. No layout change.

**What changed in v0.2 (vs v0.1): auto-roll.**
- `OutcomePosition.locked_qty` is renamed `roll_max_premium_e6`, at the same offset. It is the per-leg opt-in: max net premium per roll in micro-USDC, 0 = off.
- `UserAccount.roll_max_premium_e6` (offset 80) is now `_reserved1`.
- `set_auto_roll(max_premium_e6)` now takes a `market` account. It is per leg, and the leg must hold a position.
- `roll_protection(RollArgs)` is implemented (keeper only). There are new events `ProtectionRolled` and `RollSkipped`, a new error `RollWindow` (appended), and a new constant `ROLL_WINDOW_MAX_SEC`.

**What changed in v0.1 (vs v0):**
- **Replay removed** (Tama's decision, 2 Dec).
  - Removed from Config and args: `ReplayOracle` account, `replay_authority`, `InitConfigArgs.replay_authority`, `AssetParams.replay`.
  - Removed instructions, events, errors and seeds: `init_replay_oracle`, `push_replay_price`, `settle_replay_outcome`, event `ReplayPriceUpdated`, errors `ReplayMismatch` and `ReplayClockBackwards`, seed `replay_oracle`, `Series.REPLAY`.
  - Error codes after `NotImplemented` shifted, so map errors by name from the IDL.
  - Former `replay` bytes are now padding: Market `_pad0`, UserAccount `_pad1` (offset 43).
- **2 assets** (0 SOL, 1 BTC). `UserAccount.perps` is `[PerpPosition; 2]`. UserAccount is now **1_024 bytes**, with legs at offset **192**. Config is `[AssetConfig; 2]`.
- `init_user(sub_id)` no longer takes `replay`.
- **Fees accrue per market.**
  - `Market.fees_e6` is carved out of reserved bytes.
  - `Config.pending_fees_e6` is renamed `total_fees_swept_e6`.
  - `sweep_fees` takes a `market` account.
- `LAYOUT_VERSION` = 2.

**Status:**
- Every instruction is implemented and covered by LiteSVM tests (see the program README).
- **Import:** `program/client` (`@abhaya/program`): IDL, Anchor-generated types, PDA helpers, unit constants. Use with `@anchor-lang/core` 1.2.2. The IDL there is the source of truth.
- **The Book is inside the Market account.** One account per leg in a margin check; one `close_market` reclaims the rent.

Program ID (devnet): `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`

## 1. Units and conventions

| Quantity | Unit | Notes |
|---|---|---|
| USDC amounts | micro-USDC (`_e6`), 6 dp | mock USDC mint on devnet |
| Prices | micro-USD per 1 whole base unit (`_e6`) | Pyth price × 10^expo, rounded down; settlement compares at full Pyth precision |
| Order price | `price_ticks: u64` | `price_e6 = price_ticks × tick_e6` |
| Order size | `qty_lots: u64` (≤ u32::MAX) | perp lots; for outcomes 1 lot = 1 contract |
| Outcome contract | pays 1 USDC = 1_000_000 at settlement | |
| Time | unix seconds (`i64`) | |

| Asset id | Market | tick | lot | `lots_per_unit` | notional per lot per tick |
|---|---|---|---|---|---|
| 0 | SOL-PERP | $0.001 (`tick_e6` 1_000) | 0.001 SOL | 1_000 | 1 micro-USDC (exact) |
| 1 | BTC-PERP | $0.10 (`tick_e6` 100_000) | 0.0001 BTC | 10_000 | 10 micro-USDC (exact) |
| any | outcome | 0.01 USDC (`tick_e6` 10_000), price_ticks 1..=99 | 1 contract | 1 | |

`tick_e6` is always a multiple of `lots_per_unit` (`set_asset` enforces it), so fill notionals are exact integers.

### Outcome semantics (matches @abhaya/shared)

- An outcome market is (asset, side, strike K, expiry T), with side `1 = above` or `2 = below`.
  - "above K": YES pays iff S_T > K.
  - "below K": YES pays iff S_T < K.
  - At S_T == K both YES pay 0.
- There is one merged YES/NO book per market, in YES terms:
  - A **bid** buys YES at p.
  - An **ask** sells YES at p, which is the same as buying NO at 1 − p.
- A position is a signed `qty`: > 0 YES, < 0 NO. Buying YES closes NO first, and vice versa.
- Outcome positions are always fully paid:
  - Opening YES at p costs p; opening NO costs 1 − p; closing pays you.
  - Pairs are minted and burned against `Market.escrow_e6` (1 USDC per pair).
- **Resting outcome orders reserve worst-case cash** in `locked_e6`: bid p·n, ask (1 − p)·n.
  - This holds even if the ask would close a YES you hold.
  - At fill, the actual flow is applied (closing pays you) and the reservation is released.
  - Market makers need free cash for both sides of their quotes.
- Trading stops at T. Anyone can settle after T.

## 2. PDAs

| Account | Seeds | Notes |
|---|---|---|
| Config | `["config"]` | singleton |
| Mock USDC mint | `["usdc_mint"]` | devnet, 6 dp, mint authority = Config |
| Vault (token acct) | `["vault"]` | all user USDC + outcome escrow; authority = Config |
| Insurance (token acct) | `["insurance"]` | insurance fund; authority = Config |
| Market | `["market", asset u8, side u8, strike_e6 u64 LE, expiry_ts i64 LE]` | perp: side 0, strike 0, expiry 0 |
| UserAccount | `["user", owner Pubkey, sub_id u16 LE]` | each sub-account is its own margin account |

**Sub-accounts.**
- A normal user uses `sub_id = 0`. Their perp and protection must be in the same sub-account; that is the product.
- The MM bot spreads its inventory over as many sub-accounts as it needs.

## 3. Accounts (zero-copy, little-endian, offsets include the 8-byte discriminator)

### UserAccount (1_024 bytes, rent ≈ 0.0029 SOL)

| Offset | Field | Type |
|---|---|---|
| 0 | discriminator | [u8; 8] |
| 8 | owner | Pubkey |
| 40 | sub_id | u16 |
| **42** | **has_perp** | u8 (1 iff any perp `base_lots != 0`; for gPA memcmp) |
| 43 | _pad1 | u8 |
| 44 | bump | u8 |
| 45 | leg_count | u8 |
| 46 | _pad0 | [u8; 2] |
| 48 | collateral_e6 | i64 (realized USDC) |
| 56 | locked_e6 | u64 (cash reserved by resting outcome orders) |
| 64 | total_deposited_e6 | u64 |
| 72 | total_withdrawn_e6 | u64 |
| 80 | _reserved1 | [u8; 8] |
| 88 | _reserved0 | [u8; 8] |
| 96 | perps | [PerpPosition; 2], by asset id, 48 bytes each |
| 192 | legs | [OutcomePosition; 8], 96 bytes each, empty slot = market all zeros |
| 960 | _reserved | [u8; 64] |

`PerpPosition` (48 bytes):
- `base_lots: i64`
- `quote_e6: i64`: signed cost basis; entry price = −quote / base
- `funding_snapshot: i64`
- `open_bid_lots: u64`
- `open_ask_lots: u64`
- `realized_pnl_e6: i64`

`OutcomePosition` (96 bytes):
- `market: Pubkey`
- `qty: i64`
- `roll_max_premium_e6: u64`: auto-roll opt-in for this leg, max net premium per roll (0 = off)
- `cost_e6: i64`: net cash paid, for display
- `strike_e6: u64`
- `expiry_ts: i64`
- `open_bid_lots: u64`
- `open_ask_lots: u64`
- `asset: u8`
- `side: u8`
- `_pad: [u8; 6]`

A leg slot is allocated by the first order or fill on a market. It is freed when the position is flat with no resting orders, or by `claim`.

### Market (8_416 bytes = 8 + header 216 + book 8_192, rent ≈ 0.022 SOL)

Header fields, in order:
- u64 / i64: `strike_e6`, `expiry_ts`, `ln_strike_q32`, `tick_e6`, `lots_per_unit`, `next_order_id`, `cum_funding` (1e-12 USDC per lot), `last_funding_ts`, `last_funding_rate_ppm`, `open_interest_lots`, `escrow_e6`, `open_pairs`, `settle_price_e6`, `settle_publish_time`, `created_ts`, `total_volume_lots`
- `holders: u32`, `sigma_override_bps: u32`, `bid_count: u16`, `ask_count: u16`
- u8 flags:
  - `asset`, `side` (0 perp / 1 above / 2 below)
  - `series` (0 perp / 1 hourly / 2 daily / 3 weekly / 4 demo10m)
  - `status` (0 active / 1 paused / 2 settled), `outcome` (0 unset / 1 YES / 2 NO)
  - `_pad0`, `settled_late`, `bump`, `layout_version`, `_pad[3]`
- `fees_e6: u64`, `_reserved: [u8; 56]`

Book:
- `bids: [Order; 64]`: best first, price desc then order_id asc.
- `asks: [Order; 64]`: price asc then order_id asc.
- Only `[..bid_count]` / `[..ask_count]` are live.

`Order` (64 bytes): `user` (UserAccount PDA), `order_id`, `client_order_id`, `price_ticks`, `qty_lots` (remaining).

### Config (1_080 bytes)

- `admin`, `keeper`, `usdc_mint`, `vault`, `insurance`
- `total_fees_swept_e6`, `total_insurance_paid_e6`, `taker_fee_bps`, `liq_fee_bps`, bumps, `layout_version`
- `assets: [AssetConfig; 2]`

`AssetConfig` fields:
- `oracle` (the Pyth PriceUpdateV2 account), `feed_id`, `perp_market`
- `lots_per_unit`, `tick_e6`
- Grid: `grid_mult_e9[13]`, `grid_ln_q32[13]`, `eps_up_ln_q32`, `eps_dn_ln_q32`
- Risk and oracle limits: `sigma_bps`, `range_bps`, `buffer_bps`, `floor_bps`, `haircut_bps`, `strike_eps_bps`, `max_oracle_age_sec`, `funding_cap_ppm`
- `grid_n`, `enabled`, `sigma_updated_ts` (set by `set_asset` / `set_sigma`)

## 4. Margin (DESIGN §4, `src/math/margin.rs` + `src/engine/risk.rs`)

Per asset, for one sub-account:
- **Scenarios:**
  - `grid_n = 13` points over ±`range_bps` (the 7 primaries + midpoints).
  - Plus K(1 ± 0.05%) for each leg strike strictly inside the range.
- **Valuation:**
  - Perp: linear.
  - Each outcome leg: held-side model value, P(S_T > K) = N(d), d = (ln(S/K) − σ²τ/2)/(σ√τ); intrinsic at τ = 0. Widened by ±1e-5 per contract against the account.
  - σ = `sigma_override_bps` if set, else the asset σ.
- **Interval bound** (each component is monotone in S):
  `worst = min over adjacent points of [ min(perp_i, perp_i+1) + (1−h) Σ_legs min(leg_i, leg_i+1) ]`, rounded up once.
- **Requirements:**
  - `IM = buffer + max(worst_loss, floor)`, `MM = ceil(IM/2)`.
  - IM is 0 for an asset with no perp (outcomes are fully paid).
- **Equity:** `E = collateral − locked + Σ perp uPnL at the oracle − unsettled funding + Σ unsettled-leg credit + Σ settled-unclaimed winning legs (1 USDC each)`.
  - Leg credit in **initial** checks = |q| × min(best bid for the held side, model) × (1 − h). Held-side best bid: YES → best YES bid; NO → 1 − best YES ask. This blocks extracting book-vs-model value.
  - Leg credit in **maintenance** (liquidation) = |q| × model × (1 − h), with no book cap. Pulling bids from a thin outcome book can never make a protected account liquidatable.
  - **Why the asymmetry.** Opening risk or withdrawing must not extract more than the book would pay, so initial checks cap credit at the best bid. Liquidation must never hinge on a thin book. Pulling bids is the protection-side version of a wick: an actor who is the only bidder could cancel bids to push protected accounts under MM, then liquidate them for the fee. The protection's payout is fully escrowed, so maintenance values it by the oracle-driven model alone, with the same haircut. Both rules cap credit at 1 USDC × (1 − h) per contract.
  - **σ staleness.** σ comes only from the keeper (`set_sigma`, the vol authority), which stamps `AssetConfig.sigma_updated_ts`. If σ is older than `MAX_SIGMA_AGE_SEC` (6 h), initial checks that rely on the outcome model fail with `SigmaStale`, which pauses new risk on that asset for accounts holding legs. Maintenance and liquidation keep using the last σ, never the book. Reduce-only perp orders and outcome-only accounts are unaffected.
- **Initial check** (place order(s), place_protected, withdraw, liquidator after liquidate):
  - Requires E ≥ IM and collateral − locked ≥ 0.
  - Resting perp orders count at the worst side (base + bids, base − asks).
  - A perp order that only reduces the position (nothing rests) skips the IM check (free cash must still be ≥ 0).
  - A sub-account with no perp exposure only needs free cash ≥ 0.
- **Liquidation:** anyone can liquidate when E < MM (computed without open orders).

| Constant | SOL | BTC |
|---|---|---|
| range_bps | 750 | 375 |
| buffer_bps | 250 | 125 |
| floor_bps | 250 | 125 |
| unprotected IM / max leverage | 10% / 10x | 5% / 20x |
| min IM with protection / max leverage | 5% / 20x | 2.5% / 40x |
| haircut_bps | 1000 | 1000 |
| σ (initial, keeper-updated) | 6000 bps | 4000 bps |
| grid_n, strike_eps_bps | 13, 5 | 13, 5 |
| max_oracle_age_sec (devnet: matched to the sponsored feeds' heartbeat) | 360 | 360 |
| funding_cap_ppm (per hour) | 500 | 500 |
| taker fee (perps) / liq fee | 5 bps / 100 bps | same |

> **max_oracle_age_sec, 5 Dec 2026 (devnet only):** 90 / 120 → **360 / 360** via `set_asset`, every other AssetParams field copied from Config (`scripts/devnet/set_oracle_age.ts`). Pyth's sponsored devnet SOL feed slowed to an update every ~4–5 min (4 updates in 10 min, age up to 301 s, 62% of samples over 90 s; BTC gaps up to 154 s), so the 90 s bound refused most SOL trades; Hermes pushes now need a paid key. The only fields that changed: `max_oracle_age_sec` and `sigma_updated_ts` (stamped by `set_asset`; σ unchanged). Txs: SOL [2Q7zEM1N…](https://explorer.solana.com/tx/2Q7zEM1NYBoPWack14utu6JfQiRcpBkXhkNZMp3NZT6vrRZvmtFJjKFGi9ept4R5HVEsrvuYduureGmbagJ1Zy6a?cluster=devnet), BTC [25em2QrG…](https://explorer.solana.com/tx/25em2QrGEfKERRR7XDCjtMVbw2atxbHgNYWQcnK6oEQp1TgcEKAbRYj1kq8N86EFQ62kL2FYfeQENFYNDthAvoTN?cluster=devnet). A mainnet deployment would post a fresh pull update in the same transaction and keep the bound near 30–60 s.

## 5. Instructions

**Signer rule:** every instruction that creates an account takes a separate **`payer: Signer` (mut)**. The user signs as **`owner`**.

**`remaining_accounts` (any order, duplicates OK).** The program scans them:
1. Program-owned accounts with the Market discriminator → margin snapshots. Pass the Market of every leg plus the perp Market of every asset with a perp position.
2. Accounts whose key == `Config.assets[a].oracle` → oracle for asset a. Pass the Pyth PriceUpdateV2 of every asset the sub-account is exposed to (devnet: SOL `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, BTC `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`).
3. Anything else, such as **maker UserAccounts (writable)**, is used for matching.
   - If a maker is missing, IOC stops matching there and Limit fails with `MakerAccountMissing`.
   - Markets already named in the fixed accounts are skipped if repeated.

| Instruction | Args | Signers | Notes |
|---|---|---|---|
| `init_config` | `{keeper, taker_fee_bps, liq_fee_bps}` | admin, payer | creates Config, mock USDC mint, vault, insurance |
| `set_asset` | asset_id, AssetParams | admin | oracle (validated: PriceUpdateV2 with that feed), risk params; grid built on-chain |
| `set_keeper` | keeper | admin | rotate the keeper (market lifecycle + vol authority) |
| `set_sigma` | asset_id, sigma_bps | keeper | the vol authority; stamps `sigma_updated_ts` |
| `init_market` | `{asset, side, strike_e6, expiry_ts, series, sigma_override_bps}` | keeper, payer | perp: side 0 / strike 0 / expiry 0 / series 0 (one per asset); outcome: expiry > now |
| `close_market` | | keeper | outcome market with `holders == 0`, escrow 0, `open_pairs == 0` and an empty book. Settled markets can close any time; unsettled markets (ladder re-centring) only before T − 300 s. `rent_receiver` must be the keeper. Emits `MarketClosed{settled}` |
| `pause_market` / `resume_market` | | admin | pause only if the oracle is > 30 min stale; resume once it is fresh. Never sets a price |
| `sweep_fees` | | anyone | market `fees_e6` → insurance |
| `fund_insurance` | amount_e6 | funder | |
| `init_user` | sub_id | owner, payer | |
| `faucet` | amount_e6 (≤ 10_000 USDC) | owner, payer | **devnet feature**; mints mock USDC to the owner's ATA (created if needed) |
| `deposit` | amount_e6 | owner | owner's USDC token account → vault |
| `withdraw` | amount_e6 | owner | settles funding; initial check; vault → owner_usdc |
| `place_order` | OrderArgs | owner | |
| `place_orders` | Vec<OrderArgs> (1..=8) | owner | one market, one margin check at the end |
| `cancel_order` | order_id, client_order_id | owner | by order_id, or by client_order_id when order_id == 0; any market status |
| `cancel_all` | | owner | this sub-account's orders on one market |
| `place_protected` | perp OrderArgs, outcome OrderArgs | owner | same asset; outcome order first, then perp; one check; emits `ProtectedOpened` (IM without vs with) |
| `crank_funding` | | anyone | once per hour: rate/h = clamp((mid − oracle)/oracle / 8, ±cap); `oracle` = Config.assets[asset].oracle |
| `liquidate` | max_lots | liquidator owner | target E < MM; cancels the target's orders on that perp; liquidator takes ≤ max_lots at the oracle price (rounded against the target); liq fee: ½ to liquidator, ½ to the fee pool; insurance covers negative equity |
| `settle_outcome` | | anyone | PriceUpdateV2: Full verification, the market's feed, publish_time ≥ T; first valid call settles; `settled_late` if publish_time > T + 120 s; exact strike comparison |
| `claim` | | anyone | releases the user's orders on the settled market, pays 1 USDC per winning contract from escrow, frees the slot |
| `set_auto_roll` | max_premium_e6 (per roll total) | owner | accounts: owner, user, `market` (the leg to roll); 0 = off |
| `roll_protection` | RollArgs | keeper | see §5.1 |
| `read_oracle` | max_age_sec | — | health check |

### 5.1 Auto-roll (`roll_protection`)

Accounts:
- `keeper` (signer), `config`
- `user` (mut; the user does NOT sign, their per-leg opt-in authorizes it)
- `old_market`, `new_market` (mut)
- remaining: oracles + every Market of the account + maker UserAccounts on both books

Rules:
1. The new market has the same asset and side, a later expiry, and both markets are active.
2. The roll happens only inside the window `[T_old − min(6 h, life/4), T_old)` (v0.5; it was 1 h), where life = T_old − created_ts. Otherwise it fails with `RollWindow`.
3. The leg on the old market must hold a position with `roll_max_premium_e6 > 0`. Otherwise it fails with `RollNotAllowed`; this includes a position the user already closed.
4. `RollArgs` prices are in YES ticks. The order sides follow the held side:

   | Held side | Close (IOC, reduce-only, the full old size) | Open (IOC) |
   |---|---|---|
   | YES | sell at ≥ `close_price_ticks` | buy at ≤ `open_price_ticks` |
   | NO | buy YES at ≤ `close_price_ticks` | sell YES at ≥ `open_price_ticks` |

   - `close_price_ticks = 0` skips the close: the old leg settles normally.
   - `contracts = 0` opens the old size.
5. The premium is estimated read-only from both books: premium = opening cost − closing proceeds. The transaction then **succeeds without trading** and emits `RollSkipped{reason, est_premium_e6, max_premium_e6}` when:
   - the premium exceeds the cap (reason 1);
   - the open cannot fill completely at the limit (reason 2);
   - free cash would go negative (reason 3).

   The UI should warn on this event.
6. Otherwise the roll executes:
   - Both orders go through the normal matching engine.
   - The open must fill completely, and the actual premium must be ≤ the cap.
   - The opt-in moves to the new leg.
   - Free cash must be ≥ 0, and a perp account must still have E ≥ MM (a roll never makes an account liquidatable).
   - Emits `ProtectionRolled{closed_contracts, opened_contracts, premium_e6}`.
   - About 23k CU.

`OrderArgs`:
- `side: u8`: 0 bid, 1 ask
- `price_ticks: u64`
- `qty_lots: u64`
- `order_type: u8`: 0 Limit, 1 IOC, 2 PostOnly
- `client_order_id: u64`
- `reduce_only: bool`: IOC only; clamps qty to the position

Matching:
- Price-time priority, partial fills.
- PostOnly that would cross is rejected.
- Self-trade cancels the resting order.
- Taker fee on perps only (`taker_fee_bps`, rounded up).
- Makers are not margin-checked at fill: perp orders were checked at their worst side when placed, and outcome orders reserved cash.

## 6. Events

- Trading:
  - `OrderPlaced`
  - `OrderCancelled`
  - `Fill`: market, maker, taker, maker_order_id, maker_client_order_id, price_ticks, qty_lots, taker_side, taker_fee_e6
- Funds: `Deposited`, `Withdrawn`
- Perp lifecycle:
  - `FundingUpdated`
  - `Liquidated`: user, liquidator, asset, lots, price_e6, equity_before_e6, mm_e6, insurance_used_e6
- Outcome lifecycle:
  - `Settled`: market, price_e6, publish_time, outcome, late
  - `Claimed`
- Protection: `ProtectedOpened`: user, perp_market, outcome_market, perp_lots, contracts, im_without_e6, im_with_e6
- Markets: `MarketClosed`: market, keeper, settled, rent_lamports
- Auto-roll: `ProtectionRolled`: user, old_market, new_market, closed_contracts, opened_contracts, premium_e6; `RollSkipped`: user, old_market, new_market, reason (1 cap / 2 liquidity / 3 cash), est_premium_e6, max_premium_e6
- Health check: `OracleRead`

## 7. Rent (devnet, measured 2 Dec 2026)

| Account | Bytes | Rent |
|---|---|---|
| UserAccount | 1_024 | ~0.0029 SOL |
| Market | 8_416 | ~0.022 SOL (reclaimed by `close_market`) |
