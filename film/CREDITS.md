# Credits: news clips, headlines and sound

The film quotes short excerpts (2 to 4 s each) as commentary. Every clip belongs to its owner. The files themselves are
not in the repository (`film/clips/` is not committed); they are cut from the sources below.

For the video description:

> Short news clips belong to their owners and appear briefly as commentary. Music and sound made for this film.

## With sound and captions (0:06–0:14)

| # | Outlet | Title | Uploaded | Used (source time) | Words | Speaker |
|---|---|---|---|---|---|---|
| 1 | CoinDesk (Markets Outlook) | [Why This Digital Asset Fund Fled to Cash Amid $19B Crypto Meltdown](https://www.youtube.com/watch?v=C19tevnK1Rk) | 2025-10-17 | 02:24.60–02:27.09 | "19 billion is what's reported that was liquidated" | Satraj Bambra, Managing Partner and CIO, Round13 Capital |
| 2 | CoinDesk (Markets Outlook) | [Why This Digital Asset Fund Fled to Cash Amid $19B Crypto Meltdown](https://www.youtube.com/watch?v=C19tevnK1Rk) | 2025-10-17 | 01:50.44–01:54.35 | "the largest liquidation cascade ever in crypto's history" | Satraj Bambra |

Word timings from whisper.cpp (`ggml-base.en`, word level); cut points to be checked against the waveform when the
clips are cut.

## The wall, muted (0:14–0:16)

| Outlet | Title | Uploaded | Used |
|---|---|---|---|
| Bloomberg Television | [Trump's Tariff Threats on China send stocks, oil and crypto sinking](https://www.youtube.com/watch?v=XwT8bscjKcc) | 2025-10-10 | picture only, about 1 s (time to be chosen) |
| CNBC Television | [Bitcoin climbs after President Trump says trade relations with China will be fine: CNBC Crypto World](https://www.youtube.com/watch?v=t0d91yetvbQ) | 2025-10-13 | picture only, about 1 s (time to be chosen) |

Headlines, typeset in the film's own face (no logos):

| Outlet | Headline | Date |
|---|---|---|
| Forbes | [Crypto's Black Friday: Inside The $19 Billion Market Meltdown](https://www.forbes.com/sites/digital-assets/2025/10/13/cryptos-black-friday-inside-the-19-billion-market-meltdown/) | 2025-10-13 |
| CNBC | [The biggest crypto wipeout was led not by bitcoin, but much smaller tokens. Here's what happened](https://www.cnbc.com/2025/10/22/the-biggest-crypto-wipeout-was-led-not-by-bitcoin-but-much-smaller-tokens-heres-what-happened.html) | 2025-10-22 |
| Decrypt (on Yahoo Finance) | [Bitcoin, Ethereum, Dogecoin Down Bad Amid Record $19 Billion in Crypto Liquidations](https://finance.yahoo.com/news/bitcoin-ethereum-dogecoin-down-bad-150401003.html) | October 2025 |
| The Block | [Crypto liquidations near $10 billion in historic drawdown following Trump's 100% tariffs on China](https://www.theblock.co/post/374266/crypto-liquidations-near-10-billion-in-historic-drawdown-following-trumps-100-tariffs-on-china) | 2025-10-10 |

## Data

SOL and BTC one-minute candles for 10 Oct 2025: Coinbase Exchange public candles, cut from ab-bots' fixture
(`web/src/content/oct10-2025.json`). Every figure on screen: Abhaya's margin engine on those prices
(`web/src/lib/evidence/oct10.ts`), as on the docs page "10 October 2025, priced".

## Music and sound

An original score and sound effects made for this film (synthesized). Any sample used will be listed here with its
source and licence before the film is published.
