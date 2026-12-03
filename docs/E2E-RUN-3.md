# E2E run 3: production regression, 3 Dec 2026

> **Status: complete** (04:20–06:05Z; paused 05:37–05:47Z on the PM's instruction). Every PASS is a
> production action checked against the chain; nothing is extrapolated.

## Setup

| | |
|---|---|
| Target | production https://abhayafi.vercel.app, devnet program `VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK` |
| Bots | interface v0.5, `DEMO_MODE=1` (10-minute series) from 04:26Z |
| Browser | headless Chromium (Playwright), one fresh profile per wallet |
| Chain checks | `bots/scripts/e2e-state.ts` (owner state), `e2e-tx.ts` (program events), `e2e-liq.ts` (margin and liquidation price from on-chain state, shared engine) |
| Privy test account | owner `E86Y…eGXb`: **step 1 only** (sign-in) |
| Test wallet A | `8KRE4Ef3SNaxV72YEe2YLVctuxGJCWTaibaCmSaurzVf` (`?testwallet=1`, fresh profile): steps 2–4, 6, 7 |
| Test wallet B | `9xGZseMDCNoKVn3a3bHuXDN6NYPyAsphZfVDeS1xKHcF` (fresh profile, then a second profile with the same key): step 5 and the History re-check |

The Simple ticket was redeployed during the run (~04:50Z: 2x/5x/10x/20x presets and a Protect switch). Step 3's
ticket table was read on the previous build; one 20x order was repeated on the new build (3c).

Transactions: `https://explorer.solana.com/tx/<sig>?cluster=devnet`.

## Steps

| # | Step | Result | Evidence |
|---|---|---|---|
| 1 | Sign-in modal lists Google, email, wallet (Privy account) | PASS | Continue with Google / Email me a code / Connect a wallet / Use a test wallet kept in this browser (testwallet only) / Not now |
| 2 | Banner on top, and its close | PASS | shown signed-out on app pages (not the landing); × "Hide this line" hides it; stays hidden after reload and across pages |
| 3a | Ticket at 5x/10x/15x/20x, SOL and BTC, with Protect (old build) | PASS (read) | table below |
| 3b | SOL 20x protected long: deposits what it shows, lands on-chain (old build) | PASS (F1: 1¢) | `2yTnEzDE29B3MThQuYH2tFLS4dF6aCj1VPQjbW4ZKin9Za6ZQKjxeZQU3mXCHVHfuAhASQA8fXHx1XkeMz8mRMTr` |
| 3c | SOL 20x protected long on the new Simple ticket | PASS (F1: 1¢) | `2G2e8FcEw6tRUT9SWyj3CucTGQy46bJeRCmMAyHXaw1Hu7a5hDncC3VUkLPheet5TnZSU4EJ1dc5Vunc6sX1Rerw` |
| 4a | Close the protected long | PASS (F2) | `61u1Z2QRdV2g84TeA6UcEcZzWBSGmBM3f46PUxv4hEMswfFABXtbZn3LX8Gq2gDDUzBF4LAUHKhbkg4F2fbzSboX`, auto-withdraw `54YDff12RNHd78QWm7CbbqieqLkArkUFVGa9FQ4uxPrAnBrgw8z2peBg4CUTC99MSQFxB1axuiBV5tyQ9TmxdRCU` |
| 4b | BTC 10x protected short, open and close | PASS | open `2njiwPFrrEjg2o6k7yY4MkwzVAnnnCPhrMuTU18ghTgtiw3LJTXgSf5EU6RJtsCWnTLHedLnd6UigieJ4n9ycLtN`, close `2shDoMTK3LGeZUZ5cSrs9hW8bZpAxVroE1rR14N3H6PKkoKC9D147e1FMpRaMN62afouQ1jNf1moWifzNkq3w7LG` |
| 4c | Close of the 3c position (new build) | PASS with F8 | `4WVQb64LfMi7z84U3TUjbWsQwVsUJbuAbjTrgVAGRcUaAWUEE2wD75KyrHrSG6CjqzH3W2HKi3fu3G8Wo3hW9wps` |
| 5 | 10-minute contract bought, settled, payout in History after the keeper claims (R2-3) | PASS (F6, F7) | below: keeper claims `4Mm6awQ88jVhDfxE62UcfVJGLExwgMUzvHTVGxczEzutyQEoTWczAf58NjEkxB5e3ULcynn42xXAcmLzhbm8VATN` (10-minute leg) and `728kUytDYrZcSos73jNfYsMBkXMRM4iYRYk1nWBNrcaE4BqScm1P6XVWy97fsC1hhBwhRSeyWKz6YDKhZw7VFGd` (hourly No, $20 paid) |
| 6 | Auto-renew toggle | PASS | off: chain cap 0 (`2aAkaePGjxErkF9PH67p8efCtLb9QmaoUxRFgMbUmWmG4sRCDvYRktKmmxw31QkPp7aa1TWjNC9uArj9waYJEvbd`); on: cap 16.80 (`5hs378mFEwPFUMZMfXA6bCA6uUfAY58gRcd4FQY4AMjG6h7MFmSHrqxwYRVCqZ8Ad6YwQmr873tvBTLNmf27Kbz3`) |
| 7 | Withdraw | PASS | deposit $100 `64Enmfv8Xbp43Fx6FWwoDvHGyjFCAziepT5ir1Mx5ArPCBwBzxsHLDBp9KkERnrpBSfAGrxKmfGDPBhRLyBZJnL2`, withdraw $100.01 `3HBkcKBH5qURLh6gi23V2MnHFkbTUJnU2JSa9VotSynnUigCCTpB4UPorjAguvXCE9MVEBYx2Aj6xwyRJRqMjizG`; collateral 0 after |
| — | "demo" never shown (PM condition for DEMO_MODE) | PASS so far | Markets lists no 10-minute series; the ticket shows it only as a time ("11:50 4m 21s", "12:20") |

### 3a: ticket readings, notional $500 (old build)

| ticket | min. margin without → with | liquidation without → with | protection | you pay now |
|---|---|---|---|---|
| SOL 5x | $50.00 → $49.36 | 59.50 → 48.72 | 80 × below 60.40 Fri, $0.80 | $103.27 |
| SOL 10x | $50.00 → $49.06 | 66.98 → 51.09 | 118 × below 60.40, $1.18 | $53.28 |
| SOL 15x | $50.00 → $33.01 | max 10x → 58.75 | 80 × below 64.80, $1.60 | $38.21 |
| SOL 20x | $50.00 → $25.00 | max 10x → 59.98 | 80 × below 66.60, $5.60 | $33.35 |
| BTC 5x | $24.81 → $17.17 | 48,159 → 43,654 | 41 × below 56,000, $2.87 | $103.11 |
| BTC 10x | $24.81 → $17.17 | 54,217 → 49,712 | 41 × below 56,000, $2.87 | $53.50 |
| BTC 15x | $24.81 → $17.17 | 56,236 → 51,747 | 41 × below 56,000, $2.87 | $36.96 |
| BTC 20x | $24.81 → $16.98 | 57,246 → 52,704 | 42 × below 56,000, $2.94 | $28.69 |

### Ticket vs chain

| order | ticket | chain |
|---|---|---|
| 3b SOL 20x long | margin $25.00, liq 59.91, 7.039 SOL, 80 × below 66.60 Fri $5.60, you pay $33.68 | IM 24.98 (shared engine on chain state), liq 59.907, 7.039 SOL, 80 YES below 66.60 4 Dec 08:00Z, deposit $33.69 |
| 4b BTC 10x short | margin $24.73 → $21.71, liq 63,520 → 67,976, 43 × above 63,400 $0.86, 0.0084 BTC, you pay $53.23 | `ProtectedOpened` IM 24.730 → 21.712, liq 67,976, 43 YES above 63,400, −0.0084 BTC, deposit $53.22 |
| 3c SOL 20x long (new) | $100.00 margin, "not possible without protection (max 10x)", liq 55.47, protection $22.26 (below 63.80 Fri), 29.002 SOL, you pay $135.85 | `ProtectedOpened` IM 99.997 (199.99 without), liq 55.473, 150 × 5¢ + 246 × 6¢ = $22.26, 29.002 SOL, deposit $135.84 |
| 5 SOL 5x short + 10-minute protection (Pro, wallet B) | margin $50.00 → $25.00, liq 80.80 → 91.41, 88 × above 70.80 at 12:20 = $4.40, from wallet $107.55 | `ProtectedOpened` IM 49.999 → 24.999, 88 YES @ 5¢, −7.111 SOL, deposit $107.547699 (`55dNTwvRizJcqDy2kaLbtgnP1hfYmDweCf4nCqBMt35pnLN95uh2V7XiZnaSvyewHhQXCuEbQHY7WPhwetcX5WUt`) |

### Step 5

- 05:14Z (wallet B, Pro): SOL short with 10-minute protection, 88 × "SOL above 70.80 at 12:20" (above). Auto-renew was on by
  default; the keeper rolled the leg at 05:17:33Z (T − 147 s) to the 05:30Z market, same strike. Auto-renew was switched
  off at 05:23Z (`3UVofJ4UPrqPe79bVXLJ2nFhwS5bKMhwr2ntLdR587kkDtP2G4eBJcvhrQGcNjGeUPbHHRbVWT1aoBqp4Wy6Xeqs`), so the leg settles
  at 05:30Z. SOL was 69.9 at 05:20Z: it pays nothing.
- 05:24Z (wallet B, Markets): 20 No on "SOL above 70.50 at 13:00" for $18.00, pays $20 at 06:00Z if SOL ≤ 70.50
  (`JafuTaY2F3HY5Jot95M1jbjsUjQFZLvtbcsHT5BPeToJDLuk1GSwo5DcRXzEGo9rgKshn5kkbKyHB2j7o2H5dAn`). This is the payout to look
  for in History after the keeper claims.
- The ticket offers only out-of-the-money protection, so a 10-minute contract bought there rarely pays; the hourly
  No above is the reliable payout check.
- Keeper roll at 05:17:32Z: `43M1hsUcsVUh9VQi1KYDozdThu9rv33ZF7cmhVAN3NiyXkKNna5fh5dRf4wASzzvfoRyCbTj3XDYEVDjScVXJ3x2`.
- 05:30Z: the keeper settled SOL at 68.62 (landed 05:31:09, 50 s after expiry: its Pyth reads got public-RPC 429s, fixed
  in `dc4864b`) and claimed at 05:31:59: the 88 Yes paid nothing.
- 06:00Z: settled at 67.79; the keeper claimed at 06:01:36: 20 No paid $20.00. Chain: legs empty, collateral
  102.8975 − 18.00 + 20.00 = 104.8975.
- History, profile A: "Settled: SOL above 70.50 at 13:00. It settled on 67.79, a price published 32 s after its time.
  You held 20 No: paid $20.00." and "Settled: SOL above 70.80 at 12:30. … You held 88 Yes: nothing paid.", plus the buy
  and the faucet. **PASS.**
- History, profile B (same wallet, second browser): only the two settlement rows (the keeper's claims). The user's own
  actions (faucet, the Pro open, the hourly buy) never appear there (F6).

## Findings

| # | for | finding |
|---|---|---|
| F1 | ab-web | deposit differs from "You pay now" by 1¢ (old build +1¢: $33.69 vs $33.68; new build −1¢: $135.84 vs $135.85) |
| F2 | ab-web | Portfolio "Close" is one click with no confirmation, then sends a second transaction withdrawing all free cash without saying so; leaves ~$0.017 dust |
| F3 | ab-web | History doesn't list auto-renew on/off |
| F4 | ab-web | one cold load of /trade showed "READING THE PRICE…" for ~60 s (old build); later loads 2–45 s; new build 3–4 s in a fresh profile, up to 40 s once in profile A |
| F5 | ab-web | a 10-minute contract's cost is shown per day ("864% a day", "210% a day"): meaningless at that length |
| F6 | ab-web | History on a second browser signed into the same wallet (B): "Nothing has happened yet." before any settlement; after it, only the keeper's claim rows. The user's own actions show only in the browser that made them (A). The wallet has fewer than 10 transactions, so the 30-transaction window is not the only cause. Positions, Protection and Contracts are right in both |
| F7 | ab-web | History in profile A never lists the protected short opened from **Pro** (`55dNTwvR…`, same instructions as Simple's opens, in the owner's signature list) nor the keeper's auto-renew roll |
| F8 | ab-web + ab-bots | closing the 3c position sold only 150 of 396 protection contracts, at 1¢ (bought 5–6¢): the MM's only bid on that rung was 150 @ 1¢. The 246 left are shown correctly under Contracts, but the close and History don't say so. Proposal (MM): bid back protection the MM is short at ≥ 90% of model, up to its short size. Awaiting the PM |

My own script error: one SOL 5x order (04:46Z, `2PKZjHW36nLJ9Yz95XkLE7oKekWd1fFJpXcA5JcwkjZQCzc81S7bZrp2mzhrwSvPiHbXPkq6HHSfWHmZaNzX3MMV`) went out with Protect off
(the button read "Open long"); closed at 04:47Z. Not an app bug.

## Bot-side issues found during the run (fixed)

| commit | what |
|---|---|
| `1d93c0e` | 11:46 WIB protection-no-ask: a failed read (public-RPC 429) skipped a book's refresh; refresh lead now follows the tick; quotes with < 10 s of life pulled (6035 OrderExpired) |
| `59a5061` | 12:23 WIB protection-no-ask: rungs briefly superseded (BTC crossing a ladder gap) and new re-centred rungs waited behind older changes; empty books that should be quoted now go first. Alert RECOVERED 05:37:08Z; the 30 clear minutes were not confirmed before the pause |
| `68dea7d` | 10-minute series: 2 strikes out of the money per side (a long had no 10-minute expiry at 05:13Z) |
| `3ce377f` | docs pages: "Predict" → "Hourly (Markets)" |
| `d1e6c5b` | host sleep 05:38–05:46Z: dead sockets for ~3 min after the wake; services now exit on a wall-clock jump and the supervisor restarts them with fresh connections. Alerts after the sleep RECOVERED 05:47–06:01Z |
| `dc4864b` | a read the public RPC refuses with 429 goes once to Helius (05:30Z settlements landed 50 s late) |

## DEMO_MODE cost (first hour, 04:26–05:26Z, from chain)

- Keeper: 166 tx/h (73 before) → about +2.2k Helius credits/day. MM 1,125 tx/h (1,133 before; pacing-capped).
- Keeper SOL 1.5111 (04:25:38Z) → 1.3126 (05:10Z); 10-minute rent float 6–14 markets × 0.0220 SOL, returned on close.
  ab-program added 0.3 SOL at 05:14Z (`5h1XHGRQj4NptMcWW2cu58KJFjrKYjSe9k5W1mNeqgVav76AxVZCNznu8yrasANZKP4Jkoj7DN4mSbfDPJy9L5Wu`).
