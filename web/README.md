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
| `/replay` | the 10 Oct 2025 crash, the same position run without and with protection. Labelled as a replay |
| `/` | landing: first-visit loader, hero (a still for now; the scroll film is not rendered yet), the problem in numbers, the same order priced twice, replay teaser |

## What is mocked today

Nothing in this app talks to Solana yet. Every item below is a stand-in, and each file says so at its top.

| what | stand-in | file | replaced by |
|---|---|---|---|
| margin account, orders, settlement, liquidation, auto-renew | kept in the browser's localStorage; orders fill at the shown price; "signatures" start with `mock:` | `src/lib/account/mock.ts` | the program's TS client |
| margin maths (scenario margin, outcome model, liquidation price) | a TypeScript mirror of DESIGN.md §4 | `src/lib/engine/*` | values read from the program |
| engine parameters | assumed here, not confirmed by the program: sigma SOL 0.70 / BTC 0.45, haircut 10%, maintenance 50% of initial, maker spread $0.01 per contract, protection size = notional × scenario range × 1.3, strike steps 2.5% / 1.25% | `src/lib/engine/params.ts` | Market accounts |
| live prices | Coinbase public market data through `/api/prices` | `src/app/api/prices/*` | the program's oracle (Pyth) |
| sign-in and wallet | a demo session with a placeholder address; no Privy, no wallet, no signing | `src/lib/session.ts` | Privy (email, embedded Solana wallet, Solflare/Phantom) |
| faucet | adds $1,000 to the mock account | `src/lib/account/mock.ts` | a devnet mint through a server route |

## The replay

`src/content/replay-2025-10-10.json` holds real one-minute SOL and BTC candles for 10 Oct 2025, 19:40–23:40 UTC, cut
from ab-bots' Coinbase fixture by `scripts/replay-fixture.mjs`. The two outcomes shown (liquidated / still open) are
computed by the engine mirror with the parameters above; they are not on-chain transactions. With those parameters a
10x SOL long opened at 20:00 UTC is liquidated at 20:59 UTC without protection and stays open with it; a 20x BTC long
is liquidated at 20:56 UTC without protection and at 21:17 UTC with it, and the page says so.

The "$19 billion liquidated" figure (landing and replay) is attributed to CoinGlass in the text but is not yet linked
to a source page. To do before submission.

## Design

Tokens, type scale, rules and motion come from the Canary Court site (same owner). Fonts: Apfel Grotezk (SIL OFL,
`src/fonts/OFL.txt`) and Erode (served by Fontshare).

The hero photograph (`public/hero/wick.webp`) is rendered by `assets/blender/hero.py` (Blender 5.2, Cycles): the real
SOL tape of 10 Oct 2025 as a machined strip, a dark plate at the unprotected liquidation level and a brass rail at the
protected one. The script reads ab-bots' fixture and imports materials and lights from the Canary Court repo, so it
does not run from this repo alone yet. `concepts*.py` are earlier, rejected rounds.
