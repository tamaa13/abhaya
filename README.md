# Abhaya

Perps on Solana where an outcome-contract protection lives in the same margin account, so it lowers margin and moves the liquidation price away.

Built for the Solana Foundation "Perps and Prediction Markets" hackathon (Dec 2026). Work in progress.

| Folder | What |
|---|---|
| `program/` | Solana program (Anchor): accounts, order books, margin engine, settlement |
| `bots/` | Keeper, market-maker bot, volatility updater, replay feeder (TypeScript) |
| `web/` | App and landing (Next.js) |
| `docs/` | Architecture and proofs |
