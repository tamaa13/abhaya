---
title: Off-chain architecture
group: Operate
order: 10
description: The small services that keep Abhaya's markets alive, and exactly what each one is allowed to do on-chain.
---

Abhaya's rules live on-chain: margin, matching, settlement and liquidation are all decided by the Solana program. A few small services off-chain keep the markets alive. They list markets, post prices, settle on time, and quote both sides so there is always someone to trade with.

None of them can move user funds or override the program. Each one only sends ordinary program instructions, and the program checks every one. Most of them could be sent by anyone.

## The services at a glance

| Service | In one sentence | What it does on-chain |
|---|---|---|
| **Keeper** | The janitor and the referee. | Lists markets, settles them at expiry with the Pyth price, cranks hourly funding, liquidates unhealthy accounts, rolls opted-in protection, prunes expired orders, and closes finished markets to reclaim rent. |
| **Market maker (MM)** | The counterparty that is always there. | Posts bids and asks on every perp and outcome book from its own sub-accounts, and refreshes them as the price moves. |
| **Vol updater** | Keeps the volatility input current. | Posts each asset's σ (30-day realized volatility of hourly closes) every hour. |
| **Watchdog** | The alarm. | Nothing. It only reads the other services' status and raises an alert when one is down or stale. |
| **Relay** (web app) | Pays the network fee, so users need no SOL. | Adds only the fee-payer signature to transactions the user built and signed as owner. It never signs as an owner and cannot move user funds. |

```text
            Pyth sponsored price accounts (SOL, BTC)
                          │ read
   ┌───────────┬──────────┼────────────┬─────────────┐
   ▼           ▼          ▼            ▼             │
 keeper       MM      vol updater   web app ── relay │
   │           │          │            │             │
   └───────────┴──────────┴────────────┘             │
                     │ instructions                  │
                     ▼                               │
            Abhaya program (devnet)  ◄───────────────┘
                     ▲
                     │ reads only
                 watchdog (state files of the services above)
```

## How they run today

The keeper, market maker and vol updater run on one machine together with the watchdog, in a terminal multiplexer session. Each one runs in its own restart loop: if it crashes, it comes back after 5 seconds, then 10, 20 and so on, up to 5 minutes between tries. One command starts, stops or reports on all of them. Logs rotate at 20 MB.

When a second machine exists, the same services run there in **standby** mode. The standby keeper does everything 15–30 seconds after the primary would, so it only acts when the primary did not. The standby market maker quotes only after the primary has been silent for 2 minutes. See [Keeper and market maker](/docs/operate-keeper-mm) for how that works and what it does not cover.

## What each service touches on-chain

### Keeper

The keeper signs as the program's configured keeper key.

| Job | When | Instruction | Who may send it |
|---|---|---|---|
| List outcome markets | Hourly (Markets): next hourly expiry, 5 strikes per asset. Protect: daily and weekly, 8 strikes per asset at fixed distances from spot. | `init_market` | keeper key |
| Re-centre the protection ladder | Whenever a ladder target has no rung within half a step (SOL 1.25%, BTC 0.625%) | `init_market`, and `close_market` for rungs that left the ladder with no open position | keeper key |
| Settle | On the first Pyth update at or after expiry, watched every second | `settle_outcome` (only the configured price account is accepted) | anyone |
| Claim and close | After settlement | `claim` for every holder, then `close_market` | anyone / keeper key |
| Funding | Once per hour per perp | `crank_funding` | anyone |
| Liquidate | When an account's equity falls below its maintenance margin | `liquidate` for each of its perps, then `resolve_bankruptcy` if it ends short of cash | anyone |
| Roll protection | For legs whose owner opted in, from the start of the roll window | `roll_protection` (same strike, next expiry) | keeper key |
| Prune expired orders | Every 5 minutes | `prune_expired` | anyone |

### Market maker

The market maker signs with its own owner key. It quotes from one sub-account per market, so a problem on one book cannot affect the others.

- **Perps (SOL-PERP, BTC-PERP):** 4 price levels per side around the Pyth price, within the program's price band.
- **Outcome books:** 3 levels per side around the model value of each contract.
- Every quote set carries an expiry. If the market maker stops, its quotes stop filling on their own (perps after 3 minutes, outcome books after 10 minutes, and never in the last 2 minutes before expiry).
- Instructions: `place_orders_with_expiry` (with `cancel_all` in the same transaction); `faucet` and `deposit` to top up its sub-accounts with devnet test USDC.

### Relay (web app)

The web app's relay is a server route (`/api/relay`) that holds a fee-payer key.
- **How a transaction goes through:** the user builds the transaction with the relay as fee payer and signs it as owner. The relay checks it, adds only the fee payer's signature, and sends it.
- **What it accepts:** only this program's user instructions: `init_user`, `faucet`, `deposit`, `withdraw`, `place_order(s)`, `place_protected`, `cancel_order` / `cancel_all` and `set_auto_roll`. Its key may appear only in the fee-payer and rent-payer slots, with exactly one other signer.
- **What it can't do:** it never signs as an owner, holds no user funds and cannot move them.
- **Resends:** re-posting the same signed bytes is safe, because it is the same transaction.
- **Late settlement:** a second route (`/api/settle`) sends the permissionless `settle_outcome`, plus `claim` for the caller's position, for a market left unsettled past its time. Again it only pays the fee.

### Vol updater

Once an hour it reads 720 hourly closes (30 days) from Coinbase, or from Binance if Coinbase is unreachable, and computes realized volatility. It posts it with `set_sigma` when it moved by 2% or more, or when the value on-chain is 50 minutes old, so in practice every hour. The program refuses risk-adding orders when σ is older than 6 hours, so this service matters even though it sends only a few transactions a day.

### Watchdog

It reads each service's small status file every 30 seconds. It raises an alert, once per incident, when:
- a service has been down for more than 5 minutes;
- the keeper has not ticked, the market maker has not quoted, or the health logger has not written, for 5 minutes;
- σ on-chain is older than 5 hours;
- the keeper's SOL balance drops below 0.3.

It sends a line to the operators' inbox and a desktop notification, and a "recovered" line when the incident clears.

## Where prices come from

Every service reads the same Pyth **sponsored** price accounts on devnet, the ones the program itself is configured with:

| Asset | Price account | Update cadence |
|---|---|---|
| SOL | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` | ~32 s |
| BTC | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` | ~65 s |

No service ever enters a price by hand. If a settlement is late, it still uses a Pyth price and the program records a `late` flag.

## Interfaces and versions

The bots carry the program's interface description (IDL) for each version and switch at the moment the program is upgraded. Each switch is tested against the exact program build on a local validator first. The current program interface is v0.5. Its additions are order expiry, `prune_expired`, and a roll window of up to 6 hours.
