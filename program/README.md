# Abhaya program

Solana program (Anchor) for Abhaya: perps and outcome contracts in one margin account.
Status: **building**. Interface: [`INTERFACE.md`](INTERFACE.md) (v0.1). On devnet only the Day-1 spike build (`read_oracle`) is deployed so far.

- Devnet program ID: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`
  ([deploy tx](https://explorer.solana.com/tx/3aq7L8ekX5zNgibw3mzkXATX9AaUc9M4mgPj6rB6cu9aANauMAHrwUd9AzQZLrxxkHZraZt6UtcNUJU4ebYA3pd9?cluster=devnet))

## Toolchain (exact versions)

| Tool | Version | Installed with |
|---|---|---|
| Anchor CLI | 1.2.2 | `avm` 1.2.2 (`cargo install --git https://github.com/otter-sec/anchor --tag v1.2.2 avm`) |
| Agave / Solana CLI | 4.1.2 (`src:182084b8`) | official installer from release.anza.xyz, then `avm use 1.2.2` (the version Anchor 1.2.2 docs list as tested) |
| cargo-build-sbf / platform-tools | 4.1.0 / v1.54 | ships with Agave 4.1.2 |
| Rust (program) | 1.89.0 | pinned by `rust-toolchain.toml` (rustup) |
| anchor-lang | 1.2.2 | `Cargo.toml` |
| pyth-solana-receiver-sdk | 2.0.0 | `Cargo.toml` (requires anchor-lang ^1.0.2) |
| LiteSVM (tests) | 0.15.0 | `Cargo.toml` dev-dependency |

Build with the toolchain pinned by path (another process switching the shared Agave symlink cannot change it):

```sh
source scripts/env.sh
anchor build                       # program + IDL (target/idl/abhaya.json)
cargo test -p abhaya --lib         # margin math unit + property tests
cargo build-sbf --features bench && cargo test -p abhaya --features bench --test spike -- --nocapture
```

## Day-1 spike results (2 Dec 2026)

### a) Pyth pull oracle on devnet: works, no API key needed for live prices

- Pyth keeps **sponsored** `PriceUpdateV2` accounts updated on devnet (owner: receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, `Full` verification):
  - SOL/USD `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`: new update every ~32 s
  - BTC/USD `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`: new update every ~65 s
  - Cadence measured by polling both accounts for 5 minutes on 2 Dec 2026.
- `read_oracle` reads both feeds inside an instruction (feed id, Full verification, max age) and logs price, conf and publish_time:
  - Devnet: [tx 2cPKRgZd…](https://explorer.solana.com/tx/2cPKRgZdBbUUL2xPdfLJFc1gBVHzKPbhys2zaLUm2VSnECJbUwEhRwfTr5yZVSB7DEVuhPaewLsJekTyG8pab4CW?cluster=devnet), 7,704 CU. SOL $72.09 (35 s old), BTC $59,551 (60 s old).
  - Code: `programs/abhaya/src/instructions/read_oracle.rs`.
  - LiteSVM test with account bytes captured from devnet (`tests/fixtures/`): stale price, wrong feed and spoofed owner are all rejected (`tests/spike.rs`).
- Hermes and Benchmarks have required an API key since the Pyth Core upgrade (26 Aug 2026); calls without a key return HTTP 401. Our own (non-sponsored) updates therefore need a key.

### b) Settlement at an exact timestamp

- **Live markets:** settle with the first Full-verified sponsored update with `publish_time >= T`. The heartbeat means this lands up to ~32 s (SOL) / ~65 s (BTC) after T. This lag is disclosed. An exact-T path (post Hermes `/v2/updates/price/T`, check `prev_publish_time < T <= publish_time`) needs a Pyth API key.
- **10 Oct 2025 replay cannot be verified on-chain.** The Pyth receiver's Wormhole guardian sets were re-created on 26 Aug 2026, on devnet and mainnet alike: set 0 was created 26 Aug 2026 and expired 5 Sep 2026, and set 1 is the only active set. Updates signed in Oct 2025 can never pass verification again. The replay feature was then **removed from scope** (product decision, 2 Dec 2026); the program has no replay oracle and no admin-entered prices.

### c) Compute units of the margin math

Per margin check for one asset with up to 8 outcome legs + 1 perp, measured in LiteSVM (`cu_bench_margin`). "Engine CU" excludes setup that production stores in accounts (scenario grid, ln K):

| Engine | Legs | Grid | Scenario points | Engine CU |
|---|---|---|---|---|
| fixed-point (Q32.32 + CDF table) | 0 | 7 | 7 | 4,906 |
| fixed-point | 1 | 7 | 9 | 6,791 |
| fixed-point | 4 | 7 | 15 | 15,743 |
| fixed-point | 8 | 7 | 23 | **33,531** |
| fixed-point | 8 | 13 | 29 | 40,106 |
| fixed-point | 8 | 25 | 41 | 53,257 |
| f64 (soft-float, `libm`) | 1 | 7 | 7 | 168,265 |
| f64 | 8 | 7 | 7 | 1,193,188 |
| f64 | 8 | 13 | 13 | > 1,400,000 (fails) |

The fixed-point engine is used; f64 does not fit.

## Margin rules that matter (with rationale)

- **Protection lowers margin.** IM comes from a scenario grid: 13 points over ±7.5% for SOL and ±3.75% for BTC, plus the points K(1 ± 0.05%) around each held strike. Outcome legs are revalued at every point with the digital model N(±d). The worst case uses an interval bound, so a strike placed between grid points cannot buy unearned credit. Unprotected leverage is exactly 10x SOL / 20x BTC; with protection the floor allows up to 20x / 40x (`src/math/margin.rs`, tests in the same file).
- **Initial vs maintenance credit.** Initial checks (open, increase, withdraw) credit outcomes at min(best bid, model) × (1 − haircut), so nobody can extract book-vs-model value. Maintenance and liquidation credit them at model × (1 − haircut). Liquidation must never hinge on a thin book: pulling bids is the protection-side version of a wick, and the payout is fully escrowed. Test: `tests/e2e.rs::protection_opens_and_saves_the_position`. The MM pulls every bid, the account stays non-liquidatable, and the old book-capped rule would have liquidated it (E 34.46 < MM 51.22 USDC).
- **Stale σ pauses new risk, not liquidation.** σ comes only from the keeper's `set_sigma`. If it is older than 6 h, new model-reliant risk fails with `SigmaStale`; liquidation keeps the last σ (`tests/e2e.rs::stale_sigma_pauses_new_risk_but_not_liquidation`).
