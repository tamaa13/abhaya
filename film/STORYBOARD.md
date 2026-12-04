# Abhaya pitch film: storyboard

One film, 1:50 since v3 (v2: 2:45), 16:9. No narrator: short lines on screen, two news clips with their own sound and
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

## Final (Tama, 4 Dec, 22:15 WIB: "finalin videonya"): v4.3, exported 5 Dec

Rendered from the player as it plays (film/tools/render.py: a copy of film/player stepped frame by frame, each frame
Chrome's own, at 3840 x 2160 and 30 a second, the player's rate), with the film's one sound track; checked as files
(film/tools/filecheck.py): 1:56.07, H.264 High, AAC 320 kbps 48 kHz, both streams from 0; -16.1 LUFS integrated, true
peak -1.4 dBTP; the only black the 1.2 s after the wall; every still stretch one of the film's holds. Files (not in
git): film/out/abhaya-pitch-4k.mp4 and film/out/abhaya-pitch-1080p.mp4 (12 Mbps). The take's test account had its
position closed.

## v4.3 (Tama, 4 Dec, on v4.2 at 0:17: "di bagian text yg lu buat kyk nya kurang smooth, salah satu contoh ada yg ketumpang tindih dan nyaru juga") · 1:56

The voices' captions, readable on any footage (film/tools/captionfix.py, measured by film/tools/captions.py):
- each clip's captions sit at the height nearest the centre where no footage text (a headline, a tweet, a logo, a
  ticker) is under or around any of its phrases on any frame: Haseeb Qureshi and Satraj Bambra centred; Unchained's
  tweet card and Bloomberg's studio near the top; Coin Bureau near the top too, its pan over the still Decrypt article
  held from 2.84 s so the headline stays under the caption, never behind it;
- under each phrase a feathered local scrim: the footage blurred 5 px and darkened, 35% to 64%, just enough for 7:1
  on the phrase's worst frame (about 8:1 aimed, so it holds once encoded); across a phrase change it covers both
  phrases' boxes; the two brightest clips a step darker overall; all baked into the clips with their black and white;
- each phrase fades and rises in (0.18 s) and fades out into the next (0.12 s), white, no glow. At its worst frame
  each phrase reads at 7.7:1 to 16.7:1, with no footage text under it.

Smoothness on a phone:
- opacity and transform only: the lines' words go from grey to ink by opacity, no colour animated; no blurred text
  shadow; no video filtered live;
- the clock runs on the display's own time between the sound track's reports (a phone can report them in steps);
- each video is cued to its first frame once before its cut, and started hidden 0.8 s before it so its decoder is
  warm. Before, a hidden clip whose first frame is not at 0 s was re-seeked on every frame: 8,896 frames decoded for
  a 40-frame clip;
- phones get the product at 1080p (the final render stays 3840).

## v4.2 (Tama, 4 Dec, on v4.1: "yg kurang animasi kursor nya aja sih sama klik action nya") · 1:56

v4.1's frames and figures, unchanged (no new take), with a cursor drawn over the product: a vector arrow, a pointing
hand over what can be clicked, in ink with a paper edge. It is placed in the page's own coordinates and taken through
each video frame's own camera, so it stays on what it points at through every zoom and pan. It travels on eased,
slightly bowed curves, arrives a third of a second before each action and rests, and clicks on the frame where the
recorded page reacts (found in the frames themselves: the element's own pixels change): "Sign in" as the dialog comes
in, the AMOUNT field as it takes focus (then the typing), 10x, Protect's switch, "Open long with protection" as it
turns to "Opening". A click is a dip (90% for 0.14 s) and a ring that grows and fades, ink at 35% and less, with the
click sound on the same frame and a tick for each key. After each click it drifts off what changes, into the margin:
it never covers 63.88, 53.56, $1.24 a day, DONE or the typed amount (checked on every sample of its track). It goes
with the crossfade into DONE; none on the cost a day or on Portfolio (no click there), none in the lines on paper.

## v4.1 (Tama, 4 Dec, on v4: "bagian yg di zoom itu yg salah"; "waktu di zoom in juga reso nya burem dan pecah") · 1:56

Everything before the product and after it is v4's. The product (PM's plan, 4 Dec: one landing, one story point):
- the sign-in dialog, as v4;
- the ticket column alone, no header bar: 50 typed, 10x;
- one frame holding Protect and the liquidation price: Protect off for 1.7 s with a marker under the liquidation price,
  the switch flips in frame, the new price with a marker under it, held 2.4 s; then "Your liquidation price moves
  away.";
