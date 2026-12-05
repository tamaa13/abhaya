# Abhaya

Perpetual futures on Solana where the protection you buy sits in the same margin account as the position. The margin engine counts it, so it lowers the margin the position needs and moves its liquidation price away.

Built for the Solana Foundation "Perps and Prediction Markets" hackathon (December 2026). **Devnet only:** mock USDC from a faucet, no real money.

- **App (devnet):** https://abhayafi.vercel.app
- **Docs:** https://abhayafi.vercel.app/docs
- **Video (pitch, 1:56):** https://youtu.be/QnAtUdYo-2A
- **Program (devnet):** `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`, built from commit `b4575d9`

## Try it (two minutes, devnet)

1. Open https://abhayafi.vercel.app/trade and sign in with Google or an email code: a Solana wallet is made for you and the app pays the network fees.
   Or connect your own wallet. With Phantom, turn on Testnet Mode first (Settings → Developer Settings → Testnet Mode, Solana Devnet); in mainnet mode Phantom flags devnet transactions as unsafe.
2. Press **Faucet** for mock USDC.
3. On **Trade** (Simple), with SOL selected, enter 50, pick 10x and switch **Protect** on. The ticket shows the liquidation price with and without protection, and what the protection costs a day.
4. Press **Open long with protection**: one signature opens both. **Portfolio** shows the position, its protection and auto-renew; **History** lists every step.
5. Optional: **Pro** (the on-chain order book and limit orders) and **Markets** (every protection and hourly contract with its own book).

## What it does

- **Trade** SOL-PERP and BTC-PERP against the Pyth price: up to 10x (SOL) / 20x (BTC) without protection.
- **Protect** a position in the same signature:
  - "SOL below K at T" with a long, or "above K" with a short; each contract pays $1 at T if it is right;
  - the engine prices the position and its protection in the same scenarios, so margin can drop to 5% (SOL, 20x) / 2.5% (BTC, 40x);
  - the protection's value keeps a falling position above maintenance for longer.
- **Auto-renew** protection before it expires, at no more than a cost you set.

A worked example with its proof:
- In the test `protection_opens_and_saves_the_position`, $100 cannot open a 15 SOL long without protection (margin $108). With 100 contracts of "SOL below $70" it opens (margin $54).
- At $69 the protected account is safe (equity $123.41 vs maintenance $51.22). Unprotected, it would be liquidated ($34.46 vs $51.75).
- The same flow on devnet: [tx](https://explorer.solana.com/tx/2gxmyQ8AA2MW2kdJd5mpSZAf2P9GikQuiY4aDc1Bahkw2XF2SnseQ6ras7VysR1n5PA1gdzj1BvAwW3QpT36NFKZ?cluster=devnet).

## Verify it yourself

Read-only, no keys, against the public devnet RPC (Node 22.6 or newer):

```sh
cd program && npm install
npm run verify                       # code hash = recorded build; vault ≥ everything owed; insurance; latest settlements
npm run inspect -- <wallet address>  # one account: cash, positions, protection, decoded events
```

## Repository

| Folder | What | Start here |
|---|---|---|
| `program/` | The Solana program (Anchor 1.2.2): margin accounts, order books, margin engine, settlement, liquidation, auto-renew. Tests run on LiteSVM against the built binary | `program/README.md`, `program/INTERFACE.md`, `program/SECURITY.md` |
| `bots/` | Keeper (markets, σ, funding, settlement, liquidation, renewals), market maker, volatility service (TypeScript) | `bots/README.md` |
| `web/` | The app: trade ticket, Markets (the contracts behind Protect), Portfolio, email sign-in, fee relay (Next.js) | `web/README.md` |
| `docs/` | End-to-end test plan and run log, proof index, repo audit, submission draft | `docs/PROOFS.md` |
| `program/docs/site/`, `bots/docs/site/` | The user docs pages, served by the web app at `/docs` | `program/docs/site/introduction.md` |

## Development quickstart

**Program** (toolchain pinned: Agave 4.1.2, Anchor 1.2.2, Rust 1.89.0):

```sh
cd program && source scripts/env.sh
anchor build                                # program + IDL
cargo test --release -- --test-threads=1    # 76 tests: unit, end-to-end, audit regressions, two fuzzers
```

**Bots** (Node 24, pnpm):

```sh
cd bots && pnpm install
pnpm test && pnpm typecheck
pnpm keeper --dry-run       # what the keeper would list and settle, from live devnet prices
```

**Web** (pnpm):

```sh
cd web && pnpm install
pnpm dev                    # mock client at http://localhost:3200
NEXT_PUBLIC_ABHAYA_CLIENT=devnet ABHAYA_DIST_DIR=.next-devnet pnpm exec next dev -p 3201   # against devnet
```

Each folder's README lists its environment variables. Keys live outside the repository, under `~/.config/`.

## Read more

- **How it works, for traders:** the docs pages (`program/docs/site/`), served at `/docs` in the app.
- **Security:**
  - `program/SECURITY.md`: threat model, invariants, three independent reviews with every finding and fix, known limitations.
  - **Not a professional audit.**
- **Proofs:** `docs/PROOFS.md`, every claim next to a devnet transaction or a test.
- **End-to-end:**
  - `docs/E2E.md`: the plan.
  - `docs/E2E-RUN-1.md`: the first full run through the web app on devnet. Every flow passed; two web bugs were found, fixed and re-verified.
- **Limits:**
  - devnet only;
  - one market maker and the insurance fund are the team's;
  - single keys for upgrade, admin and keeper;
  - settlement uses Pyth's sponsored feed, so a late settlement uses a later price.

  The full list is in the docs page "Limits, stated" (`program/docs/site/limits.md`).
