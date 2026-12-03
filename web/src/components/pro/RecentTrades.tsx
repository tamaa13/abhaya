"use client";
// The perp's recent trades, read from the program's Fill events in the market's own transactions (devnet). The side is
// the taker's, shown as a word and an arrow's direction, never as a colour. Each row links to its transaction.

import { Label } from "@/components/ui";
import type { Asset } from "@/lib/engine/params";
import { clock, price as fmtPrice, size as fmtSize } from "@/lib/format";
import type { Trade } from "./lib/math";

export function RecentTrades({ asset, trades, available, scanned = 0, rows = 14 }: { asset: Asset; trades: Trade[]; available: boolean; /** transactions read so far */ scanned?: number; rows?: number }) {
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2 pb-2 text-right">
        <Label className="text-left">Price</Label>
        <Label>Size {asset}</Label>
        <Label className="w-[52px]">Time</Label>
      </div>
      {!available ? (
        <p className="py-2 text-[13px] text-fg-3">Trades are read from the program's fill events on devnet.</p>
      ) : trades.length === 0 ? (
        <p className="py-2 text-[13px] text-fg-3">{scanned ? `No trades among the market's last ${scanned} transactions.` : "Loading the latest fills…"}</p>
      ) : (
        trades.slice(0, rows).map((t) => (
          <a
            key={`${t.sig}${t.price}${t.size}`}
            href={`https://explorer.solana.com/tx/${t.sig}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
            title={`${t.side === "long" ? "Buyer" : "Seller"} took the book · open the transaction`}
            className="rowtint grid grid-cols-[1fr_1fr_auto] items-center gap-2 py-[3px] text-right text-[13px] tabular [--tint-bleed:0px]"
          >
            <span className="flex items-center gap-1.5 text-left">
              <span aria-hidden className="inline-block w-2 text-fg-3">{t.side === "long" ? "↑" : "↓"}</span>
              <span className={t.side === "long" ? "font-medium text-fg" : "text-fg-2"}>{fmtPrice(asset, t.price)}</span>
              <span className="sr-only">{t.side === "long" ? "buy" : "sell"}</span>
            </span>
            <span className="text-fg-2">{fmtSize(asset, t.size)}</span>
            <span className="w-[52px] text-fg-3">{clock(t.at * 1000)}</span>
          </a>
        ))
      )}
    </div>
  );
}
