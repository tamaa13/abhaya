# Abhaya web

The frontend of Abhaya: SOL and BTC perps on Solana where protection sits in the same margin account, so it lowers your
margin and moves your liquidation price away. Next.js 16 (App Router), React 19, Tailwind 4, TypeScript.

```bash
pnpm install
pnpm dev        # http://localhost:3200
pnpm test       # one-engine identity, ticket, evidence, program PDAs, relay rules, chart candles, film, docs
pnpm typecheck
```

## Pages

| route | what |
|---|---|
| `/trade/sol`, `/trade/btc` | trading, as one of two screens chosen with the Simple\|Pro switch on the page's market row (see below). Simple: the price and its 24-hour change, a plain chart with both liquidation prices on it, a short ticket (long/short, an amount, a leverage, Protect), and three figures: what you pay, the liquidation price with and without protection, what protection costs a day. Pro: the order book, recent trades, market and resting limit orders, strikes and terms, and the account's tables |
| `/markets` | the contracts behind Protect: the daily and weekly protection ladders the ticket buys from (both sides of the price) and the hourly questions, one order form for all of them. It was `/predict` until 3 Dec 2026; that path redirects here |
| `/portfolio` | equity, margin, positions, protection countdown and auto-renew, contracts held on their own, history |
| `/` | landing, light: the claim over the evening of 10 Oct 2025 as a chart of machined candles (every load opens on it in stages, from a grid and one candle to the chart, and it then plays on by itself), a dive into that chart to the scroll film of the same evening, then the night in one number, three cards, the settlement price live, auto-renew and one-signature panels, questions, footer |
| `/docs`, `/docs/<slug>` | the documentation: Markdown pages from three folders of the repository, with a sidebar, "On this page", copy and previous/next |

