# E2E run 4: production regression of the E2E-3 fixes, 3 Dec 2026

> **Status: complete** (06:52–07:33Z). Every result below is a production action checked against
> devnet; nothing is extrapolated. Production: https://abhayafi.vercel.app (main 6b79fd9).

## Setup

| | |
|---|---|
| Wallet | test wallet `9Dwiso8xLV9za2UDV8DVgAWMR1Xj2iGDoy7FcBExWeHx` (`?testwallet=1`, fresh profile A); margin account `FiztKCADf9EBgWWC5dcYyMVLcumoWaBDmirbW9hdn39n` |
| Second browser | profile B, same wallet key copied into a fresh profile, signed in with the test-wallet button |
| Chain checks | `bots/scripts/e2e-state.ts`, `e2e-tx.ts`, `e2e-book.ts` (live book + model value, shared model and the program's sigma) |
| Bots | MM with the F8 buy-back (`6f4f81c`), read fallback (`dc4864b`), watchdog `7b1e9a8` |

Transactions: `https://explorer.solana.com/tx/<sig>?cluster=devnet`.

## Results

| item | result | evidence |
|---|---|---|
| F4 cold first price | PASS | fresh signed-out profile: DOM 1.1 s, first price (67.69) 2.9 s, "You pay now" 2.9 s; signed-in fresh profile: ticket button 1.8 s |
| F9 20x SOL ticket | PASS | "Pays out if SOL is below 63.00 on Fri 15:00. Costs $19.95"; filled 141 × 5¢ + 215 × 6¢ against a model of ~3.5–3.8¢ (asks ≤ 2× model) |
| F9 20x BTC ticket | PASS | "Pays out if BTC is below 54,200 on Fri 15:00. Costs $13.40"; filled 145 × 8¢ + 20 × 9¢, model ~5–6¢ at the time |
| F1 SOL 20x deposit = You pay now | PASS | You pay now $132.11, deposited $132.110000 (`3zigfeUJWKVocdPcKLAvzkqGcZvqy5qiETvzSxLu9vdjaDbhSFSYFjnmcGyHdDF2oKMyzYJEbWakbtkWt6NhEpuv`) |
| F1 BTC 20x deposit = You pay now | PASS | You pay now $12.95 ("− $114.60 already in your account"), deposited $12.950000 (`48HjMuybaGywKB87NV7q2WfESFUcob5Stw1PWWF8agMTtr1snd8e3KYw7zmB1gH68vzha5k5KZuw5jvKdzYsPgdr`) |
| F2/F8 close #1 (SOL 20x, daily/weekly rung) | PASS (1¢ grid) | inline confirmation: "Sells 29.489 SOL … Sells its protection back: 356 contracts … about $10.68 … Its auto-renew stops. Nothing is withdrawn"; one tx `4GSq5MEakZAMewdBJRn99QeJw28UTYPW8K5nxfy8yB3uZXKJcKbPKTGaU2UcNs9mrUNjR1TbV5Y46G1yQK4fcAJy`; all 356 sold to the buy-back order (clientId 302) at 3¢, model 3.6¢: the cent under model, the most the 1¢ grid allows without paying above model (83%); nothing withdrawn, no dust |
| F2/F8 close #2 (BTC 20x) | PASS | one tx `3TDT9jf3QfkTSjjVdYg5YB6W2hAzcLZEkzQRwv2Jsu8uUak184Jh7Rf6KnVkW3LTVzXLVBVm2kiBmtFywhHBhhoV`; all 165 sold to the buy-back order at 10¢, model ~7.8–9.2¢ at the fill (≥ 0.9×); nothing withdrawn |
| F2/F8 close #3 (Pro long with a 10-minute leg) | **FAIL** | one tx `2QCtYdcmmJEJu7366yK7VY9G9QLJ6tgHQSGKB79X73rasHvb9GCqR6AverLp1AQ27mouuRQtf6Mykn4wUDGR9qU`, all 92 sold, but at 58¢ to the ordinary bid (clientId 100) while the model was 65¢ just before and 89¢ just after (SOL falling): no buy-back order on that near-expiry book although the MM was short 92. Same staleness as F10; fix with F10 |
| F7 Pro open in History | PASS | "Opened a long of 7.527 SOL at 66.62 … With protection: 92 contracts … for $22.08 … $10.68 paid in from your wallet" (`5MmsME4soTVHSbMMm63KkGb2r3MzboTrU4FocKkwyp6SzsnykxkCkRpu17i3VQY9kXQLHAzYJMJVkygassneSwon`) |
| Keeper roll in History | PASS (see F11) | "Protection renewed: 92 contracts of SOL below 66.40 at 14:40, for $55.20" (`5eNfyAg7a8GnWnopDu3wtF1JvAJRLXrLrNkAZT1gTdvkztK2N4H7aMbWjL3YsYoj6ThNmj4JyKi3Ht7WkE2eAXSL`) |
| F3 auto-renew toggle in History | PASS | "Auto-renew on/off for SOL below 66.40 at 14:30/14:40" (`p3Fooio3PKM5S1er533KtoHF1zUAeHBZxSJX3n5TVKupWoHPFf2NEcKTyAQD4vXk9DaACr9t1bXW5GuPD7nEmw7`, `42Yrk9oqfDvcDiSoRTeo2iXCU28FGRKtdLkxGpNBypWMV7pojv7Ua628Ay83ZhCQjAF5ZUriNM9XxZunxzhqKTkS`, `HrRhyV5c1Cc1dgB97EfiWyGBDKfSnQgrnnnUS2dxvio48cuaxmFAVAdFy92Gy4tc9SSop9Kr5NwdDaUsATvofxt`) |
| F5/F6 settled 10-minute contract in History | PASS | "Settled: SOL below 66.40 at 14:30. It settled on 66.50, a price published 9 s after its time. You held 92 Yes: nothing paid." (keeper claim `2ydho2dFYFEoUer38H8P1CSag9wGidvP9HzhVCP8Mpsbcs6i12ueh1MZYUcvohXdnvkzuKJRjSTKN6HeXJ6BX5bH`); the Pro ticket shows a 10-minute cost "each", not per day |
| F6 History identical in both browsers | PASS | 26 rows in A and in B, identical, including the Pro open, toggles, roll, settlement, closes and withdraw |
| Withdraw only when asked | PASS | "Withdraw to wallet" → $100.07 (`4Gh3jEHAsGv48JfSrEXktf2KHrm86n6Cm1TyRUcYj9L9Es8yMwz72RXDJfuzBdPLGUuGNtYhcyPeqp76pVWFCxYD`); collateral 0, no dust; closes never withdrew |

## Found in this run

| # | for | finding | status |
|---|---|---|---|
| F10 | ab-bots (MM) | in the 07:00–07:05Z sell-off (SOL −1%, BTC −0.8%) the 10-minute books trailed the price by a tick or more: "SOL below 67.4" model 99¢, ask 65¢; "BTC below 56,600" model 85¢, ask 34¢. Quotes are priced at the start of a 30–50 s tick | PM decision: price re-read at send for near-expiry books, sent first by mispricing, plus a fast-market pull with a watchdog exemption. After this run |
| F11 | ab-bots (keeper) | the 10-minute roll at T−88 s bought 92 new contracts at 60¢ ($55.20) but closed none (`ProtectionRolled` closed_contracts 0): the MM pulls its quotes at T−120 s, rolls were allowed until T−75 s. The user held both legs | PM decision: no roll after the MM stops quoting or without a bid ≥ 0.9× model for the old leg; no auto-roll for the 10-minute series; ticket default to ab-program. After this run |
| — | ab-bots (watchdog) | 14:09 WIB protection-no-ask on BTC "above" rungs (07:04–07:11Z) while the MM's own transactions show quotes on at least one of them: points at the watchdog's book read during the sell-off | to trace with F10 |
| — | ab-web | Portfolio shows the rolled-out leg (14:30) still holding 92 contracts after the roll; on chain it did hold them, because the roll closed none (F11). Not a display bug | — |

My own slip: the first auto-renew click in Portfolio hit the 14:30 card (two switches after the roll) and switched it on (`p3Fooio3PKM5S1er533KtoHF1zUAeHBZxSJX3n5TVKupWoHPFf2NEcKTyAQD4vXk9DaACr9t1bXW5GuPD7nEmw7`); both were switched off within a minute, before any further roll.
