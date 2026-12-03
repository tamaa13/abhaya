---
title: Quickstart
group: Get started
order: 3
description: "Sign in with an email, get test USDC, open a protected SOL long, close it and withdraw, in about five minutes and with no SOL in your wallet."
code:
  - program/programs/abhaya/src/instructions/trade.rs
  - program/programs/abhaya/src/instructions/users.rs
---

> **Note.** Devnet only. The USDC is mock money from a faucet. Your wallet never needs SOL: a relay pays every fee and every account's rent.

## 1. Sign in

Press **Sign in** and enter your email; type the code Privy sends you. Privy creates an embedded Solana wallet for you. It signs without a pop-up: the ticket shows you the order before you press the button.

On devnet there is also **"use a test wallet kept in this browser"**: a throwaway keypair in your browser's storage.

## 2. Get test USDC

Press **Faucet** at the top right. One transaction creates your margin account and sends $1,000 of mock USDC to your wallet. The program caps the faucet at 10,000 USDC per call.

## 3. Open a protected long

On **Trade → SOL-PERP**:

1. Choose **Long**, a size in USDC (for example 1,000) and a leverage (for example 15x).
2. Switch **Protect** on. Going past 10x switches it on by itself, because the program does not allow more than 10x on SOL without protection.
3. Pick the level the protection pays below (the ticket suggests one) and its expiry (the next daily at 15:00 WIB / 08:00 UTC, or the Friday one).
4. Read the ticket. It shows the same order **without and with protection**:
   - minimum margin;
   - liquidation price;
   - room before liquidation;
   - the protection's cost.
5. Press **Open long with protection**. One signature, one transaction: it deposits what the order needs, buys the protection, opens the perp and switches auto-renew on with a cap.

A real run on devnet (3 Dec 2026, E2E run 1) with 1,000 USDC at 15x: the ticket showed margin $100.00 without and $63.73 with protection. The program's `ProtectedOpened` event recorded 99.998804 and 63.729805 ([tx](https://explorer.solana.com/tx/2eF5EXC8kyTni2rwLGNKCHSCJUDMHigM1ByYtVe26SdxCoG4Vzy58nFgcARwwf4D1Zsorz7eLMj6eyeKSJhNJPn6?cluster=devnet)).

## 4. Watch it

**Portfolio** shows your equity, the margin used, what is free, and each position's liquidation price with and without protection. The protection is listed as "Protection on SOL long", with its expiry countdown and its auto-renew switch. Anything else you hold in outcome markets is under **Contracts**.

## 5. Close and withdraw

Press **Close** on the position. The app sends two transactions:
1. the close: auto-renew off for the position's protection, a reduce-only market order, and a sale of the protection to whatever bids are on the book;
2. a withdrawal of the cash that is now free, back to your wallet.

If the book can't take all of your protection, the rest stays in your account until it expires. Portfolio lists it under **Contracts** as "Protection, its position is closed"; it pays $1 per contract if it ends in the money, and it no longer renews.

## Next

- Open **Markets** to see the contracts behind Protect, including the same contract an hour long, which settles on the hour.
- Read [Protection and liquidation](/docs/protection-and-liquidation) to see why the numbers on the ticket come out the way they do.
