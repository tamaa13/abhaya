---
title: Keeper and market maker
group: Operate
order: 20
description: How the keeper and the market maker behave, how they fail over, what can still go wrong, and how to run your own keeper.
---

## In plain English

The **market maker** always shows a price to buy and a price to sell, on every perp and every outcome market. Its prices sit close to a model of what each contract is worth. They widen a little when risk is high, and they are never absurd. Every quote it places has an expiry, so if the market maker stops, its old prices stop being usable within minutes.

The **keeper** does the chores the program needs someone to trigger:
- lists new markets;
- settles them with the Pyth price at expiry;
- charges hourly funding;
- liquidates accounts that run out of margin;
- rolls protection forward for users who asked for it;
- cleans up.

Most of those chores are **permissionless**: anyone can send them, and the program checks everything. So the system does not depend on trusting the keeper, only on someone being awake.

Both can run on two machines at once. The second keeper stays a step behind and acts only if the first one did not. The second market maker quotes only while the first one is silent.

## Market maker

### Perps

| | SOL-PERP | BTC-PERP |
|---|---|---|
| Levels per side | 4 | 4 |
| Size per level | 25 / 35 / 40 / 50 SOL | 0.03 / 0.04 / 0.05 / 0.06 BTC |
| Half-spread at the best level | the larger of 5 bps and 1.5 × Pyth confidence | the larger of 3 bps and 1.5 × Pyth confidence |
| Extra distance per level | 5 bps | 4 bps |
| Inventory limit (the side that grows it shrinks to zero) | 1,500 SOL | 2 BTC |
| Mid shift at the limit | 20 bps | 12 bps |
| Program price band around the oracle | ±5% | ±2.5% |

- Quotes are centred on the Pyth price and skewed against inventory. The worst level, with the full skew, is about 0.5% (SOL) and 0.35% (BTC) from the oracle, far inside the program's band.
- Requoted when the quote set changes (at most every 10 s), and **re-placed at least every 60 s** even when nothing changed. That is the heartbeat a standby market maker watches.
- Every quote expires **180 s** after it is placed.

### Outcome books

The model value `v` of a YES contract is the lognormal probability that the asset finishes above (or below) the strike, using the on-chain σ.

| Rule | Value |
|---|---|
| Levels per side | 3: 150 / 250 / 400 contracts, 1¢ apart |
| Half-spread `e` | 0.5¢ + 1.5 × \|Δ\| × S × σ × √(45 s) + \|Δ\| × Pyth confidence |
| Cap on `e` | 3.5¢ while expiry is 10 min or more away, widening to 6.5¢ at 2 min before expiry |
| Best ask / best bid | `v + e` / `v − e`, with the ask at least 5% above `v` and the bid at least 5% of `1 − v` below it; rounded outward to the 1¢ tick |
| Price limits | 1¢ to 99¢. A side that would fall outside is quoted at the limit (YES bid 1¢ = NO ask 99¢, or YES ask 99¢), never left blank |
| Last 2 minutes before expiry | no quotes |
| Quote life | 600 s (re-placed 60 s before expiry); in the last 10 min, 60 s (re-placed every ~40 s) and never past T − 2 min |
| Requote | when the quote set changes, at most every 30 s per book |

What a trader sees:
- **Near the money, more than 10 minutes out:** a spread of about 8¢, so YES ask + NO ask ≈ $1.08.
- **In the last minutes:** up to about 15¢.
- **Far from the money:** 1¢ / 2¢, or 98¢ / 99¢.

The audit script `scripts/books.ts` prints the spread and the ask sum for every hourly rung.

### Roll-close quotes

When a user has opted in to auto-roll, the keeper sells their expiring contracts and buys the same strike in the next expiry. The program refuses to sell below 90% of the model value, so that a keeper which also runs the market maker cannot dump a user's position cheaply.

To make sure that sale always finds a buyer, the market maker rests a dedicated quote on the expiring market, from 2 minutes before the roll window opens:
- a bid for YES holders, or an ask for NO holders;
- for exactly the opted-in size;
- at **94%** of model value.

