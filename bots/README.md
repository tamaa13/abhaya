# Abhaya bots

Off-chain services for Abhaya, written in TypeScript and run on Node 24 with pnpm:

| Service | What it does | Entry |
|---|---|---|
| **keeper** | Lists outcome markets on schedule (Predict hourly; Protect daily + weekly; 10-minute demo series with `DEMO_MODE=1`). Settles them at expiry with the Pyth price, cranks hourly funding, scans for liquidations, auto-rolls opted-in protection, re-centres the protect ladder (closing superseded empty rungs), and closes settled markets to reclaim rent. | `src/keeper/main.ts` |
| **mm** | Market maker. Quotes SOL-PERP and BTC-PERP around Pyth with inventory limits, and quotes every outcome book around the lognormal fair value ± a spread. | `src/mm/main.ts` |
| **vol** | Posts σ per asset: 30-day realized vol of hourly closes. | `src/vol/main.ts` |
| **@abhaya/shared** | Pure math that `web/` imports too: outcome fair value, margin credit, the reference scenario margin, realized vol, strike ladders, expiry schedule and Pyth feed IDs. | `shared/src/index.ts` |

## Status (be precise about what runs today)

- **Against the real program on a local validator (`ENGINE=anchor`):**
  - [Run 1](docs/localnet-run-1.md): the full outcome lifecycle. List → quote → `place_protected` (IM 36.07 → 18.03 USDC) → settle on time and late → claim (+10 USDC) → close.
  - [Run 2](docs/localnet-run-2.md): same cash and leverage, then a −8% move. The unprotected account is liquidated; the protected one is untouched. The program's numbers equal the keeper's pre-filter.