**Simple and Pro** (Tama, 3 Dec 2026: as the reference's app has). One choice, made with the switch at the right end of
the Trade page's market row (it was in the header for an hour; Tama: not in the navbar) and kept in the browser (`src/lib/mode.ts`, `useMode.ts`); a first visit is Simple. `TradeShell.tsx` shows one
screen or the other:

- *Simple* (`src/components/trade/SimpleTradeView.tsx`). The ticket asks three things: long or short, how much to
  put in, and how many times over (2x, 5x, 10x, 20x, of which a market offers those it allows). The position is the
  amount times the leverage. Protect is on to begin with and picks its own contract, the ticket's default strike at
  the nearest term, and says it in one sentence ("Pays out if SOL is below 60.40 on Fri 15:00. Costs $0.80."), or
  says why there is none. Above the leverage a position may have alone, protection is part of the order and the
  switch says so. The chart is the Pro chart with less on it: the same candle sizes (1m to 1D, one remembered
  choice shared by both screens), no crosshair and no going back through the history. The price has the plot's
  height; a liquidation price beyond it is named at the edge it lies beyond with how far it is ("Liq. without 59.14
  · 16.3% below"), and "Show liquidation levels" brings both into the scale with the room between them. Open positions are cards under the chart: result, liquidation price, protection and
  when it ends, Close.
- *Pro* (`src/components/pro/`, by ab-program, merged from branch `webpro`): its own compact header, the full chart,
  the book with depth, recent trades from the program's fill events, market and limit orders (post-only,
  reduce-only, an expiry), the protection ladder's strikes and terms, and tables for positions, open orders, history
  and funding. Its code is fetched only when Pro is shown.

Both tickets are priced by the same engine and send the same order: `src/components/trade/useTicket.ts` holds the
quote, the protection in force, the two liquidation levels for the chart, what the order takes from the wallet, and
the one action the button offers with what stands in its way. The page is built on the server for Simple; a browser
that chose Pro says so on `<html>` before the first paint, and the Simple screen is held back until the Pro one has
taken its place (checked frame by frame: it is never shown). The earlier single Trade screen (the order compared
without and with protection in two columns, and a chart of what it pays at each closing price) is no longer mounted
and was removed; it is in the history at aa857f2.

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

## Two clients, one interface

The pages talk to one interface, `AbhayaClient` (`src/lib/client/types.ts`). Which implementation runs is one setting:

| `NEXT_PUBLIC_ABHAYA_CLIENT` | client | what it is |
|---|---|---|
| unset / `mock` (default) | `src/lib/client/mock.ts` | a browser stand-in (see "What is mocked" below) |
| `devnet` | `src/lib/client/chain.ts` | the Abhaya program on Solana devnet (`VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK`) |

```bash
cp .env.example .env.local      # fill in ABHAYA_RPC_URL and ABHAYA_FEE_PAYER_PATH
NEXT_PUBLIC_ABHAYA_CLIENT=devnet ABHAYA_DIST_DIR=.next-devnet pnpm exec next dev -p 3201
node --import tsx scripts/devnet-smoke.ts http://localhost:3201   # a 0-SOL owner through the relay, on devnet
```

The relay's fee payer is the keypair file named by `ABHAYA_FEE_PAYER_PATH`. On a host with no files it is given as
`ABHAYA_FEE_PAYER_SECRET`, the same content as a string (the JSON array of the keypair's 64 bytes), read only when the
path is not set, so a wrong path fails visibly and never switches keys quietly (`src/lib/server/payer.ts`, tested).
Neither is logged or returned; a failure logs its reason, never what was read. The deployed build (Vercel, root
directory `web`, branch `main`) sets `NEXT_PUBLIC_ABHAYA_CLIENT=devnet`, `NEXT_PUBLIC_PRIVY_APP_ID`, `ABHAYA_RPC_URL`
and `ABHAYA_FEE_PAYER_SECRET`.

### The devnet client

- **Reads** go through `/api/rpc`, a proxy to the server's RPC endpoint (its URL can hold an API key, so it never
  reaches the browser). It forwards a short list of read methods and refuses the rest (`requestAirdrop`,
  `sendTransaction`, program-account scans of other programs): `src/app/api/rpc/route.ts`.
  Config (σ, margin parameters, fees), the Pyth oracle accounts, every Market with its book, the owner's margin account
  and USDC token account are decoded in `src/lib/chain/read.ts` with the program's IDL.
- **Writes** are built in `src/lib/chain/tx.ts` with the relay as fee payer, signed by the owner, and posted to
  `/api/relay`, which co-signs and sends. The owner never needs SOL. The relay co-signs only this program's user
  instructions, with its key as fee payer and rent payer and nowhere else; the rule and its tests are
  `src/lib/server/relay.ts` and `relay.test.ts` (a transfer of the relay's own SOL is refused, as are keeper and admin
  instructions, a forged signature, a second owner). Account-creating transactions are rate-limited per caller.
- **What was run on devnet from this app** (2 Dec 2026, relay `BY9KfSQvm2EUqJJFotW5F8qKEy2rsMbsCfBdCtkyech6`, owners with 0 SOL):
  - script: init_user + faucet + deposit in one transaction [`42oAU2Zc…`](https://explorer.solana.com/tx/42oAU2ZcQdCqdSPdoeZKxFxT1qHEMrefHiPKPd8AR5jcMFGAp9nCrHGff9mnbY7uumXdJfRwwfvjAqhuJgUhoys2?cluster=devnet), withdraw [`rSXSPaCR…`](https://explorer.solana.com/tx/rSXSPaCRkEyuaDswYNbRm4CKrqQXhcZnKP547YKBLrd8rzLY8BEcnXCygRDnqSg3s2WM4h7aCVLAfGqGh8tzKoc?cluster=devnet)
  - browser: deposit + `place_protected` + `set_auto_roll` in one transaction, one owner signature (1.391 SOL long with
    16 contracts of "SOL below 68"), 41,730 compute units [`4UVMLPMd…`](https://explorer.solana.com/tx/4UVMLPMdHK2V5oR5VkH9i3fhXzTTVbi4icZJ8QBiMBkRmqCUPVbhuU1jVBiVVMd7iek537ydPCkbbyt6eqSZujSr?cluster=devnet);
    reduce-only close [`3DD39XLe…`](https://explorer.solana.com/tx/3DD39XLe9UTcFWaNwShXzgLzAnLBdzGSHHanukQvTxQwZKTVuJHiYwSbiUdJDLfvvEuYNHaeD4PJBfEM2LqgRovS?cluster=devnet); withdraw [`j87pFWFi…`](https://explorer.solana.com/tx/j87pFWFiTVSmVK6nFQPHsYYhCgTcZBvkcUWCdGkL3rMZqhjvHuyE3tjArghoEbzQ8B8BaiH2tNHQSv8JhzNqy1z?cluster=devnet)
  - browser, after the program's v0.2 upgrade (auto-renew is per protection leg, so `set_auto_roll` names the leg's
    market): deposit + `place_protected` + `set_auto_roll` in one signature, 1.386 SOL long with 16 contracts of
    "SOL below 64.80" at $0.01 each, 41,311 compute units [`4By4QzWE…`](https://explorer.solana.com/tx/4By4QzWEDnuYLwStKQoZpN8xGbVRtNmh9xBrZUGptXR8JkgDugKufSXsA62LyBN2SkQ8JxsQLoRii1pe26ENrdEh?cluster=devnet)
- **Sending.** The owner signs once; the same bytes are posted to the relay again on a 429, a timeout or a lost
  answer, and the relay's signature over them is deterministic, so it is always the same transaction
  (`src/lib/chain/send.ts`, `relaySend` in `src/lib/server/relay.ts`; the bots' rule, `bots/src/lib/send.ts`). A refusal
  is believed only after the signature's status has been looked up; "expired" only after the blockhash is gone. A
  new order is never rebuilt and sent by itself. The order buttons lock at the click, and the client refuses a second
  write while one is on its way. Tests cover "landed but 429 on confirm", a lost answer, a refusal on a re-post, expiry.
  Run on devnet after this change: script [`bap82Zbi…`](https://explorer.solana.com/tx/bap82ZbiUjgqpxT4xtWTWmyMoWobiGHiLrpHGitEvQsvMqinigM9mP8WRyBYEM3FfQH46yxNbmm261huTy2YKYD?cluster=devnet)
  and [`GFBR2VNq…`](https://explorer.solana.com/tx/GFBR2VNqfuvGwoAhYmG2zHNWKweLj6dqc3uiwJ7y29KWgB5k6AxjwaeWoX6AZwHmRqJxDgecs3q8533HcqihZXp?cluster=devnet)
  (each posted a second time: same signature back, balances unchanged); browser: protected open
  [`ecs1GkJg…`](https://explorer.solana.com/tx/ecs1GkJgbwPHrs39RgWCvBdHK7WUyBkQE87fcDBBcQCDHNwLjXPUYrbv43ux9PkihpvVmsiyeWRKjkDxCXaQq8C?cluster=devnet),
  close [`4kvSX1zL…`](https://explorer.solana.com/tx/4kvSX1zLY58TNVdn1pQ7PTr3dJLJyxphRDkgakgRqQGdDW3Y1weKU8zXDCfDwuEcEeC2xUdw8xu5tTyrDaj2Razg?cluster=devnet),
  withdraw [`5BiX35dE…`](https://explorer.solana.com/tx/5BiX35dEhWXgnCzDYG3RGyBReQpRh3NaoB9i7uAYicQTdgmYRo7dA3GLUegc2oaa4gdWGy8eYVZqgudGH77PT8QX?cluster=devnet).
- **Still a stand-in in devnet mode:**
  - Sign-in. With `NEXT_PUBLIC_PRIVY_APP_ID` set, the devnet build signs in through **Privy**
    (`@privy-io/react-auth` 3.52.2), in **our own dialog** on Privy's headless hooks: Privy's own screens are never
    opened (`src/components/shell/SignInModal.tsx`, `SignInPrivy.tsx`; the provider is `PrivySession.tsx`). Three
    ways in: *Continue with Google* (the page leaves for Google and comes back signed in), *an email and a six-digit
    code*, and *Connect a wallet*. Google and email make an embedded Solana wallet that signs without a popup. A
    wallet connects, then signs a sign-in message (not a transaction, no fee), and that signature is the sign-in.
    *The wallet panel* always names Phantom and Solflare. One that is in the browser connects. One that is not is a
    link to its download page with a line saying to reload afterwards (on a computer), or a link that opens this page
    inside the wallet's own app (on a phone: `https://phantom.com/ul/browse/<url>?ref=<origin>` and
    `https://solflare.com/ul/v1/browse/<url>?ref=<origin>`, as the two wallets document them). Any other wallet found
    that is on Solana, connects and signs messages there is listed after those two; a wallet that announces itself
    but holds only other chains is not. The wallets are found by the Wallet Standard's own handshake
    (`src/lib/standardWallets.ts`), so the list is there at once, and everything asked of a wallet is asked of that
    object, the page's own reference to it: connect (silent when the site is already trusted), then sign the
    message, with the wallet's first Solana account. Privy is used for two things only: the message, which carries
    its nonce, and taking the signature. *The message names mainnet, on purpose.* It has a "Chain ID" line, and a
    Phantom reads the message before showing it and refuses, without asking its owner, one that names another
    network than the wallet is on (code -32000, "the chain ID does not match the provided chain ID for
    verification": a real Phantom on production, 3 Dec 2026, when the line said devnet as this app's cluster does).
    Every ordinary Phantom is on mainnet. Privy will not take a message without the line (400), but writes it for
    whichever network it is asked for and accepts either, so the wallet is asked with mainnet's message first, and
    only if it refuses that unasked (its Testnet Mode is on) with devnet's, then testnet's; if it refuses them all
    and offers `solana:signIn`, it is asked that way last. Nothing on chain depends on that line: the signature only
    proves who holds the address, and every transaction still goes to devnet through this app's RPC route and relay.
    Under the rows, a Phantom owner is told that Phantom is on mainnet unless its Testnet Mode is on, and where that
    is, because what Phantom shows before a signature is worked out on its own network (said for Phantom only: it is
    the one wallet this was measured and documented for). While a wallet has been asked and has
    not answered, the panel says what it is waiting for and offers *Stop waiting*. A failure is a plain sentence
    with the wallet's own words under it as *Details* (name, code, message; anything long enough to be a signature,
    a token or a key is cut out), and the same line goes to the console, so a report from a real browser says what
    happened. A request closed in the wallet is said as that: a locked wallet cannot be told apart from a dismissed
    prompt (Phantom answers 4001 for both), so the sentence only suggests unlocking. The rows, the links, the choice
    of account and the sentences are in `src/lib/signin.ts`, tested.
    **Run on 3 Dec 2026
    with the Privy dashboard's test account** (a fixed test email and code, not a person's inbox): sign-in in the
    browser shows the embedded wallet `E86Yeucm…KheGXb` and reads its account. That wallet holds 0 SOL and its first
    four transactions all carry the relay as fee payer and the wallet's own signature: init_user + faucet
    [`2ADKoTRM…`](https://explorer.solana.com/tx/2ADKoTRMcFx8uaCUD1VqddL5h3NmonbYxBpMKw6wPerr9jSXvMdquZUe3RMSJXHTBpXmKEggPfB8YgerpSLX5d9A?cluster=devnet),
    deposit [`5zLkhaFp…`](https://explorer.solana.com/tx/5zLkhaFpta5ov1Eome1cCDvNP5bRHr23xektkbB5kpsFAQpiWui3xygEJRuPjHwSz8HNwu8fqoqpJBe5rM3avrJn?cluster=devnet),
    place_protected + set_auto_roll [`2eF5EXC8…`](https://explorer.solana.com/tx/2eF5EXC8kyTni2rwLGNKCHSCJUDMHigM1ByYtVe26SdxCoG4Vzy58nFgcARwwf4D1Zsorz7eLMj6eyeKSJhNJPn6?cluster=devnet),
    place_order [`2c6SNofG…`](https://explorer.solana.com/tx/2c6SNofGppvDRzdNMRTXZnHasvDZB21hkR7TfcPhzETvaV3fMdSa9UU9BmiS4Gj5tbXb3jynGMfPm9zQx1vo2Wi4?cluster=devnet)
    (sent during the program agent's end-to-end run through this app).
    The wallet path was run end to end in headless Chromium with stand-in wallets that speak the Wallet Standard,
    one built to behave as a real Phantom was measured to (announced by the handshake only, a new features object
    on every reading, its own account object insisted on, a sign-in message checked against the page's host and
    origin before it is shown): connect, sign, Privy accepts the signature, the header shows the wallet's own
    address; and the same through `solana:signIn` when the message is refused unasked. Also run: a closed request
    at each step, a wallet that never answers, one that shares no account, and an Ethereum-only wallet (not
    listed). The stand-in refuses a Chain ID that is not its network exactly as the real Phantom did: with the old
    devnet message it fails as production did, and with this flow it signs in on mainnet at the first asking and
    with Testnet Mode on at the second (siws/authenticate 200 each time). **Not yet run:** the real Phantom with
    this flow; whether a Phantom on mainnet will sign this app's devnet transactions after signing in (its
    documentation says it warns when it cannot simulate a transaction, and that Testnet Mode is how test networks
    are used; it does not say it refuses); a real person's email
    inbox; a real Google account (only the hand-over to Google was checked); the real Phantom and Solflare
    extensions; and a real phone, so the two open-in-app links are built as documented but were not followed on a
    device. A **test wallet** (a devnet keypair made in the browser and kept in its localStorage,
    `src/lib/session.ts`) is offered only when the page's address carries `?testwallet=1`: it is for scripted
    end-to-end runs and is not something a visitor sees. The relay does not verify a Privy token.
  - The chart: 25 hours of five-minute candles from the first keyless source that answers (`/api/prices/history`:
    Coinbase Exchange, Binance, Binance's public market-data mirror, then CoinGecko and DefiLlama price lines turned
    into candles), with live candles from the on-chain oracle on top. The 24-hour figures are computed from those
    same candles. If no source answers, the page says so and draws from the live price. Exchange prices (some quoted
    in USDT) and the oracle's differ by a few basis points; the price the ticket trades on is the oracle's.
  - History is read back from the chain (E2E run 3, F6/F7/F3), so every browser signed into the same wallet sees the
    same list, whoever sent each transaction: this browser or another, Simple or Pro, the relay, the keeper. The
    reader (`src/lib/client/chain.ts`) lists the signatures of the margin account and of the owner's USDC account (the
    faucet touches only that one), reads each transaction once per device and keeps the decoded facts in this browser
    by signature; `src/lib/chain/history.ts` decodes them from the program's events (deposits, withdrawals, fills on
    either side, protected opens, renewals and skipped renewals, liquidations, claims, resting orders) and from its
    instructions for what no event says (auto-renew on with its cap or off, the faucet's amount);
    `src/lib/client/historyLines.ts` replays them oldest first, so a line says what a trade did to the position and,
    on a close, which protection stayed in the account because nobody bought it back. Both are tested on two real
    devnet histories (`src/lib/chain/fixtures/history-logs.json`). Cost: the two addresses' newest signatures once a
    minute and just after a send, and each transaction once per device; a browser with nothing kept rebuilt the test
    wallet's 12 transactions in under 8 s for 22 calls. A line this browser writes for a transaction it has just sent
    is shown until the chain's own line for it arrives.
  - Close asks first and says what it will do (E2E run 3, F2): the position sold to the book; each protection leg sold
    back where someone bids for it, or kept under Contracts (still paying if the price ends past its strike) when nobody
    does; auto-renew stopped; nothing withdrawn. It is one transaction. The result says what became of the protection
    ("Sold 40 of 200 protection contracts; 160 kept, under Contracts", F8) and offers taking the free cash out as its
    own step; a withdrawal of everything from an account that holds nothing else takes the balance to the last
    micro-dollar, so no dust is left (`src/lib/client/closePlan.ts`, `src/components/trade/CloseFlow.tsx`). Checked on
    devnet: one transaction for the close, then the withdrawal when asked. The mock client follows the same rules.
  - The ticket offers only protection rungs on the keeper's current ladder (`isActiveRung` from `@abhaya/shared`: the
    ones the market maker quotes); a rung left behind by a re-laid ladder shows in Portfolio if held, never on the ticket.
  - Program v0.5: a resting order may carry a time after which it cannot fill. Every book the app reads leaves such
    orders out once their time has passed (`live` in `src/lib/chain/read.ts`), so the prices on the ticket are only
    ones that can fill, and a book made of expired quotes counts as "Liquidity paused". The app's own orders fill at
    once or not at all and carry no expiry. The renewal window follows the program's six hours. An account's debt
    after a resolved bankruptcy is shown on Portfolio.
  - Settling without the keeper: `/api/settle` builds `settle_outcome` (and `claim` for the caller's position) from
    what is on chain and the relay pays; the client asks for it 20 s after the time of a market it holds, and for one
    market it is looking at after 45 s. It has been run up to the program's answer only: at the 18:00 UTC settlement of
    2 Dec 2026 it reached the program twice (`BadOracle`: the feed had no price past the time yet) and the keeper
    settled first, about 28 s after the time. It has not itself landed a settlement. It asks seldom
    (`src/lib/client/settleHelp.ts`, tested): a market the account holds is asked again after a refusal at 1, 2, 4, 8
    and then every 10 minutes; one it does not hold is asked once, and only in the quarter of an hour after its time.
    A refusal by the program is answered as "nothing done" with the program's reason, not as a failed request. (Until
    3 Dec 2026 every refused market was asked again every eight seconds: dozens of failed requests a minute on a page
    with a few markets the oracle had no price for.)
  - What an open tab costs the RPC plan (a scan of the program's accounts is 10 credits, any other call 1; measured
    with `scripts/rpc-credits.py`, signed out, on 3 Dec 2026). Before: 3,024 credits an hour for one tab, the same
    whether it was being used, left alone or in the background. Now the page reads on a beat that follows its use
    (`src/lib/client/chain.ts`: 2.5 s while it is used, 10 s once untouched for 45 s, 30 s after five minutes),
    reads nothing in the background and everything once when it comes back; the venue's four accounts are a call of
    their own, the same from every visitor; the markets already known are re-read by address (1 credit) and the
    scan that finds new ones runs every 5 minutes instead of every 25 s. Measured: 660 an hour left alone, about
    1,400 while in use, 0 in the background. The proxy (`src/app/api/rpc/route.ts`) remembers answers for a time
    that suits each call (the venue read 2.4 s, the books 15 s, the scan a minute, a confirmed transaction ten
    minutes) and shares requests in flight, so visitors at the same time cost about what one does: three idle tabs
    together sent 33 calls upstream in 180 s, the same as one alone, with 66 answered from memory. A read made just
    after a transaction asks past that memory. The landing's live price is read only while it is on screen.
  - The first price on Trade waits only for the config (the oracle's address) and one read of the oracle, never for the
    scan of every market or the relay's key (E2E run 3, F4: a cold page once waited 40 s behind them). The config's
    figures are kept in this browser and read again in the background, so a page opened again asks for the price at
    once. Measured on a production build: 2.1 s on a server's very first request, 0.5 to 0.8 s for a new browser,
    0.3 s for a browser that has been here before (it was 2.2 to 3.1 s on production, every time).
  - Upkeep banners come from accounts only (`health` in `src/lib/client/view.ts`): "Liquidity paused" when a perp book
    has had no live quote on a side for twenty seconds (a quote refresh is not a pause), "Keeper delayed since HH:MM"
    for what the keeper has actually missed: funding three minutes overdue, or a market still open 120 s after the
    oracle has had a price at or past its time, the program's own line for a late settlement (the feeds post about
    once a minute, so a settlement 30 to 70 s after the time is ordinary and is not called late; on 3 Dec 2026 the
    banner went up a minute after the time whether or not a price existed, then 45 s after the price, which still
    fired on most 10-minute expiries). They never block closing or withdrawing.
  - What became of a settled contract is read back from the chain, so it is in the history whether or not this
    browser was open when the keeper paid it out, and after the market account has been closed: the account's own
    transactions hold the program's `Claimed` event (what was paid, and the transaction the line links to), the
    market's hold `Settled` (the price, how long after its time that price was published, the late mark). A closed
    market's terms are in neither; its address is derived from them, so they are found again by trying the strikes
    near the settlement price (`src/lib/chain/settlements.ts`, tested on a real devnet claim whose market was closed
    a minute later). What the account held comes from replaying its history; when that does not reach the account's
    creation, only the payout is said.
  - A renewal the keeper skipped is shown on the protection's row and once in the history ("Protection did not renew:
    it would cost $6.10, above your cap of $5.00. Trying again until 07:55."), read from the program's `RollSkipped`
    event in the keeper's transactions (`src/lib/chain/events.ts`, tested on two real devnet transactions); a renewal
    is recorded from `ProtectionRolled` with its cost. The mock keeper reports its skips the same way.
  - The account's equity subtracts what its perps owe and the program has not yet taken: funding since the position's
    snapshot and, since program v0.3, its side's share of any socialized loss (`owed` in `src/lib/chain/read.ts`).
  - What the ticket shows before signing is the shared engine's preview with the program's own parameters and books;
    the program's margin check decides. A perp order deposits a 0.5% buffer so a price move before the block does not
    fail it; the buffer stays free in the account. A purchase of contracts on their own (Markets) deposits what the
    order can cost at its limit price, in cash: the program requires the account's cash to stay at zero or above, and
    contracts already held do not count as cash (`outcomeDeposit` in `src/lib/client/view.ts`; the Trade ticket's
    deposit has the same floor for its fee and its protection's price).
  - Close turns auto-renew off on the position's protection in the same transaction, before it sells it: what the
    book does not take back stays until it settles, and does not renew. Portfolio lists such a contract under
    Contracts as "Protection, its position is closed", with its renew state and, while it is still on, the switch.
  - Opening with protection sets that protection's auto-renew by one rule (`src/lib/client/rollPlan.ts`, tested): a
    new leg is opted in; a leg left over from a closed position, taken up by a new one, is opted in again (closing
    had switched it off, and without this the new position's protection did not renew although the ticket said it
    would: found by ab-program on devnet, 3 Dec 2026); a leg that already renews has its ceiling raised to cover the
    larger leg; a leg its owner switched off while the position was open stays off.

## What is mocked today

In the default (mock) client nothing talks to Solana. Every item below is a stand-in, and each file says so at its top.

| what | stand-in | file | replaced by |
|---|---|---|---|
| wallet and margin account, orders, settlement, liquidation, auto-renew | kept in the browser's localStorage behind the `AbhayaClient` interface; orders fill level by level against the mock books and fail whole if the book or the margin check cannot take them; "signatures" start with `mock:`; funding is not simulated | `src/lib/client/mock.ts` | `src/lib/client/chain.ts` against the program (`NEXT_PUBLIC_ABHAYA_CLIENT=devnet`) |
| which outcome markets exist | the keeper's listing rules run in the browser (hourly strikes near the money; Protect strikes at fixed distances on both sides of the price); ladders are centred on the current price (on-chain a strike never moves once listed) | `src/lib/venue/sim.ts` | the program's Market accounts |
| order books | the market maker's quote function at zero inventory and zero oracle confidence | `src/lib/venue/sim.ts` | the books inside the Market accounts |
| σ per asset | 30-day realized vol of hourly closes (Coinbase, else Binance, else Binance's public data mirror), computed like the bots' vol service (`/api/sigma`); 0.737 / 0.582 if no source answers | `src/app/api/sigma/route.ts`, `src/lib/engine/params.ts` | the program's Config (`sigma_bps`) |
| live prices | Coinbase public market data through `/api/prices`; when Coinbase does not answer (it is blocked on some networks) the route reads the Pyth price accounts the devnet program reads instead, which have no 24-hour figures, and says so in its answer (`source`) | `src/app/api/prices/*` | the program's oracle (Pyth) |
| sign-in and wallet | a practice account with a placeholder address (the app shows no "demo" label: the sign-in panel says the market and the account are simulated); no wallet, no signing (Privy is only loaded in the devnet build) | `src/lib/session.ts` | the devnet build |
| faucet | adds $1,000 to the mock wallet | `src/lib/client/mock.ts` | the program's `faucet` instruction through a server relay |
| the landing's settlement price | none: in both builds it is read from the Pyth price accounts the devnet program reads (`/api/oracle`), and the page says so when they cannot be read | `src/app/api/oracle/route.ts` | — |

Known differences between the mock and the program, beyond the above: auto-renew (switched on per protection leg in
both) rolls into the same strike at the next expiry of the same series, as the keeper does (the keeper's next Protect
expiry is the next daily one; the mock adds one period of the leg's own series); a close always completes (beyond the book's depth the
mock fills the rest at the last level); perp taker fee 5 bps and liquidation fee 1% are the proposed values.

## The 10 Oct 2025 evidence

There is no replay feature (removed 2 Dec 2026: the app is for trying hands-on). The landing still quotes that night
as static evidence. `src/content/oct10-2025.json` holds real one-minute SOL and BTC candles for 10 Oct 2025,
19:40–23:40 UTC, and the 30-day realized volatility up to the event, cut from ab-bots' Coinbase fixture by
`scripts/cut-oct10.mjs`. `src/lib/evidence/oct10.ts` asks the app's own ticket what it would have offered at 20:00 UTC
(same `quote()` as the Trade page, same listing and quote rules, the shared engine), then runs the night's prices past
the two accounts. The landing's copy is generated from the result, whatever it is. It is an engine preview, not
on-chain transactions. The protection figures follow the keeper's listing constants and the market maker's quote
constants, so they move when ab-bots changes either.

The full figures are the docs page "10 October 2025, priced" (`/docs/10-october-2025`, the file
`content/docs/10-october-2025.md`): for SOL and for BTC, the order priced twice, each account minute by minute, what
the protection was and what it cost, and every strike listed that evening. The page is written by
`scripts/oct10-page.ts` from `src/lib/evidence/oct10Page.ts`, never by hand, and `pnpm test` fails while the page and
the engine disagree; so this README quotes no numbers from it. The landing links to it from the night section.

The "$19 billion liquidated" figure is CoinGlass's, linked on the landing and on that page to Decrypt's report of
11 Oct 2025.

## Icons and link previews

The tab icon is the Wordmark's mark, one candle: `src/app/icon.svg` on a 16-pixel grid, ink that turns light on a
dark tab bar (`prefers-color-scheme`); `src/app/icon.png` (32) and `public/favicon.ico` (16, 32, served without a link
tag, for clients that ask for it by name) draw it on the paper ground for browsers that take no SVG;
`src/app/apple-icon.png` (180) for a phone's home screen. `scripts/icons.py` draws the rasters. A shared link shows
`src/app/opengraph-image.png` (and its twin `twitter-image.png`, 1200 x 630, 18 KB): the Wordmark, the one-liner in
the display face, and SOL's five-minute candles on 10 Oct 2025 falling through the liquidation price without
protection and staying above the one with protection, from the same evidence as the landing
(`scripts/og-image.ts` writes the page, `scripts/og-image.py` photographs it). Titles and descriptions are in
`src/lib/siteMeta.ts`; a docs page shows its own over the same image. Checked in real Chromium tabs, light and dark.

## The docs

`/docs` is built from Markdown files in three folders of the repository, merged by slug, a later folder winning:
`web/content/docs`, then `bots/docs/site`, then `program/docs/site`. Each author writes in their own tree, and a real
page replaces the placeholder that has its slug. **The 19 files in `web/content/docs` today are placeholders**: each
names its page and says it is being written. `ABHAYA_DOCS_DIRS=<dir>:<dir>` adds folders, to preview pages before
they are merged.

- Frontmatter: `title` and `group` (required), `order`, `description`, optional `slug` (default: the file name) and
  `code` (repository paths, listed at the foot as "In the code"). A file without a title or group is left out with a
  warning. Groups, in order: Get started, Concepts, Reference, Operate, Background.
- Body: plain Markdown with GFM. It is read with `marked`'s lexer and turned into React elements by
  `src/components/docs/Markdown.tsx`: no HTML from a page is ever injected (an HTML block is shown as text), and only
  `http(s)`, `mailto`, site paths and `#` anchors become links.
- Pages are generated when the site is built (`generateStaticParams`, `dynamicParams = false`); nothing is read from
  disk at request time. `/docs/<slug>/raw` is the page as Markdown ("View as Markdown", and for programs).
- The page: the sidebar by group, "Copy page" (the page's Markdown), "On this page" following the scroll, previous
  and next, light and dark. The pipeline is `src/lib/docs/` (tested).

## Design

Tokens, type scale, rules and motion come from the Canary Court site (same owner). Fonts: Apfel Grotezk (SIL OFL,
`src/fonts/OFL.txt`) and Erode (served by Fontshare).

**No hue, with one exception** (Tama, 2 and 3 Dec 2026): ink, graphite, silver and paper everywhere. The exception,
made for the app alone on 3 Dec, is direction: a muted green and red (`--up`, `--down` in `globals.css`; `text-up`,
`text-down`, `bg-up/10`, `bg-down/10`) for a price that rose or fell, a long or a short, a gain or a loss, and for
nothing else. The landing, the film and the docs do not use them. Colour is never the only sign: a result keeps its
plus or minus, an up candle is hollow and a down candle filled, a side says long or short. The two colours clear
4.5:1 as text on every ground of ours and on their own tenth-strength tint, and stay apart for red-green colour
blindness. Levels, labels and other numbers are ink; a status is a solid, hollow or dim square beside its word. Charts have a hover and keyboard readout and a table of the
same data.

**The landing and the docs** follow one layout system (Tama, 3 Dec 2026: the structure of the Agate site, not its
copy or pictures): one framed container the same width in every section, hairlines down its sides and across the
page between sections with a small cross where they meet, sections alternating between paper and night, section
heads with the heading on the left in the display face and a short line on the right, three cards each with a small
mock of the product, half-and-half panels, a questions accordion, a closing line with two buttons, and a footer of
four link columns (`src/components/site/`, and `band`, `frame`, `cross`, `dots` in `globals.css`).

**Waiting** is drawn, not written (Tama, 3 Dec 2026: no sentence on the screen while something loads, and no
spinner). One kit, `src/components/ui/Loading.tsx`, in the motif of the landing's opening, small candles whose pins
extend and whose bodies grow one after another: `ChartSkeleton` where a chart's candles will be (the Trade chart with
no candles yet; the Pro screen while its code arrives, or before the page's script runs for a browser that chose
Pro); `CandleLoader`, three small candles in a line of text (a button that is sending, earlier candles being read,
another candle size being read while the previous one stays dimmed); `Skel` and `SkelRows`, bars where figures and
rows will be (the ticket's figures and the big price before the price is read, Markets' ladders before they are
read, Portfolio before the account is read: an account that has not been read is marked `loading` and its figures
are bars, not $0.00). Each is the size of what replaces it, so nothing moves when it does; each says what it stands
for to a screen reader only; with reduced motion nothing moves. A failure still says so in words, with Retry.

**Light and dark**, for the whole site (`src/lib/theme.ts`, tested). One choice, made with the moon or sun in either
header and kept in the browser. Until it is made, the landing and the docs are light and the app (Trade, Markets,
Portfolio) follows the system. A script in the document's head applies it before the first paint, so no page comes up
in the wrong theme; the toggle keeps it right on a move between the app and the rest of the site, and when the system
itself changes. Every component reads the tokens, so both themes are the same markup.

**The app's header** is one row on a wide screen and stays at the top. Under 1024 px the places (Trade, Markets,
Portfolio) take a row of their own under it, and that row is the one that stays while the page scrolls.

**The hero and the film are one pinned screen** (`src/components/landing/HeroStory.tsx`; Tama, 3 Dec 2026: the
reference site's pattern, with our own unit, the machined candle).

- *The chart.* On paper: the claim, two buttons, and SOL on the evening of 10 Oct 2025 in five-minute candles
  (19:50 to 22:30 UTC, from Coinbase's one-minute prices), each drawn as a small machined candle: aluminium when it
  closed up, graphite when it closed down, steel wick pins, a candle thinner than a dollar drawn a dollar thick. The
  two liquidation prices of a 10x long opened at 20:00 UTC run across it. It is a 2D canvas: 32 candles, shaded with
  gradients whose graphite and steel are the tones sampled from the film's first frame.
- *The opening*, on every full load of the page, a refresh included (Tama, 3 Dec: staged as the reference site's
  is, with our own unit). About 3.1 s, drawn on the same canvas as the chart: a grid of cells on the paper; one cell
  darkens and a candle stands in it, the 20:55 one whose wick dips under the liquidation price; then a plus of five;
  the view goes right into that candle (brushed graphite, the steel pin, the bevel) and out again through the
  scales, one candle, a few, a field of them scattered over the grid; the field settles into the chart, each
  column's own candle coming from where it waited to its place and its real size while the rest leave; and the
  words come in out of a blur. No spinner. The field's candles are all one size: nothing in it is data until it
  settles.
  The words are held back and the page does not scroll while it plays (`data-loader` and `data-lock` on `<html>`,
  set before paint by the script in `Hero.tsx`; `HeroStory.tsx` ends both when its opening ends, so they stay in
  step however late the script arrives, and the head script ends them by itself after 3.5 s if it never does). A
  scroll, a key or a press hurries it: it is not cut, it plays out six times as fast. It does not play under reduced
  motion; when the page comes back up part-way down (a refresh or a step back while scrolled: the browser puts the
  page where it was, as the reference does) or with a `#hash` (the page goes to the anchor); on a move back to the
  page inside the site; or with `?loader=0`, which the scripted checks use.
- *Left alone.* The evening plays on: a candle every 1.3 s, through the fall to 22:30, then it starts over.
- *Scrolling* dives into the chart onto that 20:55 candle while the ground turns dark, and ends on the underside of
  its body and its wick. There the film takes over: its first frame is the same candle from the same place.
  The page's candle is five minutes long and the film's is fifteen (20:45 to 21:00): they share their close and their
  low, so their lower halves are the same, and at the hand-over the frame shows only that (the body's upper end and
  the wick's tip are out of frame in both).
- *Reduced motion.* The finished chart, still; no dive, no pinned track; the film's last frame follows as a still
  with its figures (`FilmStill.tsx`).

**The film** is a scroll-driven sequence of frames of a machined object, the same evening as a row of 15-minute
candles standing on pins (the form and storyboard Tama approved on 2 Dec). Since 3 Dec it opens on a close-up of the
crash candle and pulls back to the row as it stands at 20:59 (36 new frames; 18 for the phone framing), then
continues with the first cut from that frame on: 133 frames in all, 67 on a phone.

- *What it shows.* Bodies are bars from open to close, brushed aluminium when the candle closed up and graphite when it
  closed down; wicks are polished pins to the high and the low; each candle stands on a dark pin with a groove per
  dollar; a smoked-glass blade sits at the unprotected liquidation price and the steel base's top is the protected one.
  Everything is to scale from the real tape (Coinbase 1-minute candles, the bots' fixture), with one drawing convention:
  a body thinner than about a dollar is drawn a dollar thick so it can be seen. The night's low stops 14.45 above the
  steel, and that gap is in the picture.
- *Where the numbers come from.* The two levels are read from `assets/blender/levels.json`, which
  `scripts/hero-levels.ts` writes from the same evidence the landing quotes, so the picture and the page cannot
  disagree; re-run both when the engine's or the bots' rules change. The film itself has no text in it: every figure
  on screen is HTML laid on the object at positions exported from the film's own camera
  (`src/content/hero-film.json`).
- *How it is made.* `assets/blender/candles.py` (Blender 5.2, Cycles, 320 samples and OpenImageDenoise, AgX, a 110 mm
  lens, softboxes only: no emissive material, no glow, no compositing). It is self-contained: it needs Blender, this
  folder and the fixture in `bots/fixtures`. `--shot film` renders the first cut (151 frames at 1600x1000; `--portrait
  --frames 76` the phone framing at 720x1080), `--shot open` the opening (36 frames; 18 with `--portrait`), `--shot
  track` the label positions for the film as the page plays it; `film_encode.py` puts the opening and the first cut
  from its 20:59 frame on in order, flattens the frames over the film's ground and writes WebP into
  `public/hero/film/` (3.0 MB for the desktop set, 0.8 MB for the phone's).
- *How it plays* (`HeroStory.tsx`, `film.ts`, `frames.ts`). Scroll drives it; the frame on screen follows the scroll's
  frame a part of the way each tick, and a position between two frames is drawn as the two blended, so it never
  steps. Every frame's file is fetched once (the opening first); only the frames around the film's place are kept
  decoded (`createImageBitmap`; 22 ahead and 10 behind on a desktop, 14 and 6 on a phone) and the rest released, and
  the film only moves through decoded frames: if scroll runs ahead of decoding it holds, it never skips. Five
  captions follow it at the frame's inner edge, and its figures are HTML laid on the object at positions exported
  from the film's own camera.
- *How smooth it is* is measured, not judged: `python3 scripts/hero-smoothness.py <url>` times every frame of the
  opening (from the moment it starts drawing to the end of the words coming in, loaded by itself after one unmeasured
  warm-up load), of the chart left alone and of one scripted scroll through the story, on a desktop, the same with
  the CPU slowed four times, and a phone. On 3 Dec 2026, on a production build on this machine (GPU-rendered
  Chromium), in all three: the opening 119.5 to 120 fps on average, no frame over 20 ms, worst 17.1 ms; the chart
  left alone and the scroll 120 fps, no frame over 20 ms, worst 9.4 ms, nothing blank and nothing waited for.

`forms.py`, `concepts*.py` and `hero.py` are earlier, rejected rounds, kept for the record: they import helpers from
another repository of the same owner and do not run from this one alone (`public/hero/wick.webp` is the last of
their outputs and is no longer used).
