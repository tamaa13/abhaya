---
title: Limits, stated
group: Background
order: 3
description: What Abhaya is not, yet; every mock, every trusted party and every known gap, in one place.
code:
  - program/SECURITY.md
---

- **Devnet only.** Abhaya runs on Solana devnet. The USDC is a mock token from a faucet (up to 10,000 per call) and has no value. Nothing here is an offer of a financial product.
- **Not audited.** The program has had three independent AI reviews and a self-review ([Security](/docs/security)), and is tested with unit, end-to-end, regression and randomized tests. It has had **no professional audit**.
- **One market maker: ours.** The order books are quoted by the team's own bot. There are no outside market makers on devnet, so books are thin and prices are the bot's.
- **The insurance fund is ours.** The team funded it with 50,000 mock USDC. A real deployment would need a real fund.
- **Single keys.** The program's upgrade authority, its admin and its keeper are each a single team key on devnet.
- **The keeper posts σ.** Volatility for the outcome model comes from the keeper (`set_sigma`), not from an on-chain estimator. If it is older than 6 hours, new risk that relies on the model pauses; liquidation keeps the last value.
- **Settlement uses the price at the time of the call.** A settlement made late uses the sponsored Pyth price at the call, not the price at expiry; anything more than 120 s after expiry is flagged `late` on-chain. Settling from a price published within 2 s of expiry needs a Pyth API key, which we don't have.
- **If the keeper stops:**
  - Settlement, claims, funding and liquidation are all **permissionless**: anyone (the web app included) can call them.
  - New markets aren't listed and σ goes stale after 6 hours, which pauses new protected risk.
  - **Protection isn't renewed**, so it expires unless you renew it yourself.
  - The market maker's quotes carry an expiry and stop filling by themselves.
- **Liquidation is a takeover at the oracle price**, not a sale on the book. It needs a liquidator with enough margin, and the liquidator chooses the size.
- **Limits per account:** 8 outcome positions per margin account (open a sub-account for more); 64 orders per book side.
- **Price history.** The chart's history and 24-hour figures come from Coinbase. When Coinbase can't be reached, the chart draws from the on-chain oracle and the 24-hour figures are blank. The prices you trade at always come from Pyth.
- **The web relay** pays fees and rent for web users and co-signs only this program's user instructions. It does not yet verify the Privy session behind a request.
- **Open web-app bugs** from the end-to-end run (`docs/E2E-RUN-1.md`), being fixed:
  - after Close, protection the book couldn't absorb stays with auto-renew on, but is shown as a plain prediction;
  - a second Predict buy deposits too little and is refused.
- **Not proven on devnet:** a liquidation, which needs a real price move (proven in tests instead).

The program's own list of known limitations, with their reasoning, is `program/SECURITY.md` §7.
