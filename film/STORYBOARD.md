# Abhaya pitch film: storyboard

One film, about 2:40 (at most 3:00), 16:9. No narrator: short lines on screen, two news clips with their own sound and
exact captions, a muted wall of clips and headlines, real product captures with a caption under each, a row of three
numbers, an end card. Modelled on the Canary Court film. The site's own type (Erode for the lines, Apfel Grotezk for
the Wordmark and labels, the system monospace for small labels) on paper and ink; red and green only for direction; no
glow, no gradients, no "demo".

Built as a self-playing HTML film (one requestAnimationFrame timeline; play/pause, scrubber, scene markers), reviewed
by playback on a phone (letterboxed 16:9 in portrait, a fullscreen button, one tap "Play with sound", iOS Safari and
Android Chrome, under 40 MB, H.264 proxies, AAC audio). One pre-rendered audio track on the same clock, so the review
and the final render use the same sound. No video render until Tama says final.

Every number comes from the engine and the evidence module (`web/src/lib/evidence/oct10.ts`, the 10 October page);
`film/CLAIMS.md` gives each on-screen claim its source. `film/CREDITS.md` lists every clip and sound.

| Time | Scene | On screen | Picture | Sound |
|---|---|---|---|---|
| 0:00 | Hook | "Right trade." | One SOL candle on paper. Its wick slices down through a dashed liquidation line. | Sparse, tense pulse. One hard hit as the wick crosses the line. |
| 0:03 | | "Wrong wick." | The candle holds; the line stays cut. | Pulse continues, quieter. |
| 0:06 | News | Caption: "19 billion is what's reported that was liquidated" | CoinDesk, Markets Outlook, 17 Oct 2025, Satraj Bambra (Round13 Capital). Black and white, 2.5 s. | The clip's own sound; music ducked under it. |
| 0:09 | | Caption: "the largest liquidation cascade ever in crypto's history" | Same segment, 3.9 s. | The clip's own sound; music ducked. |
| 0:14 | Wall | (none) | A muted wall: Bloomberg Television (10 Oct 2025) and CNBC Television (13 Oct 2025) footage in black and white, with headline cards typeset in the film's face: Forbes, CNBC, Decrypt, The Block. | Music returns; a short whoosh out. |
| 0:16 | 10 Oct | "A 10x SOL long." then "Liquidated at $193.54, 20:59 UTC." | SOL's minutes on 10 Oct 2025 from 20:00 UTC, the long's liquidation price as a dashed line; the 20:59 minute goes through it. | A hit at the liquidation. |
| 0:21 | | "By 21:30, SOL was back above it." | The line runs on; the 21:30 minute closes back above the dashed line. | Ticks as the clock runs. |
| 0:24 | | "The price came back. The position didn't." | The chart dims. | Breath. |
| 0:26 | Tagline | "Abhaya." then "Perps that don't get liquidated by a sudden wick." | The candle mark, then the Wordmark; the line under it. | A small riser into the tagline; the music lifts. |
| 0:34 | SP1 | "One margin account: the perp and its protection." then "Liquidation price: $193.54 → $162.39, for $1.60." then "A hedge on another venue can't move your liquidation price." | A diagram: one account holding the 10x SOL long and 80 contracts "SOL below $195.00"; the liquidation price counts down from 193.54 to 162.39. | Steady pulse; soft ticks on the numbers. |
| 0:58 | SP2 | "Pick the dip you want covered." then "Perp and protection: one Solana transaction." | Capture of the Simple ticket on production devnet (test account): the Protect switch and its strike; Open; then the transaction on Solana Explorer showing deposit, place_protected and set_auto_roll in one signature. Caption under each capture. | Soft clicks on each action. |
| 1:15 | SP3 | "Protection counts at its model value from the Pyth price, not at a bid someone can pull." | Animation: the contract's book; its bids vanish; the liquidation line does not move. | A muted thud as the bids vanish; the line holds in silence. |
| 1:28 | SP4 | "Same night, same long:" "A stop at $195.00: −$25.65, locked in." "More margin instead: $121.99." "Protection: $1.60." | Three figures in a row, from the 10 October page. | A tick on each number. |
| 1:45 | SP5 | "Sign in with Google or an email." "No wallet to install. Fees paid for you." "Simple, or Pro with the book." "Auto-renew, with a cap on what it costs." | Captures on production devnet: the sign-in panel; the header after sign-in (test account); the Simple / Pro switch; the auto-renew line and its cap. Caption under each. | Clicks on UI actions; a short whoosh between captures. |
| 2:05 | Proof | "Same night, with protection: still open, $10.95 up at 23:40." | A hidden replay route in the app (not linked, not indexed) plays 10 Oct 2025 minute by minute on the Trade screen's own chart and position card: the long with protection stays open through the $176.85 low. Captured headless. | Steady pulse, a tick at 23:40. |
| 2:20 | Stats | Three numbers: "$1.60" (the protection that night), "193.54 → 162.39" (its liquidation price), "16 of 17" (protection legs the keeper renewed by itself in 24 h on devnet). | A stat row, small mono labels under each. | Ticks. |
| 2:30 | End | "Built on Solana." then the end card: the candle mark, Abhaya, the tagline, abhayafi.vercel.app. | Paper, ink. | The music resolves. |

## Hook rules (Tama, 4 Dec)

The hook leads straight into the selling point and opens with the moment itself. "Many of them were right." and "A
wick did that." are dropped. After "Right trade. Wrong wick." the lines carry the data (PM, 4 Dec): the liquidation, the
minute the price was back above it, "The price came back. The position didn't." The 23:40 price is in the proof scene.

## Build notes

- `film/` at the repository root; `film/clips/` is not committed (the clips belong to their owners; `CREDITS.md`
  says where each comes from and the exact seconds used).
- Clips are cut on word boundaries from whisper.cpp word timings (`ggml-base.en`), then checked against the
  waveform; captions match the spoken words exactly.
- Product captures: production devnet, headless Playwright with the team's test accounts, muted; never Tama's
  browser or wallet.
- Audio: an original score and sound effects made for this film, one pre-rendered track on the timeline (music ducked
  under the clips' own sound; nothing clips), checked by analysis only (loudness, peaks, waveform), never by playing
  it on this machine.
