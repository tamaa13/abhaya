# Claims: every line the film shows, and where it comes from

Numbers are the engine's own (the 10 October page is generated from `web/src/lib/evidence/oct10.ts`, and
`web/src/lib/evidence/oct10Page.test.ts` fails if the page and the engine disagree). Page lines refer to
`web/content/docs/10-october-2025.md` at the commit this table was written with. Transactions are on Solana devnet.

| Time | On screen | Source | Status |
|---|---|---|---|
| 0:00 | "Right trade." | Rhetorical. What the data supports: SOL closed back above the long's liquidation price at 21:30 UTC, 31 minutes after it was liquidated (page line 44), and was $194.13 at 23:40 (page line 54), still under the $205.543 the long was bought at (page line 134: $27.77 down). | For review: "right" is a reading, not a figure. |
| 0:03 | "Wrong wick." | The 20:59 UTC minute opened at $199.34 and fell to $193.06, under the $193.54 liquidation price (page line 134; minute table line 54). | Supported. |
| 0:06 | "19 billion is what's reported that was liquidated" | CoinDesk, 17 Oct 2025, C19tevnK1Rk, 02:24.60–02:27.09 (whisper.cpp word timings), Satraj Bambra. | Exact words. |
| 0:09 | "the largest liquidation cascade ever in crypto's history" | Same, 01:50.44–01:54.35. | Exact words. |
| 0:16 | "A 10x SOL long." | Page lines 33–37: $500 at 10x, 2.433 SOL bought at an average of $205.543 at 20:00 UTC. | Supported. |
| 0:16 | "Liquidated at $193.54, 20:59 UTC." | Page lines 39, 42, 44. | Supported. |
| 0:21 | "At 23:40, SOL was $194.13." | Page lines 27 and 54 (the record's last minute). | Supported. |
| 0:24 | "The trade was fine. The margin wasn't." | Interpretive. The data: the price came back above the liquidation price 31 minutes later (page line 44), but at 23:40 the long was still $27.77 down from its $205.543 (page line 134). | For review. Proposed instead: "The price came back. The position didn't." (page line 44, word for word in substance). |
| 0:26 | "Perps that don't get liquidated by a sudden wick." | The tagline (site title, `web/src/lib/siteMeta.ts`). On the evidence: the protected long was never liquidated that night (page line 42). | Tagline. |
| 0:34 | "One margin account: the perp and its protection." | `program/docs/site/protection-and-liquidation.md` (the engine prices both in the same scenarios); `web/src/lib/engine/margin.ts` (the shared engine, one account's portfolio). | Supported. |
| 0:34 | "Liquidation price: $193.54 → $162.39, for $1.60." | Page lines 39 and 41 (80 contracts "SOL below $195.00" for $1.60). | Supported. |
| 0:34 | "A hedge on another venue can't move your liquidation price." | The margin check reads one account's positions only (`web/src/lib/engine/margin.ts`, `program/programs/abhaya/src/math/margin.rs`): a contract held elsewhere is not in it. | Supported (by construction). |
| 0:58 | "Perp and protection: one Solana transaction." | Devnet tx 46jSgtCB7iT74q6HB4V93utA6vCBKmhetmAW2a1fku2gNaMcvuHrA3SMTw3JY13yZvecycDQBkH4BnszSudjUEQn (Simple: deposit, place_protected, set_auto_roll in one signature); Pro: 55dNTwvRizJcqDy2kaLbtgnP1hfYmDweCf4nCqBMt35pnLN95uh2V7XiZnaSvyewHhQXCuEbQHY7WPhwetcX5WUt. | Supported; the capture shows a fresh one. |
| 1:15 | "Protection counts at its model value on the Pyth price, not at a bid someone can pull." | `web/src/lib/client/view.ts` line 33 (the liquidation check counts legs at model value, so a market maker pulling its bids cannot make a protected account liquidatable); `program/docs/site/proofs.md` line 20 (test `protection_opens_and_saves_the_position`, with every bid pulled). | Supported. The storyboard's first wording, "Pyth's model price", is not accurate: Pyth gives the price, the model gives the value. |
| 1:28 | "A stop at $195.00: −$25.65, locked in." | Page line 134: fills at $195.00 in the 20:59 minute; 2.433 × (195.00 − 205.543) = −25.65, before slippage and fees. | Supported (the film must say "before slippage and fees" in its small print). |
| 1:28 | "More margin instead: $121.99." | Page line 136. | Supported. |
| 1:28 | "Protection: $1.60." | Page line 41. | Supported. |
| 1:45 | "Sign in with Google or an email." | `web/src/components/shell/SignInModal.tsx` line 5. | Supported. |
| 1:45 | "No wallet to install. Fees paid for you." | Privy's embedded wallet; the relay pays every fee (`web/src/lib/server/relay.ts` line 4). | Supported. |
| 1:45 | "Simple, or Pro with the book." | `web/src/components/trade/TradeShell.tsx` (the Simple / Pro switch). | Supported. |
| 1:45 | "Auto-renew, with a cap on what it costs." | set_auto_roll's max_premium_e6 (`program/client/src/idl/abhaya.json`); the keeper skips a renewal over the cap (`RollSkipped`). | Supported. |
| 2:05 | "Same night, with protection: still open, $10.95 up at 23:40." | Page line 134 (perp $27.77 down, contracts $40.32, less $1.60). | Supported. |
| 2:20 | "$1.60" / "193.54 → 162.39" | Page lines 39 and 41. | Supported. |
| 2:20 | "16 of 17 renewals in 24 h" | Pending: the keeper's own 24-hour roll record from ab-bots (RollSkipped / ProtectionRolled counts with their window). | Not yet sourced: not shown until it is. |
| 2:30 | "Built on Solana." | The program on devnet (`program/docs/site/program-and-addresses.md`). | Supported. |