The keeper sells at no less than **92%**. So 90% (program) < 92% (keeper) ≤ 94% (market maker), and the sale clears.

### Send pacing

The market maker sends at most **0.4 transactions per second**. In each 20 s tick, perps and outcome books in their last 15 minutes are always handled first. At most 10 other books are requoted per tick; the rest catch up on the next ticks.

## Keeper

The keeper ticks every **30 s**.

| Job | Rule |
|---|---|
| Settlement | A separate watcher polls the configured Pyth price account **every second** from expiry. It settles on the first update with a publish time at or after expiry, with a priority send. If that update is more than 120 s after expiry, the program marks the settlement `late`. The 30 s tick picks up anything the watcher missed after 180 s. |
| Hourly listing (Markets) | The next hourly expiry, 5 strikes per asset around spot. A 10-minute series, 3 strikes per asset around spot, runs alongside it. |
| Protection listing | Daily (08:00 UTC) and weekly (Friday 08:00 UTC). 8 strikes per asset at fixed distances: SOL ±5 / 7.5 / 10 / 15%, BTC ±2.5 / 3.75 / 5 / 7.5%, rounded to about 0.25% of spot. |
| Re-centring | When spot moves half a step (SOL 1.25%, BTC 0.625%), the missing target strikes are listed. Rungs left outside the ladder (SOL 2.5–20% from spot, BTC 1.25–10%) with no open position are closed after the market maker pulls its quotes, never within 6 minutes of expiry. |
| Funding | Once per hour per perp. |
| Liquidation | Accounts whose equity is below maintenance margin, worst first, at most 5 per tick. Every perp of the account is liquidated; if it ends short of cash, `resolve_bankruptcy` covers the deficit (insurance, then socialized loss, then bad debt). |
| Auto-roll | From the first tick inside the program's roll window (the last 6 hours or the last quarter of the market's life, whichever is shorter), into the same strike at the next expiry. A skipped roll (for example, cost above the user's cap) is retried every tick until 5 minutes before expiry. The target market is listed 30 minutes before the window opens if it does not exist. |
| Expired orders | `prune_expired` every 5 minutes. |
| Cleanup | Settled markets are claimed for every holder, then closed to return their rent. |
| SOL alert | Below 0.3 SOL. |

## Failover

### Two keepers at once

Every keeper action is idempotent on-chain: a market can be settled once, an account can only be liquidated while it is unhealthy, and a leg can only be rolled once. Every transaction is simulated before it is sent, so a duplicate usually fails in simulation and costs no fee.

The keeper recognises these "already done" answers (for example `AlreadySettled` or `NotLiquidatable`), logs them as such, and leaves that job alone for 60 s.

A keeper started with `--role standby` waits **15–30 s** before each action, so a live primary nearly always acts first. This was tested on devnet with a standby next to the primary for 5.5 minutes: every duplicate failed in simulation. The only remaining cost is a same-slot race, in which the second transaction lands and fails for one fee (5,000 lamports).

### A standby market maker

A market maker started with `MM_ROLE=standby` uses **its own sub-accounts**, never the primary's. It watches the primary's perp orders, which are re-placed at least every 60 s:
- after **120 s** with no new primary orders, it starts quoting;
- as soon as fresh primary orders appear, it cancels its quotes and steps down.

In a local test with the primary killed, the standby took over 120 s after the primary's last quote, and stepped down 3 s after the primary restarted. By default the standby quotes perps only, because quoting every outcome book from its own sub-accounts costs about 0.008 SOL of rent each.

## Failure modes

| What breaks | What covers it | Residual risk |
|---|---|---|
| A service crashes | Its restart loop brings it back (5 s, doubling to 5 min). The watchdog alerts after 5 min. | A crash loop is alerted, not fixed. |
| A service hangs (alive but idle) | Watchdog: keeper with no tick, market maker with no quote, for 5 min. | Restarted by hand. |
| The machine sleeps, loses network or shuts down | A second machine in standby. Market-maker quotes expire on their own (3 min perps, 10 min outcome books). | Without a second machine: no settlements until it returns (then they are marked `late`), no liquidations (losses can grow into bad debt), no rolls, and no alerts, since the watchdog runs on the same machine. |
| Keeper down, standby keeper running | The standby acts 15–30 s later. Duplicates fail in simulation. | One fee per same-slot race. |
| Market maker down, standby running | The standby quotes perps after 2 min of silence. | Up to ~3 min without fresh quotes; outcome books are not covered by default. |
| Public RPC rate limits | Cached reads, retrying sends, a tick that stops early when it cannot read the markets. | Settlement can land later; on 2 Dec one BTC settlement landed 52 s after its price update. |
| Send RPC (Helius) down or limited | Sends fall back to the public RPC. | Tighter limits there. |
| Pyth feed stops | The market maker pulls quotes when the price is older than 90 s (SOL) or 120 s (BTC). The keeper waits for the first update at or after expiry. | No hand-entered price is ever used, so settlement waits. |
| σ not refreshed | The watchdog alerts when σ on-chain is older than 5 h. Coinbase falls back to Binance. | After 6 h the program refuses new risk-adding orders. |
| Keeper runs out of SOL | The watchdog alerts below 0.3 SOL. Rent comes back as markets close. | Listings and settlements fail if it runs dry. |
| An auto-roll costs more than the user's cap | Retried every tick until 5 min before expiry; the web app shows "Protection didn't renew". | The protection lapses; the old contracts settle normally. |
| Program upgrade changes the interface | Both versions are carried and switched at the upgrade, after a test against the exact build. | A brief restart gap (about 30 s on 2 Dec). |

## Run your own keeper

Settlement, funding, claims, liquidation, bankruptcy resolution and pruning are **permissionless**: any wallet can send them. Listing, closing and rolling need the program's configured keeper key.

| Instruction | Who may send it |
|---|---|
| `settle_outcome` (with the configured Pyth price account only) | anyone |
| `claim` | anyone (pays the holder, not the sender) |
| `crank_funding` | anyone |
| `liquidate` | anyone, from a sub-account that takes over the position |
| `resolve_bankruptcy`, `prune_expired`, `cancel_unbacked` | anyone |
| `init_market`, `close_market`, `roll_protection`, `set_sigma` | the configured keeper key |

To run the permissionless part with your own devnet wallet:

```sh
cd bots && pnpm install
# a devnet keypair with a little SOL (fees, ~0.01 SOL of sub-account rent), saved with chmod 600 at:
#   ~/.config/abhaya/bots/keeper.json
SOLANA_RPC_URL=https://api.devnet.solana.com ENGINE=anchor ABHAYA_IFACE=0.5 \
  KEEPER_PERMISSIONLESS=1 KEEPER_TICK_MS=30000 pnpm keeper
```

It settles markets on the first Pyth update after expiry, cranks funding, claims for holders, liquidates unhealthy accounts (it funds a liquidator sub-account with devnet test USDC from the faucet), resolves bankruptcies and prunes expired orders. If the official keeper got there first, your attempt fails in simulation and costs nothing. Add `--role standby` to make that the norm.

## Transaction and credit budget

The bots send transactions through a Helius endpoint (1 credit per send, free plan: 1M credits a month and 1 send per second, shared with the web relay) and read from the public devnet RPC (no credits).

| Service | Send pacing | Ceiling per day | Measured (2 Dec 2026, 17:08–18:08Z) |
|---|---|---|---|
| Market maker | 0.4 tx/s | 34,560 | 1,306 tx/h ≈ 31,000/day |
| Keeper and vol updater (one key) | 0.2 + 0.05 tx/s | 21,600 | 33 tx/h ≈ 800/day (σ is posted hourly: 2 of those 33) |
| **Total** | 0.65 tx/s | 56,160 | **≈ 32,000/day**, within the 80,000/day budget |

The market maker runs close to its pacing ceiling: books near the money are requoted on most Pyth updates, and expiring quotes are refreshed before they lapse. The measured hour also includes three market-maker restarts, each of which re-places every book. The remaining 0.35 sends per second of the shared limit are left for the web relay.
