# Abhaya program

Solana program (Anchor) for Abhaya: perps and outcome contracts in one margin account.
Status: **live on devnet** (commit `b4575d9`, INTERFACE v0.5.1). Security notes: [SECURITY.md](SECURITY.md). Interface: [`INTERFACE.md`](INTERFACE.md) (v0.5.1).

- Devnet program ID: `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`
  ([deploy tx](https://explorer.solana.com/tx/3aq7L8ekX5zNgibw3mzkXATX9AaUc9M4mgPj6rB6cu9aANauMAHrwUd9AzQZLrxxkHZraZt6UtcNUJU4ebYA3pd9?cluster=devnet))

## Architecture

One Anchor program, `abhaya`. It holds every user's USDC in a single vault and keeps perps, outcome contracts and their order books in zero-copy accounts. The exact layouts and instruction signatures are in [`INTERFACE.md`](INTERFACE.md).

```mermaid
flowchart LR
  subgraph Users["User wallet (signs as owner; a relay may pay fees)"]
    W[owner]
  end
  subgraph Program["abhaya program"]
    UA["UserAccount (sub-account)<br/>collateral, 2 perps, 8 outcome legs"]
    PM["Perp Market + book<br/>SOL-PERP / BTC-PERP"]
    OM["Outcome Market + book<br/>'SOL below K at T' (YES/NO merged)"]
    CFG["Config<br/>roles, risk params, σ"]
    ENG{{"margin engine<br/>scenario grid + digital model"}}
  end
  V[("Vault<br/>USDC + outcome escrow")]
  INS[("Insurance fund")]
  PY["Pyth PriceUpdateV2<br/>(sponsored devnet feeds)"]
  K["keeper (ab-bots)<br/>markets, σ, funding, settle, roll, liquidate"]
  W -- deposit / withdraw --> V
  W -- place_order / place_protected --> PM & OM
  PM & OM -- fills --> UA
  UA --> ENG
  PY --> ENG
  CFG --> ENG
  ENG -- "E ≥ IM ? / E < MM ?" --> UA
  K -- settle_outcome (Pyth price at T) --> OM
  K -- crank_funding / liquidate --> PM
  INS -- covers bankrupt equity --> V
```

**Accounts**

| Account | What it holds |
|---|---|
| `Config` (PDA `config`) | admin, keeper (market lifecycle + σ), fees, per-asset risk parameters (oracle, σ, scenario grid, buffer/floor/haircut), insurance and bad-debt counters |
| `Market` (PDA `market, asset, side, strike, expiry`) | a perp (side 0) or an outcome "price above/below K at T" plus its order book: 64 bids + 64 asks, best first. Perps carry funding and loss indices; outcomes carry escrow, pairs and the settlement result |
| `UserAccount` (PDA `user, owner, sub_id`) | one margin account: realized USDC, cash reserved by resting outcome orders, one perp position per asset, up to 8 outcome legs. Sub-account 0 is the user's; the MM uses many |
| Vault / Insurance | SPL token accounts owned by the Config PDA |

**Instructions, grouped**
- **Money:** `deposit`, `withdraw` (margin-checked), `faucet` (devnet mock USDC).
- **Trading:**
  - `place_order` / `place_orders` (limit / IOC / post-only, price-time priority, partial fills, self-trade cancels the resting order);
  - `cancel_order` / `cancel_all`;
  - `place_protected`: an outcome leg and a perp in one instruction with one margin check.
- **Lifecycle:**
  - Keeper: `init_market`, `close_market`, `set_sigma`, `roll_protection` (only for legs whose owner opted in with `set_auto_roll`).
  - Permissionless: `settle_outcome`, `claim`, `crank_funding`, `liquidate`, `resolve_bankruptcy`, `cancel_unbacked`, `prune_expired`, `sweep_fees`, `fund_insurance`.
- **Orders with a time in force:** `place_orders_with_expiry` (v0.5).
- **Admin:** `init_config`, `set_asset`, `set_keeper`, `pause_market` / `resume_market` (only when the oracle has been stale for over 30 min; nobody can ever type a price).

**The margin math in plain words** (`src/math/margin.rs`, `src/engine/risk.rs`)

1. **Equity** is your cash, plus perp profit or loss at the Pyth price, minus unpaid funding, plus what your protection is worth.
   - Protection is valued by a digital-option model: the chance that the price ends below or above K at T, given the volatility σ.
   - It is counted after a 10% haircut.
   - When you open risk or withdraw, protection also counts at no more than what the book would pay for it right now.
2. **Initial margin** asks: if the price jumped anywhere within ±7.5% (SOL) or ±3.75% (BTC) right now, what is the worst your account could lose?
   - The answer is found by repricing everything at 13 grid points plus two points just around each strike you hold.
   - Between neighbouring points, each position is taken at its worse end, so nothing can hide between grid points.
   - IM = that worst loss + a buffer (2.5% / 1.25% of notional), never below a floor.
3. **What protection does.** Unprotected, IM is exactly 10% (SOL, 10x) or 5% (BTC, 20x). Protection that pays in the down-move shrinks the worst loss, so IM falls toward the floor of 5% / 2.5% (20x / 40x).
4. **Maintenance margin** is half of IM. Below it, anyone can liquidate the perp at the oracle price.
   - Maintenance values protection by the model only, so pulling bids from a thin book can never trigger a liquidation.
   - The protection legs stay with the user.
5. **Bad debt** is covered by a fixed waterfall, run by the permissionless `resolve_bankruptcy` once the account is flat (v0.4):
   1. the account's own cash (the deficit is the cash shortfall; outcome legs don't count, since they may expire worthless);
   2. the insurance fund;
   3. a socialized loss charged to the opposite side of the asset that produced it, weighted by each asset's liquidation losses (a one-sided per-lot index, settled the next time each account is touched);
   4. `Config.bad_debt_e6`.

   The covered amount is recorded as the account's `debt_e6` and repaid first from its later claims.

All math is integer fixed-point: Q32.32 for ln/sqrt, plus a 513-entry normal-CDF table. Rounding always goes against the account.

## Verify the deployment yourself (read-only, no keys)

```sh
cd program && pnpm install   # or npm install
npm run verify               # public devnet RPC; set ABHAYA_RPC=<url> to use another
```

`scripts/verify.ts` needs Node ≥ 22.6. It reads devnet and prints:
- **the program:** id, upgrade authority, and the sha256 of the on-chain code, compared with the recorded build (commit + hash in `deployments/devnet.json` → `current`);
- **solvency, exactly:** the vault's USDC against everything the program owes (Σ collateral + Σ perp cost basis − unsettled funding − unsettled socialized loss + outcome escrow + fees), and whether perps net to zero;
- **insurance:** balance, total paid out, socialized loss, bad debt;
- **counts:** markets and accounts, and open interest;
- **settlements:** the most recent outcome settlements from the keeper's transactions, with Pyth publish time, outcome and lag from expiry. The lag is exact for events from v0.3.1 on, which carry `expiry_ts`; for older ones it is bounded by the on-chain `late` flag (lag > 120 s).

It exits 0 only if every check passes. Example run, 2 Dec 2026 ~23:35 WIB:
- code sha256 `8443bdc9…` matches commit `d9fa6e2`;
- vault 397,997.19 = owed (surplus 0); perps net 0;
- insurance 50,000; 97 accounts, 55 markets;
- latest settlement published 2 s after the 16:00 UTC expiry.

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

### Upgrade to v0.2 (auto-roll), 2 Dec 2026 22:2x WIB

Commit `178f1fe`; `.so` is 516,504 bytes, sha256 `a591b4af8874cd45165faa2657fa648a80c7b6449d85033a698f89f866651270`.
- Upgrade: [3mSwiP…](https://explorer.solana.com/tx/3mSwiP1GiTYYFnzAURRFaf8Fp1YFwxa2Wd5LdMQ3MRCi5d4i79S9UDHDAtbfWHmuoqHbmxnTdQFRFfhawGnb5UjX?cluster=devnet). Programdata auto-extended to 516,504 bytes; no buffers left.
- On-chain IDL `F6iavihMXxGeAgL49G8kC1NZDgmC9qrnQDDZYcwkVhaf` updated; it decompresses byte-for-byte to `client/src/idl/abhaya.json`.
- Smoke test re-run against the live ab-bots market maker (perp IOC crosses its quotes).
- First devnet auto-roll cycle:
  - A user with 0 SOL buys 10 YES "SOL above $72.00" on an hourly market and opts in with a 5 USDC cap.
  - In the window before expiry, the ab-bots keeper signs `roll_protection`.
  - It closes 10 @ $0.14, opens 10 @ $0.46 on the next hourly, premium 3.2 USDC ≤ cap, 11,462 CU.
  - The opt-in moved to the new leg.

| Step | Transaction |
|---|---|
| `smoke_init_user` | [3ybYAN…](https://explorer.solana.com/tx/3ybYAN4sSe9zfJi6qiX1TW6rkcTjHF8BjSNCMNjLw9RiuibYcVh9bw8e3nsPWKeAYHTxRpXPfWzEsjuCy58uwVJp?cluster=devnet) |
| `smoke_faucet_1000_usdc` | [2zpDFu…](https://explorer.solana.com/tx/2zpDFuuw31DDeneUVT1MA13TrbTnBMiF4Ys1fDYqcuNDGZxpq9eDXr14LzPLYG99Ud6nE1TSDrjEpjti6DZw5Tbt?cluster=devnet) |
| `smoke_deposit_500_usdc` | [upJ6WN…](https://explorer.solana.com/tx/upJ6WNBpdBzBKYX9JtY2zQGhcnRDrJtfE4MpC9ENdiq3ctbnS7iPECgq4KfWcGMeKWvP6vDif1GCSwcHNSviwyc?cluster=devnet) |
| `smoke_place_postonly_bid` | [2dbKau…](https://explorer.solana.com/tx/2dbKauGb2cgKc9JcN35mjmwya4Lpiwx4CAD74B8DHKVhc8XemoUXTrwDzzZiY3AZB2YRAxQTpr3YeyRUm5vtKbKD?cluster=devnet) |
| `smoke_cancel_all` | [5UAY4z…](https://explorer.solana.com/tx/5UAY4zekctv6DMCGt57xtzDDm4vHD75CLeqU9ghBHz8XSPS9Er547h9XyukjZqhrBnCdgu1jFqgz5cPF36tRRMSt?cluster=devnet) |
| `smoke_open_0.01_sol_long` | [2Fj9xa…](https://explorer.solana.com/tx/2Fj9xavKbVxXNrRFERaWv4JWs85JFe81vkXamgfWAWKfMJ4LR6yCMc8MUUNFPKkKeoMFm9kGupdur4mzTcA5y2Vn?cluster=devnet) |
| `smoke_close_reduce_only` | [3YBaMF…](https://explorer.solana.com/tx/3YBaMFedfg11JT6G12w6Qc4GuHtstDTWMXYGupE7mV5LBP5nmCxeeYSAcoMmTncWyFxJS9qdaHVWUCAuYtbXaYcr?cluster=devnet) |
| `smoke_withdraw_100_usdc` | [31A6XE…](https://explorer.solana.com/tx/31A6XEFuNYjCUcwkqybZRuU3VJufvTnchSiSFzRFMJEyGTjs9WtVkDwc9egt7LRsu81gdrUZhJrTbkJnZZHZYHJW?cluster=devnet) |
| `roll_user_init` | [3DGCfq…](https://explorer.solana.com/tx/3DGCfqpVW7LW7jcpX3qMXauTgQZQJ8ckQ1ph6i6JesNJZtZXbBDqvkpahF4VwfzZkR4tz4wTnJ7KXdLT85T4Adoq?cluster=devnet) |
| `roll_user_deposit_100` | [4EpHz7…](https://explorer.solana.com/tx/4EpHz7vQXTvvTTYjmzwdMGwGrRHJ3tLi16pawcD3Sf6XL86wKkXWqGcTWY8yHJJoV1naV8aqkfzcYKf6SEuHJj6J?cluster=devnet) |
| `roll_user_buy_protection` | [NBvrqy…](https://explorer.solana.com/tx/NBvrqyjAe4PXeoLpwojDoNik1v1cVs2KUkUfh1HMCv42AADP2c4TxcJDSiz4TpVLxaJ1UicmYaXy85tMeJxp49c?cluster=devnet) |
| `roll_user_set_auto_roll` | [4QoN2K…](https://explorer.solana.com/tx/4QoN2KgHbtyAK1dCH83eKNmKpGEmMbG6U3G4fNv3VjUdySj5EbKPx6RHongWcPaCJhnyS1EJK2koBv6pP5z9x5to?cluster=devnet) |
| `roll_protection` | [5UhnNo…](https://explorer.solana.com/tx/5UhnNoFeZzF57LyYDfHGfm8FuCANUDBTgN1B1zMg9zX9GVzXUrtVDJKuxPQ43c1gcaegnyy19VjeYdwyYtmYSWiM?cluster=devnet) |

### Upgrade to v0.2.1 (close empty markets), 2 Dec 2026 22:5x WIB

Commit `17abd27`; `.so` is 517,560 bytes, sha256 `93ea4449d4926b0b11ccca1c437f7a9ce12245a3513bfe68ef98228107a3a964`.
- Upgrade: [4Mj6Bp…](https://explorer.solana.com/tx/4Mj6BpssEBMQJmZnqF9HbYQqeZwDzM7m1S7V1LWgCq9upQfomqyGw4cxyx4PAkpaSvNkUZZrHcNTaGkXcTuY5MPs?cluster=devnet). No buffers left. On-chain IDL updated (byte-identical, includes `MarketClosed`).
- Proof run with `scripts/devnet/close_demo.ts`, signed and paid by the ab-bots keeper. The refusals were sent with `skipPreflight`, so the failed transactions are on-chain:

| Step | Outcome | Transaction |
|---|---|---|
| `close_refused_open_interest` | refused: MarketHasHolders | [2eDQxE…](https://explorer.solana.com/tx/2eDQxEsPWMEJNVutm5dpy7p83hxFCZV5Fz9zjgtepdQMuSuG8zdN4sKdSTdXBaaRzLZVHMU9VqDCZwEbjvr7F3FZ?cluster=devnet) |
| `close_refused_resting_orders` | refused: MarketHasHolders | [3MQ6s2…](https://explorer.solana.com/tx/3MQ6s2YVNUrSrKMxZ3YyxLiZevx5fWreNSmqy43U1L6nwEw3ZPaLZvkuLPQ41nnZUGKZzKxqLjrVq8WhEMPUQ5km?cluster=devnet) |
| `close_demo_list_empty_market` | listed | [5Vse8D…](https://explorer.solana.com/tx/5Vse8DCRoozWMALwsP1T72ZHuVP8XydZg2RVeZGemrrntzZ6ZF14iUmo4vK1EDTL3Hp7g1LxpSfLWvNjE661prXZ?cluster=devnet) |
| `close_empty_market` | closed | [k3YGov…](https://explorer.solana.com/tx/k3YGoviXtvrTeqR8UnR8tH64RhdwgHzDMYySY1rGw2ri4KFjZyEgQknuYcZxV4uSGt6i14xVCVxDE4hGyJHM4ZW?cluster=devnet) |

Closing the empty market returned its 22,000,800 lamports of rent to the keeper; the keeper's net cost was 5,000 lamports in fees.

### Upgrade to v0.3 (security fixes), 2 Dec 2026 ~23:20 WIB

Commit `d9fa6e2` fixes the independent review's C1 (critical), H1, H2 and M2 (see [SECURITY.md](SECURITY.md)). `.so` is 532,496 bytes, sha256 `8443bdc91442e75348bdc4d617e076bc25cc3160334e33aa371c8fe807941fe7`.
- Upgrade: [wwGxcf…](https://explorer.solana.com/tx/wwGxcfVSwp8CPXkeqRdBCd3wiFRavsdHjVXC3LpAufHwGygTgNjzmVgjYfvvs17D6RaAvtNwRaqp6EJdSFePukv?cluster=devnet). No buffers left; on-chain IDL updated and byte-identical.
- **Solvency right after the upgrade** (`scripts/devnet/check_solvency.ts`, 96 user accounts, 55 markets):
  - vault 397,947.19 USDC = everything owed; surplus 0;
  - this equals total deposits (402,863.88) minus withdrawals (4,916.69);
  - no negative collateral; perps net to 0.
  - **Nothing was drained before the fix.**
- C1 path refused on devnet. A fresh account tries to rest perp bids outside the oracle band; the transactions were sent with `skipPreflight`, so the refusals are on-chain:

| Step | Outcome | Transaction |
|---|---|---|
| `c1_refused_bid_u32max_ticks` | refused: badPrice (priceTicks 4294967295) | [5yvab5…](https://explorer.solana.com/tx/5yvab56bM1RfgGqYoaiAMe1WYg6eXY2hnhVwXB6wM4saGwwGybCxgJtw7QqsqEX3gyAUvRB4yUHjXg26o9mT2stp?cluster=devnet) |
| `c1_refused_bid_10pct_above_oracle` | refused: badPrice (priceTicks 79326) | [2XiKgJ…](https://explorer.solana.com/tx/2XiKgJKfxHvxGShHHtHb4MLCmtdQvMUk8XbsZjDozVCuFCut583Q3sGZ5PPwHt6MuMkYewvjA5jzskbMAfhMydkz?cluster=devnet) |

### Upgrade to v0.5.1 (third review fixes), 3 Dec 2026 01:13 WIB

Commit `b4575d9`; `.so` is 570,072 bytes, sha256 `d0487996f4f0981614bcb81cd5f1993fbaf1f2ba9e7df8f2d25b8779a0933d00` (fixes in [SECURITY.md](SECURITY.md) §8c).
- Upgrade: [7W91Th…](https://explorer.solana.com/tx/7W91ThzBWG6oor4EvryT98RH7PNVJkzqSvFg1bh1oKr5DjXChLYAxdy4RwrCpmCNVVwiZ1RkNXJCxug2bai3CTR?cluster=devnet). No buffers left; on-chain IDL updated and byte-identical.
- No layout, argument, event or error changes. ab-bots confirmed beforehand that its keeper's roll targets already satisfy the new series-cadence rule.
- `npm run verify` right after: code hash = `b4575d9`; vault 408,938 USDC ≥ owed (surplus 1 micro-USDC); perps net 0; insurance 50,000 USDC.
- The F3 fix (roll cadence) is proven by LiteSVM (`tests/review3.rs::f3_keeper_chain_rolls_are_refused`), not on devnet: isolating it there needs a keeper-listed market seconds before an expiry, and any earlier R4a refuses the roll first.

### Upgrade to v0.5 (order time in force, wider roll window), 3 Dec 2026 00:29 WIB

Commit `78b546b`; `.so` is 568,776 bytes, sha256 `3b9f5dcc75c344740de8bf4be76689d39256978c2db9373fee309622e83aa497` (changes listed in [INTERFACE.md](INTERFACE.md) v0.5).
- Upgrade: [4RT4r6…](https://explorer.solana.com/tx/4RT4r6Dh6UXC4sRwgnvGAGqXjKKauxyNzdSdzziEpJBVejPgZS7uNPosNGGuuAayYue2kQcFXiSXLJie7YUb7A1U?cluster=devnet). No buffers left; on-chain IDL updated and byte-identical. Additive: no existing instruction's arguments changed, and v0.4 TS clients still decode the new events.
- `npm run verify` right after: code hash = `78b546b`; vault 408,547.97 USDC ≥ owed (surplus 0); no negative collateral; perps net 0; insurance 50,000 USDC.
- **Expired-order proof on devnet** (`scripts/devnet/expiry_proof.ts`). A fresh maker rests a 0.01 SOL ask inside the SOL-PERP spread, expiring 8 s ahead on the cluster clock. Once the clock passes expiry, the order is still in the book. A fresh taker then sends an IOC bid at exactly that price and passes the maker. Result: 0 fills, `OrderCancelled` with reason 3 (expired), the maker's open lots back to 0, and the taker flat.

| Step | Transaction |
|---|---|
| `v05_expiring_ask_placed` (expires_at 1796232704) | [2tPMQx…](https://explorer.solana.com/tx/2tPMQx43vnRB1CZN4SD5MphT23MtteS9biFuuUT7ZYjTSnVbhXaUUMwyqfGEHuE6JZEce6Ar4aapKCraMgegf7E2?cluster=devnet) |
| `v05_expired_ask_cancelled_not_filled` | [4axoer…](https://explorer.solana.com/tx/4axoerERw8jg6y278KAP8KwKrWFCie3CZWxxQdAXYDpSN9HiLEqvTugpY5rYRFqf4rkUvbqkVev1XytdaN6QR2DP?cluster=devnet) |

### Upgrade to v0.4 (second review fixes), 3 Dec 2026 00:04 WIB

Commit `4b53023`; `.so` is 560,328 bytes, sha256 `33babe27ad0010751f678c50cc69c356b155d56bd6eab5503ebf2a4ca909e4f6` (fixes listed in [SECURITY.md](SECURITY.md) §8b).
- Upgrade: [3CVCrG…](https://explorer.solana.com/tx/3CVCrG6xsUfmFRS8RyFsUE5xpEaCp58f6sWWgZkJZEUoh4KbfSpw47q34KNqYUchjSjs2448fvLY82oWpa4MXGUw?cluster=devnet). No buffers left; on-chain IDL updated and byte-identical.
- Sequenced with ab-bots: their liquidator was adapted and tested on localnet against the same binary before the upgrade, and restarted right after.
- `npm run verify` right after: code hash = `4b53023`; vault 403,247.97 USDC ≥ owed (surplus 0); no negative collateral; perps net 0; insurance 50,000 USDC.
- **R2 proof on devnet.** A fresh account with 10.76 USDC of free cash plus 92 in-the-money YES contracts (leg credit) tries to rest a 0.02 BTC bid. It is refused because resting perp orders must be backed by cash, not leg credit. A cash-backed 0.001 BTC bid is accepted (then cancelled).

| Step | Outcome | Transaction |
|---|---|---|
| `r2_refused_unbacked_resting_bid_0.02btc` | refused: insufficientCollateral | [5mBboq…](https://explorer.solana.com/tx/5mBboqdihijXUxUcWtbDGq1ZBrhZMDs6REWn1ijH8EV81d7WAGswuxqN7E74BTqwyDMiNRUYwQVyeDpnsWzBXZFp?cluster=devnet) |
| `r2_accepted_cash_backed_bid_0.001btc` | accepted | [W1hgQV…](https://explorer.solana.com/tx/W1hgQVU6okmkZ2oCtUfssgnZWCrVCaoa7p4MFLv8x4TLRRnzjRVmXBrLsaLedgkxbU5RZrVf6PNUunqArpAComi?cluster=devnet) |

### Insurance fund (2 Dec 2026 ~23:25 WIB)

- **The insurance fund was funded by the team with devnet mock USDC; mainnet would need a real fund.**
- 50,000 mock USDC came from the deployer: faucet, then `fund_insurance` ([C4e3zb…](https://explorer.solana.com/tx/C4e3zbf1E7daY2M4uxFmBj84JVas8kTmYht4zAiATELnbRseSLwZrB6uvTht3s3xYF9eKEDbZ2ak8BjRbujTSpj?cluster=devnet)).
- Insurance went 0 → 50,000 USDC.
- Solvency right after (`check_solvency.ts`, 97 accounts): vault 397,997.19 USDC = everything owed (surplus 0); insurance 50,000 USDC, held separately.

### Disclosures (mocks and fallbacks)

- **The insurance fund is team-funded with devnet mock USDC** (50,000, see above); mainnet would need a real fund.
- **USDC is a mock** SPL mint (`["usdc_mint"]` PDA, 6 dp) with a `faucet` instruction (≤ 10,000 per call). The faucet only exists in builds with the `devnet` feature.
- **Live prices** come from Pyth's sponsored devnet `PriceUpdateV2` accounts. They updated about every 32 s (SOL) and 65 s (BTC) until early December; by 5 Dec the SOL feed updates only every ~4–5 min, and the program's freshness bound is 360 s for both (INTERFACE.md, max_oracle_age_sec), so settlement lands at the first update with publish_time ≥ T, typically within T+65 s. If it lands later than T+120 s, the market is flagged `settled_late`. Nobody can enter a price by hand.
- **σ (volatility)** is a keeper-set parameter (`set_sigma`). If it goes stale (> 6 h), new model-reliant risk pauses.
