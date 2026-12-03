# Credits: news clips, headlines and sound

The film quotes short excerpts (2 to 4 s each) as commentary. Every clip belongs to its owner. The files themselves are
not in the repository (`film/clips/` is not committed); they are cut from the sources below.

For the video description:

> Short news clips belong to their owners and appear briefly as commentary. Music and sound made for this film.

## With sound and captions (0:06–0:14)

| # | Outlet | Title | Uploaded | Used (source time) | Words | Speaker |
|---|---|---|---|---|---|---|
| 1 | CoinDesk (Markets Outlook) | [Why This Digital Asset Fund Fled to Cash Amid $19B Crypto Meltdown](https://www.youtube.com/watch?v=C19tevnK1Rk) | 2025-10-17 | 02:24.58–02:27.23 | "19 billion is what's reported that was liquidated" | Satraj Bambra, Managing Partner and CIO, Round13 Capital |
| 2 | CoinDesk (Markets Outlook) | [Why This Digital Asset Fund Fled to Cash Amid $19B Crypto Meltdown](https://www.youtube.com/watch?v=C19tevnK1Rk) | 2025-10-17 | 01:50.42–01:54.40 | "the largest liquidation cascade ever in crypto's history" | Satraj Bambra |

Word timings from whisper.cpp (`ggml-base.en`, word level); each cut moved to the quietest 10 ms between words
(-64 dBFS or lower) by measuring the waveform. Shown in black and white; their sound is mixed into the soundtrack.

## The wall, muted (0:14–0:16)

| Outlet | Title | Uploaded | Used |
|---|---|---|---|
| Bloomberg Television | [Trump's Tariff Threats on China send stocks, oil and crypto sinking](https://www.youtube.com/watch?v=XwT8bscjKcc) | 2025-10-10 | picture only: 02:36.5–02:39.1 and 04:06.5–04:09.1 |
| CNBC Television | [Bitcoin climbs after President Trump says trade relations with China will be fine: CNBC Crypto World](https://www.youtube.com/watch?v=t0d91yetvbQ) | 2025-10-13 | picture only: 02:02.6–02:03.6, held (Squawk Box Europe's crypto board) |

Headlines, typeset in the film's own face (no logos):

| Outlet | Headline | Date |
|---|---|---|
| Forbes | [Crypto's Black Friday: Inside The $19 Billion Market Meltdown](https://www.forbes.com/sites/digital-assets/2025/10/13/cryptos-black-friday-inside-the-19-billion-market-meltdown/) | 2025-10-13 |
| CNBC | [The biggest crypto wipeout was led not by bitcoin, but much smaller tokens. Here's what happened](https://www.cnbc.com/2025/10/22/the-biggest-crypto-wipeout-was-led-not-by-bitcoin-but-much-smaller-tokens-heres-what-happened.html) | 2025-10-22 |
| Decrypt (on Yahoo Finance) | [Bitcoin, Ethereum, Dogecoin Down Bad Amid Record $19 Billion in Crypto Liquidations](https://finance.yahoo.com/news/bitcoin-ethereum-dogecoin-down-bad-150401003.html) | October 2025 |

## Data

SOL and BTC one-minute candles for 10 Oct 2025: Coinbase Exchange public candles, cut from ab-bots' fixture
(`web/src/content/oct10-2025.json`). Every figure on screen: Abhaya's margin engine on those prices
(`web/src/lib/evidence/oct10.ts`), as on the docs page "10 October 2025, priced".

## Music and sound

An original score and sound effects made for this film, synthesized from scratch with no samples (`film/audio/score.py`:
the synthesis made for the Canary Court film, re-cut to this one; the effects made here). The two news clips' own
sound is mixed in where they play, with the music ducked under them.

## Product captures

Abhaya on production devnet (https://abhayafi.vercel.app), recorded headless and muted by `film/capture/capture.py` in
a throwaway browser profile with a devnet test wallet made for the film. The protected open in the captures is
devnet transaction 5Q4MyMdvMGMSapSp2uPFJA4C6Uww5RoVLESkXRT7vLbxR89rvjGCNYTqXqGjmVvGY1G5KuDMBDDHFPS9K784E5iT.

## Type

Erode (Indian Type Foundry, ITF Free Font License, served by Fontshare); Apfel Grotezk (SIL Open Font License,
`film/player/assets/fonts/OFL.txt`).
