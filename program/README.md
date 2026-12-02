# Abhaya program

Solana program (Anchor) for Abhaya: perps and outcome contracts in one margin account.
Status: **live on devnet** (commit `27b24ce`). Interface: [`INTERFACE.md`](INTERFACE.md) (v0.1).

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

## Devnet deployment (2 Dec 2026)

Program `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`:
- Built from commit `27b24ce`. `target/deploy/abhaya.so` is 499,704 bytes, sha256 `48028a32795151ab5ca79c62085e9fa6fafee1a8950d7a5030c7abb49964a3f5`.
- Upgrade authority: the deployer `NoXPcqHC6LFqKF9bxWCwxcgLTbrzVVSD3kxCzBtLX7z`.
- Every signature below is also in [`deployments/devnet.json`](deployments/devnet.json), written by the scripts.

| Step | Transaction |
|---|---|
| Extend programdata | [4S8MzX…](https://explorer.solana.com/tx/4S8MzXbZ1fNMJgk4sK5YhGp8LuVRbMpw2yyk6w9wMsWeeUsBYV7tKTgz6wQYqyF31mgkyRSYopD8hrQ7wsCD1Cno?cluster=devnet) |
| Upgrade to `27b24ce` | [3z5mg6…](https://explorer.solana.com/tx/3z5mg6Zv4ryvuu2KRf1jDy8HWyDrAkSTsn1raoYQ8z25oe8WwNtmwc9sozmCwR8cGFKEsjtmyJ3eCr7Y4mYAyKdp?cluster=devnet) |
| `read_oracle`: SOL $72.43 (7 s old), BTC $59,742 (98 s old), 7,704 CU | [4vXgWU…](https://explorer.solana.com/tx/4vXgWUnKp3mDxuVXGVEdYZXqVFsygzdcezgXMHoPxuEwEo3LzbQZcQtMbuogEnhCAp7gfTPKhMfcuy5sAit8EJ3J?cluster=devnet) |
| `init_config` (mock USDC mint, vault, insurance) | [5amMPz…](https://explorer.solana.com/tx/5amMPzexATD1vPLFU5NUZgyyHBuUnMukfZffiEoQSAKE5wFxJEQXo5RboNxkPiKtM4FTvv6RcmQgUuFPcXDXb26L?cluster=devnet) |
| `set_asset` SOL (Pyth sponsored feed, 10x/20x params) | [4xYd4e…](https://explorer.solana.com/tx/4xYd4eoAqdpLiHjGiwWNzRnYBPb6vswBNCYTyehMzgejLgGCcVF6MxaBxsoxXFFGCLfwWYeZR9jGDuau2aDRHUzE?cluster=devnet) |
| `set_asset` BTC (20x/40x params) | [3t5caV…](https://explorer.solana.com/tx/3t5caVcJVgAwdNBdn2YRvUGAs8bneUQZpbyifz62suQJPcesC8BXrqgxt8mmWuboK26w3uhmdYto3aUjrDRN2EFJ?cluster=devnet) |
| SOL-PERP market | [nm8prC…](https://explorer.solana.com/tx/nm8prC8UjfAqrtji393FBhPrpi8ZQ5uhuW4eLk5EfergxdjundqPmGxcBPVYTbx9Jwfb5LzBhiKNYEuSAkLnSxy?cluster=devnet) |
| BTC-PERP market | [4f5Ahv…](https://explorer.solana.com/tx/4f5AhvCJJLichVrTom16ZB37HoJDPGKiYRYh5NPhkQUUnP18JwM3vnQFfcEgyEbG9MaVHB93JSEhmPQuzQR2AQmU?cluster=devnet) |
| `set_keeper` → ab-bots keeper `FgUUbMqL…` | [7drydv…](https://explorer.solana.com/tx/7drydvU44d34XRn9k595PYz1PKjjqasHEXVvbBBNceLYtdTBk6wcGuppqTPxt9iqpWWSZmzH5afkW2BU8jxDmA5?cluster=devnet) |

Smoke test (`scripts/devnet/smoke.ts`). The test owner holds **0 SOL** throughout; the admin wallet pays fees and rent, like the web relay:

| Step | Transaction |
|---|---|
| `init_user` (payer ≠ owner) | [51FAT6…](https://explorer.solana.com/tx/51FAT6jfQDgiigaXDRB3KLHtQM3rR8F7R7HkrsiKMEsrPyh5dgYeavjHnxv9XdmbefLpvswmkQG3CQY7PbuufUvC?cluster=devnet) |
| `faucet` 1,000 mock USDC | [2Tad6C…](https://explorer.solana.com/tx/2Tad6CVtchHU7RfsXrJkBsFsVGetcrqZB3ZP7SiXhft6q89fNJdHjdEcNKgs35QQX3UsUEHVfZRwgqspsqDS5uqi?cluster=devnet) |
| `deposit` 500 | [4e3aXM…](https://explorer.solana.com/tx/4e3aXM7pdwbKbQ5MMu3yZxjegnJGjvGfRctZgWFSY6vYRNuN3jZabhW537n8CA2ZvW2e584rQqs2w4GdTCqZ8Uwc?cluster=devnet) |
| resting PostOnly bid (margin-checked against Pyth) | [5N16u9…](https://explorer.solana.com/tx/5N16u9jKSz77mY5kd3oEgqArU1zsdQwCQR2xkZKDvCE2Auq7MM3wK4SJaAr3sFtxiNa4oYWhB4MMbTUu5aCEyTaz?cluster=devnet) |
| `cancel_all` | [6MXVvG…](https://explorer.solana.com/tx/6MXVvGejKU9VJ57AqbPLHH94aLNSS4Tc36p3dXtgLUNB1knqoGQgNUNWnGW1SbNXVrTgbuo9QUsE6A2efwCwEiC?cluster=devnet) |
| open 0.01 SOL long (IOC vs a maker sub-account) | [4Vn1EY…](https://explorer.solana.com/tx/4Vn1EYGBKXku5scAt5ebdH8viSaPi6KdR7x2CBu3bW85XHiz2bzCdGJJJSbu35toee5VKTxcnomzNh53FHA8Umxa?cluster=devnet) |
| close reduce-only (realized −0.00289 USDC = the 0.4% spread) | [5t69nb…](https://explorer.solana.com/tx/5t69nb9GSE5R7nxy4KQCkGEmw9YvvALbd7JA3p2Rf4qc8hLkz6aiaAHnb37mGzjRefRyRWnfo9WJzUdR37Ywcb7d?cluster=devnet) |
| `withdraw` 100 | [31VfWD…](https://explorer.solana.com/tx/31VfWD9WfX5Pj8v8K8CVdnBU9p2VaT9ujsk6HhwnZfx1phyjmm6VvtherGeJis9vZpqWDuNeDhmDZ9SwzmkgjU95?cluster=devnet) |

On-chain IDL: program-metadata account `F6iavihMXxGeAgL49G8kC1NZDgmC9qrnQDDZYcwkVhaf` (seed `idl`, zlib). It decompresses byte-for-byte to `client/src/idl/abhaya.json`, so explorers can decode Abhaya transactions. The first three upload attempts hit HTTP 429 on the public RPC; their partial accounts were closed and the rent reclaimed. The upload then succeeded through a rate-limited private RPC.

Not yet done:
- **`roll_protection` is still a stub** (stretch goal).

### Disclosures (mocks and fallbacks)

- **USDC is a mock** SPL mint (`["usdc_mint"]` PDA, 6 dp) with a `faucet` instruction (≤ 10,000 per call). The faucet only exists in builds with the `devnet` feature.
- **Live prices** come from Pyth's sponsored devnet `PriceUpdateV2` accounts. They update about every 32 s (SOL) and 65 s (BTC), so settlement lands at the first update with publish_time ≥ T, typically within T+65 s. If it lands later than T+120 s, the market is flagged `settled_late`. Nobody can enter a price by hand.
- **σ (volatility)** is a keeper-set parameter (`set_sigma`). If it goes stale (> 6 h), new model-reliant risk pauses.