- **Devnet (program 27b24ce, since 2 Dec 2026 14:57Z):**
  - keeper listing outcome markets ([tx](https://explorer.solana.com/tx/4SkeXTqP7JfiAMHrFx1fpqrH5JpmjzXKw8hYotMWRFRjc1yQHBg8nU4UUwm7CxkiBP941FAM14DFHPWcxp93axto?cluster=devnet));
  - MM quoting SOL-PERP and BTC-PERP ([tx](https://explorer.solana.com/tx/3jWD8ZwQZRszE4ABe6SkgEBmuDuZmQsRjDr57t4tqzs9hhPLjBw2reEn3QPHdXajeqWQN2kXUZp89ErFETnAEe61?cluster=devnet));
  - vol updater posting σ ([tx](https://explorer.solana.com/tx/21fCQBRuNVE7QNVbhLnx7CLeM59zwawuZCiusk3SseksxLnGLwGoMySFoVvr3CiQCpucBMHqAsijG9e9qy4Nrzvg?cluster=devnet)).
  - The MM quotes outcome books next, after the PM's OK (`MM_SCOPE`).
- **`--dry-run`:** every service also runs against real devnet prices with `SimEngine`, an in-memory stand-in for the program (see [Mocks](#mocks-and-fallbacks)). It does no matching and no margin.
- **Tests:** `pnpm test` runs 57 tests, covering:
  - the shared math, including a cross-check against ab-program's LiteSVM margin numbers;
  - keeper planning and settlement;
  - MM quoting;
  - the program layout and IDL-driven decoder;
  - the 10 Oct 2025 fixture numbers;
  - the cluster guard.
- **Auto-roll** is on (program v0.2+, same-strike rule since v0.3). Two opted-in legs were open on devnet at 16:25Z on 2 Dec 2026; no roll had been attempted yet.

## Quick start

```sh
cd bots
pnpm install
cp .env.example .env          # all optional for dry-run; never commit .env
pnpm test && pnpm typecheck

pnpm keeper --dry-run         # lists the upcoming ladders off live devnet prices (50 markets at 14:08Z on 2 Dec), then settles as expiries pass
pnpm mm --dry-run             # quotes the two perps (SimEngine has no outcome markets of its own)
pnpm vol --dry-run --once     # σ from Coinbase hourly closes

pnpm setup:keys              # keeper + mm keypairs in ~/.config/abhaya/bots (0600, outside the repo)
pnpm spike:pyth               # Pyth feed IDs, Hermes latest/historical (key), devnet sponsored feeds
pnpm sample:sponsored 90      # measure the sponsored-feed update cadence
pnpm fixture:oct10            # re-fetch the 10–11 Oct 2025 fixtures + cross-check report
```

Every service refuses to run unless the RPC's genesis hash is devnet or a local validator; mainnet and testnet are rejected (`src/lib/cluster.ts:18`). Logs are one JSON object per line.

## Running the devnet services (local supervisor)

The keeper, MM, vol updater, the twins health logger and a watchdog run on this Mac for now (Tama, 2 Dec 2026); a VPS comes later. They run in a dedicated tmux session, `abhaya-svc`, one window per service. Each window runs a restart loop, so the services keep going when the terminal or agent session that started them ends.

```sh
bots/scripts/svc.sh start        # start every service that is not running
bots/scripts/svc.sh status       # up/down, uptime, restarts, last tx and its age, keeper SOL
bots/scripts/svc.sh stop         # graceful stop (SIGINT), then the session is closed
bots/scripts/svc.sh restart mm   # one service (or all, without a name)
bots/scripts/svc.sh logs keeper  # follow one log
bots/scripts/svc.sh attach       # watch the windows (detach: Ctrl-b d)
```

- **After a reboot**, run `bots/scripts/svc.sh start` once. Nothing starts by itself, and no system settings (launchd, pmset, sleep) are changed.
- **Keeping the Mac awake** is not handled here: Tama runs his own `caffeinate`.
- **Restart loop** (`scripts/svc-run.sh`): after a crash the service restarts after 5 s, doubling up to 5 min; the backoff resets once a run has lasted 5 min. Every start, exit and restart is a JSON line in the service's log.
- **Logs:** `bots/logs/<svc>.log` (git-ignored), rotated at 20 MB with 5 kept (`scripts/rotlog.ts`).
- **Status** (`scripts/svc-status.ts`) makes no RPC calls. Each service writes `bots/logs/<svc>.state.json` (`src/lib/svcState.ts`): pid, start time, last successful transaction and time; the keeper adds its SOL balance every 5 minutes. No secrets are written.
- **Config:** `scripts/svc.env` holds the committed defaults (RPC URL, send rates, tick intervals, health tags). Override in `~/.config/abhaya/bots/svc.env` (or `$ABHAYA_SVC_ENV`). The Helius send URL stays in `~/.config/abhaya/helius-devnet-rpc-url`.
- **VPS-ready:** bash, tmux and node only, with paths relative to the repo or `$HOME` and configuration from env; nothing macOS-specific.
- **Auto-roll skip rate:** `node scripts/roll-report.ts bots/logs/keeper.log --from <ISO>` (see Auto-roll below).
- **Watchdog** (5th window, `src/watchdog/`): every 30 s it reads the state files. On a new incident it appends `HH:MM ALERT <svc> <what> <since>` to the PM inbox (relayed to Tama's WhatsApp) and shows a macOS notification; when the incident clears, it writes `RECOVERED`. Each incident is announced once, also across watchdog restarts. Rules are in the Failure modes table.
- **A second machine (VPS, later):** run the same `svc.sh start` there with `KEEPER_ROLE=standby` and `MM_ROLE=standby` in `~/.config/abhaya/bots/svc.env`. The standby keeper acts 15–30 s after the primary would; the standby MM quotes only while the primary is silent. See Failure modes.

## Failure modes

What happens when a piece fails, what covers it today, and what is still exposed (PM, 2 Dec 2026). "Today" means one Mac; the standby rows need a second machine (the VPS, later).

| What breaks | What covers it | Residual risk |
|---|---|---|
| A service crashes | `scripts/svc-run.sh` restarts it (5 s backoff, doubling to 5 min). The watchdog sends `ALERT <svc> down` after 5 min. | A crash loop is only alerted, not fixed. |
| A service hangs (alive but idle) | Watchdog: `keeper stale` (no tick for 5 min), `mm stale` (no quote tx for 5 min), `health stale`. | No automatic kill; restart by hand (`svc.sh restart <svc>`). |
| Some books lose their quotes while the MM looks healthy | The MM sends in priority order (perps and books in their last 15 min, then quotes about to expire or never placed, then price changes), so no book starves. The MM reports books whose quotes lapsed (`mm books-expired`). The watchdog also reads the books on-chain every 60 s and alerts when an active protection rung (> 15 min to expiry) or an hourly rung (> 3 min) has had no live ask for 5 min (`books protection-no-ask`, `books hourly-no-ask`). | See the incident below. |
| The Mac sleeps, loses network or shuts down | Nothing on this machine. After a reboot, `svc.sh start`. With a second machine, the standby keeper and MM below cover it. The MM's quotes expire on their own (180 s perps, 600 s outcome books; program v0.5). | Until then: no settlements (they settle on return, with the program's `late` flag, at the price the sponsored account holds then), no liquidations (losses can grow into bad debt, resolved by `resolve_bankruptcy`), no rolls (protection lapses), no alerts (the watchdog runs on the same Mac). |
| Keeper down, standby keeper on another machine | `--role standby`: the same actions 15–30 s later, so a live primary wins. Every action is idempotent on-chain, and duplicates fail in preflight (`src/lib/txErrors.ts`: logged as "already done", 60 s backoff). Live test: a standby beside the primary for 5.5 min, every duplicate failed in preflight. | A same-slot race can still land two transactions; the second fails on-chain for one fee (5,000 lamports). |
| MM down, standby MM on another machine | `MM_ROLE=standby` quotes from its own sub-accounts once the primary's perp heartbeat (order ids re-placed at least every 60 s) has been silent for 120 s, and steps down when the primary is back. Localnet kill -9 test: took over at +120 s, stepped down 3 s after the primary restarted. | Up to ~3 min without fresh quotes. Since program v0.5 (2 Dec, 17:29Z) every quote carries `expires_at`, so a dead MM's quotes stop filling on their own: perps after 180 s, outcome books after 600 s. The keeper prunes them every 5 min (`prune_expired`). The standby quotes perps only by default (its own outcome sub-accounts cost rent). |
| Public RPC rate limits (429) | Cached program scans (one per kind every 2 min, `getMultipleAccounts` in between); idempotent sends that keep polling through 429s; a failed market list ends the tick. | Settlement lag grows: BTC landed 51.6 s after its first update ≥ T on 2 Dec because of 429s. If it passes the next feed update, the settlement uses a later tick (still not `late` within 120 s). |
| Helius (send RPC) down or rate-limited | Sends fall back to the public RPC. | The public RPC's send limits are tighter. |
| Sponsored Pyth feed stops | The MM pulls quotes once the price is older than 90 s (SOL) / 120 s (BTC). The keeper logs an error after 30 min; then the admin may pause markets (program side). Settlement waits for the first update ≥ T. | No admin price is ever used, so a long outage delays settlement. |
| σ not refreshed (vol down, or both candle sources down) | Watchdog `vol stale` when the on-chain σ is older than 5 h. Coinbase falls back to Binance (logged). | At 6 h the program refuses risk-adding orders (`SigmaStale`): no new protection until σ is posted. |
| Keeper SOL runs out | Watchdog `keeper low-sol` below 0.3 SOL. The rent float (~1.5 SOL peak) comes back as markets close. | Below the fee and rent level, listings and settlements fail. |
| An auto-roll can't fill or costs more than the cap | The MM rests a roll-close quote at 94% of model; retried every tick until T − 5 min; `RollSkipped` shown in the web; `roll lapsed` logged; skip rate reported. | If the cap is below the new leg's cost, the protection lapses and the old leg settles normally. |
| Program upgrade changes an interface | Both IDLs are vendored and selected by `ABHAYA_IFACE`. Tested on localnet against the exact build first; flipped and restarted at the upgrade (v0.4: keeper back 29 s after). | Brief gap during the restart. |

**Incident, 2 Dec 2026, ~18:11–18:22Z: no protection on offer for ~11 minutes.**
- **What happened:** every SOL protection rung (daily and weekly) showed no live ask. ab-web saw it from the Trade ticket; the watchdog did not alert.
- **Cause:** the per-tick requote budget added at 18:01Z (`4eaf6f3`) served books in expiry order. The near-money hourly books change on almost every oracle update, so they used the whole budget every tick. The protection books never got their refresh, and their 600 s quotes (program v0.5 expiry) lapsed while the MM still counted them as placed.
- **Mitigation:** at 18:20Z the budget was raised to 60 and the MM restarted.
- **Fix:** at 18:22Z the tick began sending in priority order (`ad87125`, with a regression test that fails under the old ordering).
- **Detection added:** `7d40b7c` (the MM reports lapsed books) and `e919b69` (the watchdog reads the books on-chain; a replay test of this incident raises one ALERT at +6 min).
- **What the earlier checks missed:** the 18:01Z change had a test for near-expiry freshness but none for starvation, and the 18:13Z audit only looked at hourly rungs.

## RPC and credit budget (devnet)

- **Reads and confirmations** go to the public `api.devnet.solana.com` (`SOLANA_RPC_URL`), with retries. They cost no Helius credits.
- **Transactions are sent** through a separate Helius RPC.
  - The URL holds an API key. It is read from `SOLANA_SEND_RPC_URL` or `~/.config/abhaya/helius-devnet-rpc-url`, never logged or committed, and scrubbed from every log line and error (`src/lib/log.ts`, `redact`).
  - If Helius returns 429, the transaction falls back to the public RPC (`src/chain/anchor.ts`, `sendRaw`).
- **Helius free plan:** 1M credits/month, 1 `sendTransaction`/s, shared with web and program. Standard calls cost 1 credit and `getProgramAccounts` 10 ([credits](https://www.helius.dev/docs/billing/credits), [pricing](https://www.helius.dev/pricing)).
- **PM budget for the bots:** ~80k credits/day.

| service | send pacing (`SEND_TPS`) | ceiling / day | measured (2 Dec 2026, 17:08–18:08Z, from chain) |
|---|---|---|---|
| mm | 0.4 tx/s | 34,560 | 1,306 tx/h ≈ 31,000/day: near-money books requote on most oracle updates, expiring quotes are refreshed (program v0.5), and the hour includes three MM restarts |
| keeper + vol (one key) | 0.2 + 0.05 tx/s | 21,600 | 33 tx/h ≈ 800/day (vol: 2 of them, σ hourly) |
| **total** | 0.65 tx/s | **56k** | **≈ 32k/day**, within the 80k budget |

The earlier estimate here (10–25k/day) predates the failover heartbeat, quote expiry, auto-roll retries, pruning and re-centring; the MM now runs close to its pacing ceiling.
Leaving ~0.35 tx/s of the shared 1/s for ab-web's relay. Public-RPC load from the bots is kept low with batched reads (`getMultipleAccounts` prefetch), a keeper tick of 30 s and an MM tick of 20 s.

### Helius budget and contingency (PM, 4 Dec 2026)

The free plan gives 1M credits a month from 2 Dec, shared by the bots and the web (`/api/rpc`, `/api/relay`, same key). It has to last through 31 Dec, the end of judging.

- **Measured 4 Dec, 00:55–02:55Z:** bots ≈ 40.3k credits/day.
  - MM transactions 31.8k (55% of them are 10-minute and hourly books).
  - Keeper transactions 3.2k.
  - Read fallbacks 5.0k.
  - Listing-boundary scans 0.4k.
- **Web:** ~0 with nobody on the site; ~1,000–1,500 credits/h per active viewer (ab-web, 3 Dec).
- **Run-out at that rate:** ~27 Dec from the bots alone; ~23–24 Dec with ~10k/day of web traffic from 9 Dec.
- **Measure:** `node scripts/helius-usage.ts <fromISO> <toISO>` (bots only; add the web's `rpc-call` log lines from Vercel).

**Plan:** claim the Developer plan at submission (~8 Dec, same email as the Helius bounty entry).

**If it isn't active by 12 Dec**, apply on the bots machine, in `~/.config/abhaya/bots/svc.env`:
1. `MM_MAX_NEAR_CHANGES_PER_TICK=6` (was 10): ~−4k/day; near-expiry books re-price a little less often, and the model-cross check still catches books on the wrong side.
2. `MM_SEND_TPS=0.3` (was 0.4): ~−2k/day.
3. Then `scripts/svc.sh restart mm`. Re-measure after 2 h.
4. If still over ~33k/day (after any web traffic), run the 10-minute series on a schedule chosen from the judge traffic actually seen: `DEMO_MODE=0` in the same file and `scripts/svc.sh restart keeper` stops new 10-minute listings (~−7.8k/day while off); `DEMO_MODE=1` and a keeper restart bring it back.

Already applied (3–4 Dec): fallback only for critical reads with per-minute caps (`518aa00`), Protect quote life 1200 s (`aff50f7`), keeper settlement polls every 2 s (`493ee08`), no fallback for the watchdog (`3434a6f`), the MM's other reads fail fast (`ae1ebf6`).

## Localnet end-to-end

The bots run against ab-program's real build on `solana-test-validator`. The Agave 4.1.2 binaries are pinned by `program/scripts/env.sh`.

```sh
W=/tmp/abhaya-localnet; SO=path/to/abhaya.so          # ab-program's target/deploy/abhaya.so
CRASH_PCT=-0.08 scripts/localnet/start-validator.sh $W $SO &   # synthetic oracles (+ an −8% "crash" copy)
export SOLANA_RPC_URL=http://127.0.0.1:8899
node scripts/localnet/bootstrap.ts                     # init_config (keeper = our key), set_asset ×2, perps
DEMO_MODE=1 pnpm keeper &                              # lists, settles, claims, closes, liquidates
pnpm mm &                                              # sub-accounts + quotes on every book
node scripts/localnet/trade.ts localnet-user-b 100 13000 <outcomeMarket> 150   # place_protected
node scripts/localnet/inspect.ts                       # markets + books
node scripts/localnet/crash.ts SOL                     # admin repoints SOL to the −8% price account
```

**Why the oracle is synthetic here.** Nothing updates accounts on a local validator, and fresh signed Pyth updates need a key. So `oracle-accounts.ts` copies the real devnet sponsored-feed bytes and patches only price and publish_time, keeping the owner, feed id and Full verification. A price "move" is simulated by having the admin repoint the asset to a second synthetic account.

## Services

### keeper

**Command:** `pnpm keeper [--dry-run]`. The tick runs every `KEEPER_TICK_MS` (default 5000). The logic is in `src/keeper/tick.ts`.

**1. Listing** (`src/keeper/plan.ts`, `planNewMarkets`)
- **Predict (hourly):** 5 near-the-money "above K" strikes per asset, spaced 0.5σ√τ apart, for the next hourly expiry only (lookahead 1, to keep the rent float down).
- **Protect (daily + weekly):** 8 strikes per asset at fixed distances from spot, on both sides (PM, 2 Dec 2026).
  - SOL ±5 / 7.5 / 10 / 15%; BTC ±2.5 / 3.75 / 5 / 7.5%.
  - Strikes are rounded to ~0.25% of spot (SOL $0.2, BTC $200).
  - "Below K" rungs protect longs; "above K" rungs protect shorts.
  - Why: the earlier near-the-money protect ladder offered "below 70" with spot at 71.87. That cost ~10% of the position per day. Now the cheapest strike that moves a $100 10x SOL long's liquidation ≥15% away costs **0.12%/day** (weekly below 61) or **0.16%/day** (daily below 64.6); BTC 20x costs **0.20%/day**.
  - Run `scripts/protection-audit.ts` (add `--live` for on-chain asks).
- **Re-centring is on** (PM GO, 2 Dec 2026, once program v0.2.1 could close empty unsettled markets). The rule lives in `@abhaya/shared` (`shared/src/rungs.ts`), so the keeper, MM and web ticket agree:
  - `isActiveRung(m, spot)`: an unsettled rung is active if it is inside the band (SOL 2.5–20% from spot, BTC 1.25–10%) **and** within half a step (SOL 1.25%, BTC 0.625%) of a current ladder target. Predict markets are always active until settled. The web ticket only offers active rungs.
  - **Re-lay:** when a target has no same-side rung within half a step, the keeper lists it. Strikes never move; a new market is listed instead.
  - `superseded(m, spot)`: a protect rung with **no open position** (`open_pairs == 0`) that is not active. The MM cancels its quotes there (also after an MM restart, by looking at the book). The keeper then closes it once both books, escrow and `holders` are empty and T is more than 6 minutes away (the program refuses inside T − 5 min). Rent goes back to the keeper.
  - Rungs with open positions are never closed early. They stay quoted, so holders can exit, and settle normally.
  - `holders` is not the test for "nobody holds it": the program also counts accounts with only resting orders (the MM's own quotes), and `cancel_all` frees them.
  - **Rent float:** a simulated week (20 random paths, 1- and 5-min steps, σ SOL 0.737 / BTC 0.58) peaks at **1.46–1.48 SOL median, 1.53–1.55 SOL p90** (about 65–69 live markets × 0.0225 SOL). Churn: ~600–750 listings and ~360–490 early closes a day (a few hundred cheap transactions; rent comes back on each close). Two looser variants were rejected for exceeding the PM's ~1.5 SOL: 1.25× hysteresis on "active" and Predict lookahead 2 (both 1.6–1.9 SOL).
  - An earlier version re-laid only when the nearest rung drifted, so a closed middle rung left a gap in the ladder until then (seen live at 16:10Z, 2 Dec 2026). Now every target is checked on every tick.
  - `PROTECT_RECENTER=0` turns re-laying and the early closes off. The MM still pulls quotes from inactive rungs that have no open position.
- **Program scans:** the public devnet RPC rate-limits `getProgramAccounts` per IP and per method, and other local services share that IP. The adapter (`src/chain/anchor.ts`, `scan()`) therefore runs one full scan per account kind (markets, user accounts) at most every 2 minutes (`GPA_DISCOVERY_MS`). Between scans it re-reads the known accounts with `getMultipleAccounts` (~100 ms). If a scan is refused, the known set keeps working. Only at startup, with no known set yet, may one scan go to the send RPC (Helius). Claims, the liquidation scan and the MM's sub-account map all use this cache (claims used to cost 8 scans per settled market).
- **Keeper SOL alert:** every 5 minutes the keeper checks its own balance. Below 0.3 SOL (`KEEPER_LOW_SOL`) it logs an error and appends one alert line to the PM inbox (`PM_INBOX`, at most hourly) before listings start failing.
- There is one market per strike: in the merged YES/NO book, "above K" YES is "below K" NO, so listing both would split liquidity.
- The listing unit is (asset, expiry). Friday 08:00 UTC is both a daily and a weekly expiry; their ladders are merged and labelled `protect-weekly`. Without this, identical market PDAs would collide. The keeper dry run found exactly that collision.
- Expiries (`shared/src/schedule.ts`):

  | Series | Expiry | Enabled |
  |---|---|---|
  | Predict hourly | every :00 | always |
  | Protect daily | 08:00 UTC (15:00 WIB) | always |
  | Protect weekly | Friday 08:00 UTC | always |
  | Demo | every 10 min | only with `DEMO_MODE=1` |

**2. Settlement** (`src/keeper/settlement.ts`, `src/keeper/settleWatch.ts`)
- The program accepts only the asset's configured price account (`Config.assets[a].oracle`, the Pyth-sponsored devnet feed; v0.3 H2). The adapter refuses to send any other.
- That account holds only the latest update (SOL ~32 s, BTC ~65 s apart), so a settlement that lands after the next update uses a later tick. A **settlement watcher** therefore runs beside the tick: from T it polls the price account every second, and on the first update with `publish_time ≥ T` it settles at once with a priority send (it skips the pacing queue, ≥ 1 s apart).
- Each settlement logs `seenLagSec` (first seen − publish time), `landedLagSec` (confirmed − publish time) and the publish time the program actually stored (`sameUpdate`). Before the watcher (4 settlements on 2 Dec): logged 11–57 s after the publish time, median 26 s.
- The tick settles only groups the watcher missed (older than 180 s, e.g. after a restart). `SETTLE_WATCH=0` turns the watcher off.
- If that update is later than T+120 s, it still settles, with the program's `late` flag and an event. That happens when the keeper was down or there was an RPC gap.
- **No admin-entered prices, ever.**
- If the feed itself is stale for more than 30 minutes, the keeper logs an error. Only then may the admin pause the market, on the program side.

**3. Funding.** Every live perp is cranked once per hour boundary.

**4. Liquidations** (`src/keeper/risk.ts`)
- A pre-filter using the shared margin model picks accounts with equity < MM, worst first, at most 5 per tick. The program re-checks each one.

**5. Auto-roll** (`src/keeper/risk.ts`: `rollTargetFor`, `rollTargetsToList`, `pinnedRollTargets`, `planRolls`)
- Only for legs whose owner opted in on-chain (per-leg roll cap > 0), on any account, with or without a perp.
- Inside the program's window [T − min(1 h, life/4), T), minus the last 20 s.
- **Same strike** (program v0.3, M2): protection rolls into the next daily expiry (T + 24 h; Friday 08:00 carries the weekly label), Predict into the next hour. Coverage stays continuous at the lowest premium, so a weekly position can roll into a daily one.
- The keeper **lists that market** from 30 minutes before the window opens, even if the ladder would not list that strike. A Predict target lists its hour's whole ladder with it. The keeper and the MM never close or pull a market that an open auto-roll leg will roll into.
- The program enforces the user's cap, contracts ≤ the old size, and a close price ≥ 90% of the expiring leg's model value. The keeper sets that close at 92% of the same model; if the program still refuses, it rolls without selling the old leg, which then settles and is claimed.
- **The MM makes the close clear that floor** (PM decision A, 2 Dec 2026). From 2 minutes before the roll window it rests a bid (YES holders) or an ask (NO holders) on the expiring market, for exactly the opted-in size, at 94% of model (`src/lib/rollPrice.ts`, `rollCloseQuotes` in `src/mm/quotes.ts`). Without it, the MM's normal bid on an at-the-money leg 30 minutes before expiry sat at 82% of model (0.43 vs 0.522), the close found no buyer, and the first live roll was skipped: estimated premium 6.10 above the user's cap of 5.00. With it, the same leg rolled on the next attempt for a net premium of 0.90 ([`PzDukp1Z…`](https://explorer.solana.com/tx/PzDukp1ZWFz6LoiHiSFyyMmezXWHEYEA15TAfrXt48Sri81JZPK7Xw4TewNDxYxBf7HRXFppFbwfwdnyjbjFA6S?cluster=devnet), 16:36Z). The cost to the MM is at most ~6–10% of the leg's model value.
- **6 h window (program v0.5), first live rolls, 3 Dec 2026:** the window for daily markets opened at 03:51:33.75Z (life/4 = 4.14 h; under v0.4 it would have been 07:00Z). The keeper's own scan rolled two legs on its first attempt:
  - Fxvcj8… 9bD3Qe → CV7TJq, 20/20 contracts, premium $1.60 (cap $8), [`4d3qSbeB…`](https://explorer.solana.com/tx/4d3qSbeBSwHsymsBdGZvaWbqfeMMaC4w8Sit4sU87sKZc19jdqmHE53MxY3mqLVZiqafCyXDUTqXqWcRAVZ8BxDL?cluster=devnet), 03:52:25Z;
  - AdoxVn… Fs2KzH → 7TRYoK, 16/16, premium $0.16 (cap $5), [`3zN4b475…`](https://explorer.solana.com/tx/3zN4b475b9zu7HtYh6sfWKDX8D5VaXSEJF2uJ8XZCxknB13ooLnvUV3azsydWJHBW3bZTGZT5AChYc1hzhaE3A7Z?cluster=devnet), 03:52:13Z.

  The opt-in moved to the new legs (on-chain roll caps $8 and $5). Three other legs skip as expected:
  - two lack free collateral: $0.019 and $0.014 against net premiums of $0.16 and $0.96, which already include the old leg's sale;
  - one is $9.63 against a $9.55 cap.
- **Retries:** a RollSkipped is retried until T − 5 min (at most half the window). Skips that won't change by themselves soon (premium above the cap, not enough free collateral) back off to one attempt every 5 min, and go back to every tick in the last 30 min before T − 5 min. "Not fillable" is retried every tick. Each attempt is a landed `roll_protection` transaction (5,000 lamports, 1 Helius send), so for one such leg in a 6 h window this is ~120 attempts instead of ~655. Each attempt is logged with its reason and premiums (`roll skipped …`); when the retries run out, `roll lapsed: protection did not renew` is logged. Hourly `roll stats` lines carry the counters. ab-web shows RollSkipped to the user ("Protection didn't renew: cost 6.10 above your cap 5.00").

**Auto-roll skip rate (PM: 24 h from 2 Dec 2026, 16:30Z)** from `node scripts/roll-report.ts bots/logs/keeper.log --from 2026-12-02T16:30Z`. A leg counts as skipped when it lapses.

| window | legs | rolled | lapsed | leg skip rate | attempts | skipped attempts |
|---|---|---|---|---|---|---|
| 16:30–16:37Z (first leg) | 1 | 1 | 0 | 0% | 4 | 3 (all before decision A was live at 16:36Z; reason 1, premium above cap) |
| 24 h: 2 Dec 16:38:54Z (log start) – 3 Dec 16:30Z | 17 | 16 | 1 | 6% | 251 | 234 (93%): premium above the cap 88, not enough free collateral 142, not fillable (no liquidity) 4, other 0 |

Notes on the 24 h:
- **The skips are three legs.** 225 of the 234 skipped attempts are three legs expiring 3 Dec 08:00Z: `3w3Zptr9…` (105 attempts, all "not enough free collateral" at an estimated premium of 3.36 against a cap of 5; it **lapsed**, the one lapse), `8XsyDB2J…` (66 attempts, mostly premium above the cap, last estimate 89.13 vs a 9.55 cap; rolled at 07:33Z) and `EsDR34RP…` (65 attempts, collateral then cap; rolled at 07:33Z). The other 14 legs rolled at their first attempt (two needed a second).
- **Back-off savings (`5cd5019`, live 3 Dec 03:55Z):** before it these legs were retried about once a minute (9 attempts each in 03:52–04:01Z). From 04:06Z they made 96, 56 and 54 attempts; at the old rate that would have been ~228, ~207 and ~207. About 436 `roll_protection` transactions saved (68%), each 5,000 lamports and one Helius send.
- **Abnormal events in the window:** the Mac slept 05:38–05:46Z (no keeper ticks; services now restart themselves after a sleep, `d1e6c5b`); Wi-Fi dropped 08:04–08:09Z; the keeper was restarted for code changes at 05:21Z, 05:50Z, 06:04Z and 07:44Z (the per-leg counters restart with it; the report counts log lines, so totals are unaffected). None of these cost a roll.
- **Two of the 17 legs were 10-minute E2E legs** (`4doSpspY…` in E2E-3 and `FiztKCAD…` in E2E-4). The second roll bought the new leg but closed none of the old one: the MM had already pulled that book (F11). Since `8333801` the 10-minute series is never auto-rolled and no roll is attempted after the MM pulls a book or while the old book can't absorb the leg.

**6. Close.** Settled, closable markets are closed to reclaim devnet rent.

### mm

**Command:** `pnpm mm [--dry-run]`. The tick runs every `MM_TICK_MS` (default 3000). The logic is in `src/mm/tick.ts` and `src/mm/quotes.ts`.

**Perps** (depth, PM 2 Dec 2026: a single ~$10k order fills within the ladder)
- 4 levels per side around the Pyth price, all 8 orders in one `place_orders`.
  - SOL: 25 / 35 / 40 / 50 SOL (150 SOL ≈ $10.8k), 5 bps apart.
  - BTC: 0.03 / 0.04 / 0.05 / 0.06 BTC (0.18 BTC ≈ $10.7k), 4 bps apart.
- The half-spread is the larger of 5 bps (SOL) / 3 bps (BTC) and 1.5× the Pyth confidence (~11 bps for BTC on devnet).
- Quotes skew against inventory. The side that grows inventory shrinks and switches off at the limit (1,500 SOL / 2 BTC).
- **Quote expiry (program v0.5):** every quote set is placed with `place_orders_with_expiry`: perps expire after 180 s (re-placed every 60 s anyway, the failover heartbeat), outcome books after 600 s (re-placed 60 s before). If the MM dies, its quotes stop filling on their own; the keeper's `prune_expired` (every 5 min) then cancels them and frees their reservations. Outcome books don't use 120 s: refreshing ~70 books every 2 minutes would need ~0.6 tx/s, above the MM's send budget. `MM_QUOTE_TTL_PERP_SEC`, `MM_QUOTE_TTL_OUTCOME_SEC`.
- **Price band (program v0.3, C1):** every perp order must sit within 2× the IM buffer of the oracle (SOL 5%, BTC 2.5%); resting orders the oracle has moved away from are cancelled at match time. The worst level, including the full inventory skew and the confidence widening, is ~0.5% from the oracle for SOL and ~0.35% for BTC, and perps are requoted at least every 10 s, so the band leaves wide room. The keeper's liquidator unwind trades at most 2% through the oracle; the scripts at 0.3% past the best price.
- Resting quotes now add band × resting notional to initial margin: ~$1.1k (SOL, 300 SOL resting) and ~$0.5k (BTC), against the 100k perp sub-accounts.
- Sub-accounts are topped up in place with devnet test USDC (targets: perp 100k, outcome 2.5k). This adds no new accounts and no extra rent.

**Outcomes: quote rule** (`src/mm/quotes.ts`, `DEFAULT_OUTCOME_QUOTES`, PM spec 2 Dec 2026). The model value is v = `yesFairValue`, the YES price in [0, 1].

```
edge = minEdge + edgeSigmas · |Δ| · S · σ · √(horizonSec / year) + confMult · |Δ| · conf
ask  = max(v + edge, v · (1 + k))         rounded UP to the 0.01 tick; floor 1 tick ($0.01)
bid  = min(v − edge, v − k · (1 − v))     rounded DOWN; no bid below 1 tick
```

- **Terms:** Δ = dv/dS (`yesDelta`), S = Pyth spot, conf = Pyth confidence.
- **Why the bid mirrors the ask.** In the merged book a YES bid is a NO ask, so the bid term gives NO buyers the same relative markup k.
- **The edge** is the contract's value move over one oracle update.
  - It scales with σ and with time to expiry through |Δ|: large near the strike close to expiry, ~0 far from it.
  - So deep out-of-the-money contracts are asked at the **1-tick floor**, the program's minimum price, not cents above model.

| constant | value | meaning |
|---|---|---|
| `minEdge` | 0.005 | minimum edge, probability units |
| `relEdge` (k) | 0.05 | 5% relative markup on the cheap side |
| `edgeSigmas` | 1.5 | standard deviations of the value move |
| `horizonSec` | 45 | one oracle update + requote (devnet feed: SOL ~32 s, BTC ~65 s) |
| `confMult` | 1 | edge per unit of Pyth confidence |
| `levelSpacing` | 0.01 | 1 tick between levels |
| `sizes` | 150 / 250 / 400 | contracts per level per side (800 total) |
| `stopBeforeExpiry` | 30 s | all quotes pulled before expiry |

Example quotes at SOL 72.31, σ 73.7%, conf 0.026 (`node` + `outcomeQuotes`):

| contract | to expiry | model | bid | ask |
|---|---|---|---|---|
| SOL below 64 | 1 day | 0.0008 | — | 0.01 (tick floor) |
| SOL below 68.5 | 1 day | 0.0832 | 0.03 | 0.10 |
| SOL below 70.5 | 1 day | 0.2618 | 0.22 | 0.29 |
| SOL below 68.5 | 7 days | 0.3159 | 0.28 | 0.34 |
| SOL above 72.5 | 1 hour | 0.3680 | 0.28 | 0.46 |

The 1-hour at-the-money spread is the widest because Δ is largest there. A one-standard-deviation price move over 45 s (~$0.064) changes that contract's value by ~4 cents (Δ ≈ 0.66 per $), which is genuine pick-off risk with a 32–65 s oracle.

**Requoting**
- A market is requoted only when its quote set changed, and no sooner than every 3 s (perps) or 10 s (outcomes).
- If the asset's price is older than 150 s, all of its quotes are pulled.
- All quotes are cancelled on shutdown.

**Accounts.** The MM uses **one sub-account per market**: PDA `["user", owner, sub_id]`, approved by the PM on 2 Dec 2026. A UserAccount holds only 1 perp and ≤8 outcome positions, and the MM is the counterparty on every book.

### vol

**Command:** `pnpm vol [--once] [--dry-run]`. It runs hourly; the logic is in `src/vol/estimate.ts`.

- **Estimate:** σ is the 30-day realized vol of hourly closes: sample stdev of log returns, annualized ×√8760.
- **Sources:** Pyth Pro history if `PYTH_API_KEY` is set, else Coinbase, else Binance. A source is used only if it returns at least 90% of the bars.
- **Clamp:** σ is clamped to [0.2, 3.0].
- **When it posts:** on start, on a ≥2% change, or at least every 6 h.
- **Dry run on 2 Dec 2026:** SOL 0.737 and BTC 0.582, from 720 Coinbase hourly bars.

### @abhaya/shared (for web)

There are no Node or browser APIs, so it imports anywhere: `import { yesFairValue, margin, liquidationPrice, DEFAULT_MARGIN_PARAMS } from '@abhaya/shared'` (source in `bots/shared/src`; in Next.js add it to `transpilePackages`).

**Outcome fair value** (`shared/src/fairValue.ts:66`)
- YES "above K" is `v = N(d)`; YES "below K" is `N(−d)`, with `d = [ln(S/K) − σ²τ/2] / (σ√τ)`.
- τ is measured in years of 365 days.
- It falls back to intrinsic value at expiry.
- Settlement convention: "above K" pays iff S_T > K, "below K" iff S_T < K, and both pay 0 at S_T == K.

**Normal CDF** (`shared/src/normal.ts:10`): Hart/West double precision, checked against Python `erfc` to 1e-14 (`shared/test/shared.test.ts:39`).

**Margin credit** (`shared/src/credit.ts:39`): `min(best bid, model) × (1 − h)`, with an optional cap.

**Reference scenario margin** (`shared/src/margin.ts:169`). This is a float mirror of the program's fixed-point `asset_risk` (`program/programs/abhaya/src/math/margin.rs`). The program is the source of truth; this mirror is for the web ticket's "without vs with protection" preview and for the keeper's pre-filter.
- **Same rules as the program:**
  - a 13-point grid over ±range (`grid_n`), plus scenario points at K(1±5 bps) for each strike inside the grid;
  - the interval bound;
  - YES and NO netted per market;
  - model error 1e-5 per contract, widened against the account;
  - haircut 10%;
  - IM = buffer + max(worst loss, floor), MM = IM / 2;
  - IM = 0 with no perp.
- **The constants reproduce the locked caps.** SOL: range 7.5%, buffer = floor = 2.5%, so 10x unprotected and 20x maximum. BTC: 3.75% and 1.25%, so 20x and 40x.
- **Interval-bound scenarios.** IM evaluated only at grid points can be gamed with near-expiry outcomes, which behave almost like steps.
  - Example: short 5.39 SOL + 247 YES "above 76.04" (+5.2%), 262 s to expiry, costing ~$0.00. At the +5% grid point the contract is still worth ~0.22, so a 7-point grid grants the full **20x**. Just below that point it is worth ~0, and the true worst case (4001-point brute force) supports only **14.3x**. The interval bound gives **13.3x**.
  - Over 3,000 random protected portfolios, a points-only 7-point grid understated the true IM by up to 44%. The interval bound was never below the brute force, and overstated it by up to 25%.
  - Smooth (longer-dated) protection inside the range is real, not an artefact. 60× "below 67", 1 day ($0.78) on a 10-SOL long gives the same IM on the 7-point grid and the brute force (16.2x); the bound gives 14.0x.
  - Soundness proofs (200 random portfolios vs a 1501-point brute force, plus the two cases above): `shared/test/margin.test.ts:88`, `:114` and `:128`.

## Data sources

### Pyth needs an API key since 26 Aug 2026

As of the Pyth Core upgrade (https://docs.pyth.network/pro/pyth-core-upgrade), these all return **HTTP 401 without `Authorization: Bearer <key>`**:
- Hermes (`/v2/updates/price/latest`, `/v2/updates/price/{T}`)
- Benchmarks
- Pyth Pro history

The old Benchmarks TradingView shim is retired (404). Only feed metadata is open. Verified 2 Dec 2026 by `pnpm spike:pyth`, whose keyed steps print `SKIPPED` without a key.

The PM decided on 2 Dec 2026 that the bots run **without a key**. The key path stays in the code, behind `PYTH_API_KEY`.

**Feed IDs** (verified via the open `/v2/price_feeds` endpoint):
- SOL/USD: `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`
- BTC/USD: `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`

**Spot and settlement without a key.** The bots use the Pyth-sponsored `PriceUpdateV2` accounts on devnet, owned by the Pyth receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`:
- SOL: `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`
- BTC: `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`

Measured cadence over 90 s on 2 Dec 2026 (`scripts/sample-sponsored.ts`): **SOL ~32 s, BTC ~65 s.**

**Residual risk, disclosed.** Settlement is permissionless. Within [T, T+120 s] there are ~3–4 SOL updates (~1–2 BTC), so a settler who waits could choose among them. The keeper settles on the first one, and the first settlement is final.

### 10 Oct 2025 fixtures (landing page): Coinbase primary, Binance cross-check

The live product has no replay mode (removed by Tama on 2 Dec 2026). These fixtures stay as reference data: the web landing page computes its static "10 Oct 2025" numbers from them with `@abhaya/shared`, and `test/fixtures.test.ts` pins the quoted numbers to the raw bars. (The `replay-` file prefix is historical.)

**Fixtures.** `fixtures/replay-2025-10-10.{coinbase,binance}.json` hold 1-minute bars for 10 Oct 2025 00:00Z to 12 Oct 2025 00:00Z:
- 2,880 bars per asset per source, no gaps.
- Every request URL is stored inside the fixture (`sourceUrls`).
- The cross-check report is `fixtures/replay-2025-10-10.diff.md`.

**Sources**
- Coinbase Exchange public candles: SOL-USD and BTC-USD, quoted in **USD**.
- Binance spot klines via `data-api.binance.vision`: SOLUSDT and BTCUSDT, quoted in **USDT**.

**The venues diverged during the cascade.**
- Outside 20:50–22:30Z they agree: median close diff ~9 bps; 1-minute return correlation SOL 0.958, BTC 0.985; best alignment at 0 minutes lag.
- Inside the crash they diverged:
  - **SOL**, max divergence at **21:33Z on 10 Oct 2025**: Coinbase **207.34** vs Binance **185.48**, a **10.5%** gap.
  - **BTC**, max divergence at **21:19Z**: Coinbase **108,922.31** vs Binance **103,975.26**, a **4.5%** gap.
  - Crash lows: SOL Coinbase 176.85 (21:25Z) vs Binance 168.79 (21:28Z); BTC Coinbase 107,000 (21:26Z) vs Binance 102,000 (21:20Z).
- Wicks are venue-specific, and that is how traders get "liquidated by a wick".
- A blend of the two would be a price that never traded anywhere, so the landing page quotes one venue: Coinbase, which is USD-quoted like Pyth's USD feeds.
- The Coinbase SOL wick: 207.56 at 20:45Z → 176.85 at 21:25Z (−14.8% in 40 minutes) → back to ~200 by 21:45Z.

**30-day realized vol** (1h closes, Coinbase / Binance):

| Window | SOL | BTC |
|---|---|---|
| Before the event (to 10 Oct 2025) | 62.2% / 62.3% | 28.2% / 28.0% |
| Trailing (to 2 Dec 2026) | 73.7% / 73.5% | 58.2% / 57.9% |

**Why not Pyth for these numbers?** Historical Pyth data now needs a key (above), and October 2025 Pyth updates can no longer pass on-chain verification. Per ab-program's spike (`program/README.md`, "Settlement at an exact timestamp"), the Pyth receiver's Wormhole guardian sets were re-created on 26 Aug 2026.

## Mocks and fallbacks

Every one is listed here, per the repo rules.

| What | Where | Used for |
|---|---|---|
| `SimEngine`, an in-memory program stand-in (no matching, no margin) | `src/chain/sim.ts` | unit tests and `--dry-run` only; never the demo or any claim |
| **Localnet only:** synthetic `PriceUpdateV2` accounts at the sponsored-feed addresses (real devnet bytes; price and publish_time patched to a fixed future time). Nothing updates accounts on a local validator, and fresh signed Pyth updates need a key. So on localnet the price never moves, and liquidations can't be exercised there (they're unit-tested) | `scripts/localnet/oracle-accounts.ts` | localnet end-to-end runs only; never devnet |
| **Localnet only:** the admin bootstrap (init_config, set_asset, perp markets) that ab-program's admin runs on devnet | `scripts/localnet/bootstrap.ts` | localnet only |
| Devnet sponsored Pyth accounts instead of posting a Hermes update for T | `src/keeper/settlement.ts` | live settlement (no Pyth key) |
| Coinbase/Binance public candles instead of Pyth history | `src/lib/candles.ts`, `src/vol/estimate.ts` | 10 Oct 2025 fixtures, σ |
| Float mirror of the program's fixed-point margin (constants per `program/INTERFACE.md` v0 §4) | `shared/src/margin.ts`, `shared/vectors/abhaya-math.json` | web previews and keeper pre-filter only; the program decides |

## Proof index

| Claim | Proof |
|---|---|
| normCdf accurate to 1e-14 | `shared/test/shared.test.ts:39` |
| Fair value matches the closed form | `shared/test/shared.test.ts:56` |
| Locked caps: SOL 10x/20x, BTC 20x/40x | `shared/test/margin.test.ts:22`, `:41` |
| Protection lowers IM and moves liquidation away | `shared/test/margin.test.ts:41` |
| Interval-bound IM is sound and closes the grid gap | `shared/test/margin.test.ts:88`, `:114`, `:128` |
| Cross-check vectors stay in sync with the code | `shared/test/vectors.test.ts:6` (`pnpm vectors`) |
| No colliding markets; ladders listed once | `test/keeper.test.ts:16` |
| Settlement: first update ≥ T, `late` past T+120 s, no admin price | `test/keeper.test.ts:110`, `:121` |
| Keeper end to end on SimEngine (list → settle → fund → close) | `test/keeper.test.ts:121` |
| MM pulls quotes on stale price and near expiry | `test/mm.test.ts:73` |
| 10 Oct 2025 numbers (wick, venue divergence) match the raw fixture bars | `test/fixtures.test.ts:29`, `:38` |
| Mainnet refused | `test/infra.test.ts:6` |
| Protection halves initial margin, on-chain (`ProtectedOpened` 36.07 → 18.03 USDC) | [docs/localnet-run-1.md](docs/localnet-run-1.md) |
| Unprotected liquidated at −8%, protected survives (same cash and leverage) | [docs/localnet-run-2.md](docs/localnet-run-2.md) |
| Margin mirror equals the program (LiteSVM numbers; on-chain `Liquidated` event) | `shared/test/margin.test.ts`, [docs/localnet-run-2.md](docs/localnet-run-2.md) |
| Bots live on devnet | explorer links in [Status](#status-be-precise-about-what-runs-today) |
| Sends are idempotent: a retry never creates a second transaction (incl. "landed but 429 on confirm") | `test/send.test.ts` |
| Re-centring: active/superseded rule; keeper closes only empty, position-free rungs far from T; MM pulls them (also after a restart) | `shared/test/shared.test.ts` (rungs), `test/keeper.test.ts` (superseded closes), `test/mm.test.ts` (pull, restart) |
| Re-centring live on devnet: 11 stale rungs (0 open pairs) pulled and closed 16:06–16:09Z on 2 Dec 2026, rent back to the keeper | e.g. [`3oDRPQ4s…`](https://explorer.solana.com/tx/3oDRPQ4sE9DNTe1NvxtawsvKneBkTXbG3nzhYyeP6WW28w3ner4ddbYKHLdnxso9BNZjxU7sJHH7QsoGvyQZZofJ?cluster=devnet) (SOL above 74, daily), [`DCw1Wd85…`](https://explorer.solana.com/tx/DCw1Wd859GmZHQwC7oHmYdvjtrM2nCa78gWBpoTtcTzMa26Kem3XKrXdq2BNBiXVGNRcaEuPGSH434qpM5JDEnL?cluster=devnet) (SOL above 74, weekly), [`5RbsYwk1…`](https://explorer.solana.com/tx/5RbsYwk1A1q97itrUmAZGrgjcszzDQgzP6J6sQaFFbTxD2NcbkTufVRAVCpP12xNVA7LPFyNoDCTKEKYN7pZWHgE?cluster=devnet) (BTC below 60,000, weekly) |
