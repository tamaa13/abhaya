---
title: How Abhaya works
group: Get started
order: 2
description: "One margin account holds your cash, your perps and your outcome contracts; one engine prices them together against the Pyth oracle."
code:
  - program/programs/abhaya/src/engine/risk.rs
  - program/programs/abhaya/src/math/margin.rs
  - program/programs/abhaya/src/instructions/trade.rs
---

## The pieces

```text
 your wallet (signs)          relay (pays fees and rent)
        │                            │
        ▼                            ▼
 ┌──────────────────────── abhaya program ─────────────────────────┐
 │  Margin account (one per wallet, more as sub-accounts)          │
 │    cash (USDC) · SOL-PERP and BTC-PERP positions ·              │
 │    up to 8 outcome positions                                    │
 │                                                                 │
 │  Markets, each with its own order book (64 bids + 64 asks)      │
 │    SOL-PERP, BTC-PERP                                           │
 │    "SOL/BTC above|below K at T" (10-minute to weekly)           │
 │                                                                 │
 │  Margin engine: reprices everything you hold at 13+ prices      │
 │    around the Pyth price, using a volatility σ for outcomes     │
 └─────────────────────────────────────────────────────────────────┘
        │                                  ▲
        ▼                                  │
 vault (all USDC)  · insurance fund     Pyth price feeds (SOL/USD, BTC/USD)
```

- **One vault.** Every user's USDC sits in one program-owned token account. Your margin account records what is yours. `npm run verify` checks that the vault always holds at least everything the program owes ([Verify it yourself](/docs/verify)).
- **One margin account per wallet.** It holds your cash, one perp position per asset, and up to 8 outcome positions. A wallet can open more sub-accounts if it needs to keep risks apart.
- **Order books on-chain.** Each market has a book: limit, immediate-or-cancel and post-only orders, price-time priority, partial fills. Perp orders must be priced within ±5% (SOL) / ±2.5% (BTC) of the oracle.
- **Order expiry.** Any order can carry an expiry time. The program refuses it if it lands later, and a resting order can't fill after it. The market maker's quotes all carry one, so they stop filling by themselves if it stops.
- **Pyth is the only price source.** The program reads Pyth's sponsored devnet price accounts inside each instruction and checks the feed, the verification level, the age (at most 6 minutes on devnet, where Pyth's sponsored feeds now update only every few minutes) and the confidence (at most 2% of the price). Nobody can type a price in, the team included.

## A trade, start to finish

1. **Sign in** with an email. The web app creates an embedded Solana wallet for you.
2. **Get test USDC** from the faucet; it lands in your wallet.
3. **Open a position,** from Trade's Simple screen or its [Pro](/docs/pro-mode) screen. The app moves what the order needs from your wallet into your margin account in the same transaction.
   - With **Protect** on, one instruction (`place_protected`) buys the protection and opens the perp, and runs a single margin check over both.
   - The transaction also records your auto-renew choice.
4. **While it is open:**
   - Your equity moves with the Pyth price.
   - Funding is charged or paid every hour.
   - The protection is valued by the margin engine.
   - If equity falls below the **maintenance margin**, anyone may liquidate the perp at the oracle price.
5. **Before the protection expires**, the keeper may renew it into the next expiry if you switched auto-renew on, at no more than your cap.
6. **At the protection's expiry**, anyone may settle it from the first Pyth price at or after expiry. Winning contracts pay $1 each into your margin account.
7. **Close and withdraw.** Closing the perp realizes the profit or loss. Withdraw moves free USDC back to your wallet, as long as what stays covers your remaining positions.

## What makes protection count

A long loses when the price falls. "SOL below K at T" pays $1 per contract when the price falls below K. The margin engine prices both together in the same scenarios, so the loss of the long in a down-move is partly offset by the gain of the protection. A lower worst case means a lower margin, and the protection's value in a falling market keeps equity above maintenance for longer.

The details, with numbers: [Protection and liquidation](/docs/protection-and-liquidation) and [Margin, in plain words](/docs/margin).
