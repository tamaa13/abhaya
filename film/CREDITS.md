# Credits: news clips, headlines and sound

The film quotes short excerpts (2 to 5 s each) as commentary. Every clip belongs to its owner. The files themselves are
not in the repository (`film/clips/` and `film/player/media/` are not committed); they are cut from the sources below.

For the video description:

> Short news clips belong to their owners and appear briefly as commentary. Music and sound made for this film.

## With sound and captions (0:05–0:23)

| # | Outlet | Title | Uploaded | Used (source time) | Words | Speaker |
|---|---|---|---|---|---|---|
| 1 | Unchained | [Crypto's Black Friday Crash: What the Hell Happened?](https://www.youtube.com/watch?v=5uUQXhgfqp0) | 2025-10-12 | 01:14.72–01:19.78 | "this Black Friday crash in which we saw $19 billion in liquidation occur" | Laura Shin, host |
| 2 | Unchained: The Chopping Block | [Over $19B Rekt: Perps Break, ADL Triggers, Pegs Snap](https://www.youtube.com/watch?v=Wfa5xdgV3OE) | 2025-10-14 | 02:11.39–02:14.94 | "Over 1.6 million crypto traders were liquidated over that time" | Haseeb Qureshi, Dragonfly (the host: the show's introduction, in the same voice, names the other four) |
| 3 | Coin Bureau | [19B Crypto Crash: Who Is Behind This?](https://www.youtube.com/watch?v=odq4tLVSjQs) | 2025-10-12 | 00:16.23–00:20.47 | "This was the largest liquidation event in crypto history" | Coin Bureau's presenter |
| 4 | CoinDesk (Markets Outlook) | [Why This Digital Asset Fund Fled to Cash Amid $19B Crypto Meltdown](https://www.youtube.com/watch?v=C19tevnK1Rk) | 2025-10-17 | 01:56.09–01:57.74 | "It was a mechanical failure." | Satraj Bambra, Managing Partner and CIO, Round13 Capital |
| 5 | Bloomberg Television (Bloomberg Crypto) | [Bitcoin Still Recovering From Crash, Digital Asset Treasury Boom \| Bloomberg Crypto 10/21/2025](https://www.youtube.com/watch?v=FoJp-pM0R5o) | 2025-10-21 | 00:25.93–00:28.55 | "Bitcoin is bouncing back, extending its recovery" | A Bloomberg Crypto anchor (the description does not name the anchors) |

Word timings from whisper.cpp (`ggml-base.en`, word level, `film/tools/find.py`); each cut moved to the quietest 10 ms
next to the words (`film/tools/cuts.py`: about -60 dBFS or lower where the room is quiet, the music bed's floor of
about -37 dBFS under Coin Bureau and Bloomberg). Shown in black and white; their sound is mixed into the soundtrack.

## The wall, muted (0:23–0:27)

| Outlet | Title | Uploaded | Used (picture only) |
|---|---|---|---|
| Bloomberg Television | [Trump's Tariff Threats on China send stocks, oil and crypto sinking](https://www.youtube.com/watch?v=XwT8bscjKcc) | 2025-10-10 | 02:36.5–02:39.1 and 04:06.5–04:09.1 |
| CNBC Television | [Bitcoin climbs after President Trump says trade relations with China will be fine: CNBC Crypto World](https://www.youtube.com/watch?v=t0d91yetvbQ) | 2025-10-13 | 02:33.0–02:34.0, held (Squawk Box Europe's crypto board) |
| Bloomberg Television (Bloomberg Crypto) | [Bitcoin Still Recovering From Crash, Digital Asset Treasury Boom \| Bloomberg Crypto 10/21/2025](https://www.youtube.com/watch?v=FoJp-pM0R5o) | 2025-10-21 | 01:28.0–01:30.6 |
| Coin Bureau | [19B Crypto Crash: Who Is Behind This?](https://www.youtube.com/watch?v=odq4tLVSjQs) | 2025-10-12 | 02:55.0–02:57.6 |

Headlines, typeset in the film's own face (no logos):

| Outlet | Headline | Date |
|---|---|---|
| Forbes | [Crypto's Black Friday: Inside The $19 Billion Market Meltdown](https://www.forbes.com/sites/digital-assets/2025/10/13/cryptos-black-friday-inside-the-19-billion-market-meltdown/) | 2025-10-13 |
| The Block | [Crypto liquidations near $10 billion in historic drawdown following Trump's 100% tariffs on China](https://www.theblock.co/post/374266/crypto-liquidations-near-10-billion-in-historic-drawdown-following-trumps-100-tariffs-on-china) | 2025-10-10 |
| CNBC | [The biggest crypto wipeout was led not by bitcoin, but much smaller tokens. Here's what happened](https://www.cnbc.com/2025/10/22/the-biggest-crypto-wipeout-was-led-not-by-bitcoin-but-much-smaller-tokens-heres-what-happened.html) | 2025-10-22 |
| Decrypt (on Yahoo Finance) | [Bitcoin, Ethereum, Dogecoin Down Bad Amid Record $19 Billion in Crypto Liquidations](https://finance.yahoo.com/news/bitcoin-ethereum-dogecoin-down-bad-150401003.html) | October 2025 |

## Data

SOL and BTC one-minute candles for 10 Oct 2025: Coinbase Exchange public candles, cut from ab-bots' fixture
(`web/src/content/oct10-2025.json`). Every figure on screen: Abhaya's margin engine on those prices
(`web/src/lib/evidence/oct10.ts`), as on the docs page "10 October 2025, priced". The keeper's renewals: `bots/README.md`.

## Music and sound

An original score and sound effects made for this film, synthesized from scratch with no samples (`film/audio/score.py`:
the synthesis made for the Canary Court film, re-cut to this one; the effects made here). The news clips' own sound
is mixed in where they play, with the music ducked under them.

## Product captures

Abhaya on production devnet (https://abhayafi.vercel.app), recorded headless and muted by `film/capture/capture.py` in
a throwaway browser profile with a devnet test wallet made for the film; the positions it opened were closed again.

## Type

Erode (Indian Type Foundry, ITF Free Font License, served by Fontshare); Apfel Grotezk (SIL Open Font License,
`film/player/assets/fonts/OFL.txt`).
