---
title: Verify it yourself
group: Reference
order: 4
description: "Two read-only scripts check the deployed code, the vault's solvency and any wallet's account and history on devnet, with no keys."
code:
  - program/scripts/verify.ts
  - program/scripts/devnet/inspect_user.ts
  - program/deployments/devnet.json
---

Both scripts only read from devnet. They need Node 22.6 or newer and no keys.

```sh
cd program && npm install
npm run verify                     # the deployment
npm run inspect -- <wallet> [sub]  # one account
```

They use the public devnet RPC; set `ABHAYA_RPC=<url>` to use another.

## `npm run verify`

It prints, and exits non-zero if anything fails:

- **The code.** The program's upgrade authority, and the sha256 of the code on-chain compared with the recorded build (`program/deployments/devnet.json` → `current`: commit, hash, size).
- **Solvency, exactly.** The vault's USDC against everything the program owes:
  - Σ collateral
  - \+ Σ perp cost basis
  - − unsettled funding
  - − unsettled socialized loss
  - \+ outcome escrow
  - \+ fees.

  It also checks that perp positions net to zero and that no account has negative collateral.
- **Insurance:** balance, paid out, socialized loss, bad debt.
- **Counts:** accounts, markets, open interest.
- **Settlements:** the latest outcome settlements, with Pyth publish time, outcome and **lag after expiry**.

Run on 3 Dec 2026 after the v0.5.1 upgrade:
- code = commit `b4575d9`;
- vault 408,938 USDC, owed 408,937.999998 (1 micro-USDC of rounding in the vault's favour);
- perps net 0; insurance 50,000; `ALL CHECKS PASSED`.

## `npm run inspect -- <wallet>`

For a wallet and sub-account, it prints:
- the margin account: cash, reserved cash, totals deposited and withdrawn;
- each perp: size, cost basis, open orders, realized PnL;
- each outcome position: market, strike, expiry, quantity, auto-renew cap;
- the decoded events of its recent transactions.

That is how every on-chain effect in the end-to-end runs was checked (`docs/E2E-RUN-1.md`).

## Rebuild the program and compare

The toolchain is pinned. `program/scripts/env.sh` fixes Agave 4.1.2 by path; Anchor is 1.2.2, Rust 1.89.0.

```sh
cd program && source scripts/env.sh
anchor build
shasum -a 256 target/deploy/abhaya.so   # compare with `npm run verify`
cargo test --release -- --test-threads=1   # 76 tests against the built binary
```
