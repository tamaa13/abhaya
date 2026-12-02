# Abhaya web

The frontend of Abhaya: SOL and BTC perps on Solana where protection sits in the same margin account, so it lowers your
margin and moves your liquidation price away. Next.js 16 (App Router), React 19, Tailwind 4, TypeScript.

```bash
pnpm install
pnpm dev        # http://localhost:3200
pnpm test       # engine mirror: 8 tests
pnpm typecheck
```

## Pages

| route | what |
|---|---|
| `/trade/sol`, `/trade/btc` | the ticket: long/short, size, leverage, the Protect switch, and the same order priced without and with protection (margin, liquidation price, room, cost per day, payoff) |
| `/predict` | hourly outcome markets, standalone |
| `/portfolio` | equity, margin, positions, protection countdown and auto-renew, history |
| `/` | landing: first-visit loader, hero (a still for now; the scroll film is not rendered yet), the problem in numbers, the same order priced twice |

## One engine for every number

The app does no margin math of its own. `src/lib/engine/margin.ts` and `model.ts` re-export `@abhaya/shared`
(`bots/shared/src`), the float mirror of the program's fixed-point margin engine that the bots also use, kept in step
with the Rust code by cross-check vectors there. `src/lib/engine/engine.test.ts` asserts the web's functions are the
shared ones (same function objects, not copies). `tsconfig.json` and `next.config.ts` alias three modules from the repo:

| alias | source | used for |
|---|---|---|
| `@abhaya/shared` | `bots/shared/src` | margin, equity, liquidation price, fair value, ladders, expiry schedule, realized vol |
| `@abhaya/bots/keeper/plan` | `bots/src/keeper/plan.ts` | which outcome markets the mock lists (the keeper's own series table) |
| `@abhaya/bots/mm/quotes` | `bots/src/mm/quotes.ts` | what the mock's books quote (the market maker's own quote function) |

What `web/` decides itself, in `src/lib/engine/quote.ts`, is only what to price: the protection is YES on a listed
"below K" market for a long ("above K" for a short); the count is the fewest contracts that make the order admissible
at the margin posted and move liquidation twice the engine's scenario range further away (SOL 15%, BTC 7.5%), capped
at four times that range in payout; the default strike is the cheapest listed one that manages both.

## What is mocked today

Nothing in this app talks to Solana yet. Every item below is a stand-in, and each file says so at its top.

| what | stand-in | file | replaced by |
|---|---|---|---|
| wallet and margin account, orders, settlement, liquidation, auto-renew | kept in the browser's localStorage behind the `AbhayaClient` interface; orders fill level by level against the mock books and fail whole if the book or the margin check cannot take them; "signatures" start with `mock:`; funding is not simulated | `src/lib/client/mock.ts` | `src/lib/client/chain.ts` against the program (`NEXT_PUBLIC_ABHAYA_CLIENT=devnet`) |
| which outcome markets exist | the keeper's listing rules run in the browser; ladders are centred on the current price (on-chain they are fixed when listed) | `src/lib/venue/sim.ts` | the program's Market accounts |
| order books | the market maker's quote function at zero inventory and zero oracle confidence | `src/lib/venue/sim.ts` | the books inside the Market accounts |
| σ per asset | 30-day realized vol of Coinbase hourly closes, computed like the bots' vol service (`/api/sigma`); 0.737 / 0.582 if that route is down | `src/app/api/sigma/route.ts`, `src/lib/engine/params.ts` | the program's Config (`sigma_bps`) |
| live prices | Coinbase public market data through `/api/prices` | `src/app/api/prices/*` | the program's oracle (Pyth) |
| sign-in and wallet | a demo session with a placeholder address; no Privy, no wallet, no signing | `src/lib/session.ts` | Privy (email, embedded Solana wallet, Solflare/Phantom) |
| faucet | adds $1,000 to the mock wallet | `src/lib/client/mock.ts` | the program's `faucet` instruction through a server relay |

Known differences between the mock and the program, beyond the above: auto-renew rolls into the next expiry of the same
series (the keeper rolls into the nearest next Protect expiry); a close always completes (beyond the book's depth the
mock fills the rest at the last level); perp taker fee 5 bps and liquidation fee 1% are the proposed values.

## The 10 Oct 2025 evidence

There is no replay feature (removed 2 Dec 2026: the app is for trying hands-on). The landing still quotes that night
as static evidence. `src/content/oct10-2025.json` holds real one-minute SOL and BTC candles for 10 Oct 2025,
19:40–23:40 UTC, and the 30-day realized volatility up to the event, cut from ab-bots' Coinbase fixture by
`scripts/cut-oct10.mjs`. `src/lib/evidence/oct10.ts` asks the app's own ticket what it would have offered at 20:00 UTC
(same `quote()` as the Trade page, same listing and quote rules, the shared engine), then runs the night's prices past
the two accounts. The landing's copy is generated from the result, whatever it is. It is an engine preview, not
on-chain transactions. With the rules in this tree: a 10x long of 2.433 SOL at 205.44 is liquidated at 20:59 UTC at
194.63 without protection; with 80 contracts of "SOL below 190 at 08:00 UTC" ($3.00, 0.60% of the position) its
liquidation price is 163.48 and it stays open through the 176.85 low. Those protection figures follow the keeper's
listing constants and the market maker's quote constants, so they move when ab-bots changes either.

The "$19 billion liquidated" figure is attributed to CoinGlass in the text but is not yet linked to a source page.
To do before submission.

## Design

Tokens, type scale, rules and motion come from the Canary Court site (same owner). Fonts: Apfel Grotezk (SIL OFL,
`src/fonts/OFL.txt`) and Erode (served by Fontshare).

The hero photograph (`public/hero/wick.webp`) is rendered by `assets/blender/hero.py` (Blender 5.2, Cycles): the real
SOL tape of 10 Oct 2025 as a machined strip, a dark plate at the unprotected liquidation level and a brass rail at the
protected one. The script reads ab-bots' fixture and imports materials and lights from the Canary Court repo, so it
does not run from this repo alone yet. `concepts*.py` are earlier, rejected rounds.