- the cost a day at 2.5x with a marker under it; then "For $X a day.";
- the button and its press ("Opening"), then DONE; then "One signature." and "Perp and protection, one margin
  account.";
- on Portfolio: the position's liquidation price (with protection, and without it under), the protection block
  ("ACTIVE · 7d 1h left · Renews by itself, up to $X a renewal"), then the whole page;
- not zoomed: the History entry. Its text is 588 px wide, so 2x with 5% padding cannot hold it (1.96x at most). It is
  on the whole page at the end.

Sharp at source. Every frame of the product, the camera's moves included, is Chrome's own render at 3840 x 2160: a
clip of the page at the frame's scale (`film/capture/product5.py`), never an enlargement. v4's recording turned out to
be 1280 x 720: Chrome's headless screencast sends that whatever the device scale, and the encode had enlarged it, so
v4's zooms were enlargements of up to 3.9x at 1080p. Phones and tablets get the same frames shrunk once to 2560 x 1440.

One quote. The order panel is read every 100 ms from 10x to the press. Any change other than Protect's own and the
order is not placed: the ticket is reset off camera and the stretch done again. Frames: solved from the page's boxes at
each landing (`film/tools/framesolve.py`): the target centred with 9% padding where the neighbours allow (never under
5%), nothing cut by the edge or against it, no header bar, both states of a switch held. Checked by rendering
(`film/tools/check5.py`), figures by `film/tools/verify5.ts`.

## v4 (Tama, 4 Dec, on v3: "zoom in zoom out nya gk presisi, pastiin datanya bener"; then "pastiin di demo apa yg kita jual di produk itu jelas penyampaian nya") · 1:59.0

Everything before the product and after it is v3's (a few tenths shorter). The product:
- one session on one new account: sign-in, ticket, order, DONE, Portfolio describe one position at one price and time;
- every camera target is a whole component, its DOM box logged during the recording; each frame is solved so the
  target is centred with even padding (9% where the neighbours allow), no word, number or control crosses the frame's
  edge, no ticket figure that differs from what the order did is in frame (the second-order quote after DONE), and the
  page's sticky header never shows half a line; the camera lands, holds unchanged (2 s or more for a number), moves
  1.1 s eased, and ends on the full frame. Checked by rendering: 11 of 11 pass (`film/tools/check4.py`);
- what we sell, said in one watch: a thin marker drawn under the liquidation price before and after, then "Your
  liquidation price moves away." (underlined "moves away."); a marker under the cost a day, then "For $X a day." with
  the figure on screen; after DONE "One signature." and "Perp and protection, one margin account."; before the proof
  "Same night. Same long. With protection.";
- the Pro book shot is gone (PM, 4 Dec: the subtitle "Order books on-chain" covers it).
The sound is in two parts: the problem on our own tense bed; at the candle mark a product-launch track (CREDITS.md).

## v3 (Tama, 4 Dec: "make it EXACTLY like" Agate's pitch film; only the sound differs) · 1:50

The form follows Agate's pitch film (elpabl0, Monad Metropolis, https://youtu.be/-0ni1R6orHI, 1:22; studied frame by frame,
never played on this machine); none of its material is used. Its order and devices, in the app's own palette and type
(paper and ink, Apfel Grotezk; red and green only for direction):

- one line at a time, centred on plain paper, about 88 px on the 1080 stage; its words rise into place from behind a mask,
  grey to ink, the last word a beat later; one word underlined ("same");
- the voices full-bleed in black and white, short phrases centred on the frame on the speech (no names on screen; all
  in CREDITS.md);
- the wall on black: cards with thin light borders, slightly turned, dropping in faster and faster into a dense collage,
  then a beat of black (the music all but stops; one hit rings in it);
- the mark alone, which shrinks away as the app appears as a small card with a soft shadow and grows to fill the frame;
  then a camera (eased zooms and pans, up to 2.5x, 3.5x on the confirmation) into the live app with real interactions and
  no captions, and back out;
- "Built on Solana." with a grey line under it; the end card: mark, spaced wordmark, tagline, URL in grey.

Ours inside it: the 10 October night on the app's chart after the wall, and the same night with protection after the
product. Dropped from v2: the caption cards under the captures, the mechanism diagram, "three ways", the stats row.

