# Localnet run 1: bots × real program, 2 Dec 2026

**Setup:**
- **Program:** ab-program commit `e364745` (INTERFACE v0.1), `abhaya.so` sha256 `89cfbf713cc9686b58d08748735ba4154e67ded51f0d678fe1e1065502648e4f`.
- **Validator:** `solana-test-validator` 4.1.2 (Agave), via `scripts/localnet/start-validator.sh`.
- **Bots:** branch `bots` at the commits listed below, `ENGINE=anchor`.

**Oracles are synthetic on localnet (disclosed).**
- The Pyth accounts are the real devnet sponsored-feed bytes, with only the price and publish_time patched (`scripts/localnet/oracle-accounts.ts`).
- Values: SOL 72.1352454, BTC 59587.61065062, publish_time 1796223000 (2026-12-02 14:50:00 UTC).
- Nothing updates accounts on a local validator, and fresh signed Pyth updates need a key.

**Not publicly verifiable.** Localnet signatures live only in the local ledger, which is discarded. The proof is the reproducible scripts plus these logs; devnet runs will carry explorer links.

## Steps and results (UTC)

| Time | Step | Result |
|---|---|---|
| 14:35 | `bootstrap.ts` | init_config (keeper = `FgUUbM…`), set_asset SOL/BTC (accepted the synthetic PriceUpdateV2), SOL-PERP + BTC-PERP |
| 14:35 | `pnpm keeper` (DEMO_MODE=1) | listed **60** outcome markets in **15** txs (expiries 14:40, 14:50, 15:00, 16:00, Thu 08:00, Fri 08:00) |
| 14:36–14:39 | `pnpm mm` | created and funded **62** sub-accounts (`init_user` + devnet `faucet` + `deposit`), then quoted every book PostOnly; **157 ticks, 0 errors** |
| 14:40:0x | `trade` (user `7KVHiq…`) | **place_protected**: 50 YES "SOL below 70" (daily) @ 0.18 + 5 SOL long @ 72.172 in one tx |
| 14:40:2x | `trade` | **place_protected**: 10 YES "SOL below 72.2" (14:50 demo) @ 0.99 + 1 SOL long @ 72.175 |
| 14:40:32 | keeper | settled the 14:40 expiry with `late = true` (publish_time 600 s after T): SOL `51R6Cr…`, BTC `3kBR8u…` |
| 14:40:40 | keeper | closed the 10 settled markets (holders 0, empty books: the MM pulls quotes 30 s before expiry) |
| 14:50:08 | keeper | settled the 14:50 expiry **on time** (delay 0, `late = false`): SOL `2y9Q4G…`, BTC `22wRck…` |
| 14:50:17 | keeper | claimed **2** holders, closed **10** markets |
| after | user account | collateral **980.883482 → 990.883482 USDC** (+10.000000: 10 winning contracts × 1 USDC); the 14:50 leg slot freed |

### place_protected events

Trade 1 (`5N2T78jA…`, 29,736 CU):

```
Fill  outcome FWu9pW… maker GBkHjP… price_ticks 18 qty 50, taker_fee 0
Fill  SOL-PERP 4ViMxY… maker BAhnD7… price_ticks 72172 qty_lots 5000, taker_fee_e6 180430
ProtectedOpened perp_lots 5000 contracts 50  im_without_e6 36067623  im_with_e6 18033812
```

**The protection halved the initial margin: 36.07 → 18.03 USDC, 10x → 20x.**

Trade 2 (`5Rec48HU…`, 33,217 CU): `ProtectedOpened im_without_e6 43281148 im_with_e6 21640574`.

### One expected failure on the way

The second trade first failed with `MissingMarginAccount`. My test script hadn't passed the market of the user's existing leg. That is the program correctly enforcing INTERFACE §5; the script was fixed. The adapter (`src/chain/anchor.ts`, `marginAccounts`) always passes leg markets and oracles.

## Reproduce

See the "Localnet end-to-end" section in `bots/README.md`.
