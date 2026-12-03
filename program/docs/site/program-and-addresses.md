---
title: Program and addresses
group: Reference
order: 1
description: "Every on-chain address Abhaya uses on devnet, how its accounts are derived, and where the IDL and TypeScript client live."
code:
  - program/programs/abhaya/src/constants.rs
  - program/client/src/index.ts
  - program/deployments/devnet.json
---

All addresses are on **Solana devnet**.

## Program

| | Address |
|---|---|
| Program | `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK` |
| Upgrade authority (team devnet key; also the admin) | `NoXPcqHC6LFqKF9bxWCwxcgLTbrzVVSD3kxCzBtLX7z` |
| On-chain IDL (program-metadata account) | `F6iavihMXxGeAgL49G8kC1NZDgmC9qrnQDDZYcwkVhaf` |
| Deployed build | commit `b4575d9`, `.so` sha256 `d0487996f4f0981614bcb81cd5f1993fbaf1f2ba9e7df8f2d25b8779a0933d00` ([check it](/docs/verify)) |

## Protocol accounts

| Account | Address | Derived from |
|---|---|---|
| Config | `JDi8ibwLZpBJFK6TMzXnhfmH2cQShgxauvzWh9vx2eV` | PDA `["config"]` |
| USDC mint (mock, 6 decimals) | `AbyHRoNMpVCcWisULnsWTa4w3fWHxBNoX9rEXr8pcTSu` | PDA `["usdc_mint"]` |
| Vault (all users' USDC) | `2xaLnpy59hvx3tiWLGsobGxUASyCk7bvXatX1QXv8eJv` | PDA `["vault"]` |
| Insurance fund | `2G1MzL492GAQP7DRzwLQqnpNA3eeowFri3Luc2m3n1XP` | PDA `["insurance"]` |
| SOL-PERP market | `4ViMxYgAJFiwMZMa4U7oeRkU4TafxCZ6NoZHxT9PcMrx` | PDA `["market", 0, 0, 0u64, 0i64]` |
| BTC-PERP market | `2CW1kY8SvDwaXc3bMz4JH6tQc7e6LLLxt3Mb98vsQ6Sb` | PDA `["market", 1, 0, 0u64, 0i64]` |

- **Outcome markets** are PDAs `["market", asset u8, side u8, strike_e6 u64 LE, expiry_ts i64 LE]`. Asset: 0 SOL, 1 BTC. Side: 1 above, 2 below. The keeper lists them hourly, daily (08:00 UTC) and weekly (the Friday daily), plus a 10-minute series on devnet (series code 4), and closes them once they are empty.
- **Margin accounts** are PDAs `["user", owner, sub_id u16 LE]`. Sub-account 0 is the default one.

## Roles

| Role | Address | What it can do |
|---|---|---|
| Admin | `NoXPcqHC6LFqKF9bxWCwxcgLTbrzVVSD3kxCzBtLX7z` | asset parameters, the keeper key, pausing a market whose oracle has been stale for over 30 minutes |
| Keeper | `FgUUbMqLRokuyZbHjTyHyBNADuSRd8KSLQrarkFzoXNJ` | list and close markets, post σ, renew opted-in protection |
| Web relay (fee payer) | `BY9KfSQvm2EUqJJFotW5F8qKEy2rsMbsCfBdCtkyech6` | pays fees and rent for web users; it co-signs only this program's user instructions |

## Price feeds (Pyth, sponsored on devnet)

| Asset | Price account | Feed id |
|---|---|---|
| SOL/USD | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` | `ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d` |
| BTC/USD | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | `e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43` |

Owner of both: the Pyth receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`.

## Market units

| | SOL-PERP | BTC-PERP | Outcome contracts |
|---|---|---|---|
| Lot / contract | 0.001 SOL | 0.0001 BTC | pays 1 USDC |
| Tick | $0.001 | $0.10 | $0.01 |
| Taker fee | 0.05% of notional | 0.05% | none |
| Price band around the oracle | ±5% | ±2.5% | prices 1¢ to 99¢ |

## IDL and client

- **IDL:** `program/target/idl/abhaya.json`, also copied into `program/client/src/idl/abhaya.json` and published on-chain in the account above.
- **TypeScript client:** `program/client` (`@abhaya/program`). It exports the IDL, the types and the PDA helpers.
- **Interface notes, version by version:** `program/INTERFACE.md`.