| At | Length | Kind | What |
|---|---|---|---|
| 0:00.0 | 02.5 s | beat | Right trade. |
| 0:02.5 | 02.8 s | beat | Wrong wick. |
| 0:05.5 | 17.5 s | voices | voices |
| 0:23.2 | 02.6 s | beat | And $19 billion was liquidated. |
| 0:26.1 | 07.6 s | wall | wall |
| 0:33.6 | 01.2 s | black | black |
| 0:34.9 | 08.2 s | night | night |
| 0:43.0 | 02.9 s | beat | The price came back. |
| 0:46.0 | 03.1 s | beat | The position didn’t. |
| 0:49.5 | 02.5 s | beat | So we put protection |
| 0:52.0 | 03.4 s | beat | in the same margin account. |
| 0:55.6 | 03.3 s | mark | mark |
| 0:59.0 | 33.2 s | product | product |
| 1:32.2 | 08.0 s | proof | proof |
| 1:40.2 | 03.8 s | built | built |
| 1:44.0 | 05.8 s | end | end |

The product move is 7 pieces of two recordings (0:59.0–1:32.2): signed out (the
dialog "Nothing to install…"); signed in with a new test wallet: "50" typed, 10x, Protect switched on (the liquidation
price drops), the figures, the press, "DONE · Position and protection opened.", Pro's order book, Portfolio's
protection row ("Renews by itself, up to $25.92 a renewal"), the History line. The waits (the order confirming, page
loads) are cut where the camera holds the same framing; crossfades 0.3 s. Recorded at twice the pixels through Chrome's
screencast (`film/capture/product.py`); the camera's framings come from boxes logged during the recording
(`film/tools/timeline3.py`), so a re-take re-frames itself.

## v2 (Tama's review of v1, 4 Dec)

"candle di awal jelek jomplang dengan web app kita, video berita nya harusnya banyak kyk canary, konsep nya bikin kyk
canary dan agate aja udah samain." So: the look is the app's own (abhayafi.vercel.app, which follows the Agate system:
paper, ink, thin candles with up hollow and down filled, the dashed liquidation line, mono labels, hairline cards,
red and green only for direction; no block candle), and the order is Canary Court's, beat for beat.

| Time | Beat | On screen | Picture |
|---|---|---|---|
| 0:00 | The line | "Right trade." then "Wrong wick." | Centered on paper, over the landing hero's motif: the minutes before 20:59 as the app's thin candles, then the one whose wick cuts the dashed line (one hit). |
| 0:05 | The voices | Five news clips, five outlets and speakers, 2 to 4 s each, the exact words under each | Black and white, a hairline frame, the speaker and outlet in a mono label. |
| 0:19 | The wall | (muted) | Nine cells: news footage and headlines typeset in the film's face. |
| 0:23 | The night | "A 10x SOL long." "Liquidated at $193.54, 20:59 UTC." "By 21:30, SOL was back above it." | The Trade screen's chart: the price large, one-minute candles, the dashed liquidation line. |
| 0:33 | The problem | "The price came back. The position didn't." | Paper. |
| 0:36 | So we... | "So we put protection in the same margin account." | Paper; a small riser. |
| 0:40 | The name | "Abhaya." then the tagline | The candle mark and the Wordmark. |
| 0:46 | The mechanism | "One margin account: the perp and its protection." "Liquidation price: $193.54 → $162.39, for $1.60." "A hedge on another venue can't move your liquidation price." "Protection counts at its model value from the Pyth price, not at a bid someone can pull." | The app's objects: the account card (perp, then protection), the chart whose dashed line moves down, another venue's hedge outside the card, the protection's bids vanishing while the line stays. |
| 1:12 | Here it is | "Here it is, live on Solana devnet." | Paper. |
| 1:15 | Captures | "Pick the dip you want covered." "Perp and protection: one Solana transaction." "Sign in with Google or an email." "No wallet to install. Fees paid for you." "Simple, or Pro with the book." "Auto-renew, with a cap on what it costs." | Production devnet, zoomed onto what matters (the Protect line, the History line, the sign-in panel and its sentence, the Simple / Pro switch, the renewal cap); one caption at a time. |
| 1:51 | The proof | "Same night, with protection: still open, $10.95 up at 23:40." | The chart to 23:40 with both liquidation lines; the account card. |
| 2:04 | Three ways | "Same night, same long:" stop −$25.65 / more margin $121.99 / protection $1.60 | Three cards, the small print. |
| 2:18 | Three numbers | $1.60 · 193.54 → 162.39 · 16 of 17 | Figures. |
| 2:28 | Built on | "Built on Solana." then the end card | The mark, Abhaya, the tagline, abhayafi.vercel.app. |

## v1 (superseded)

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
