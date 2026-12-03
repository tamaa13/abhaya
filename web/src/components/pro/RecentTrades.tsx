"use client";
// The perp's recent trades, read from the program's Fill events in the market's own transactions (devnet). The side is
// the taker's: Buy or Sell in words, and the price in the up or down colour (never colour alone). Each row links to its transaction.
// The list always has `rows` rows, from the first paint (a message lies over the empty ones), so fills arriving never move
// what is below it.

import { Label } from "@/components/ui";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { clock, price as fmtPrice, size as fmtSize } from "@/lib/format";
import type { Trade } from "./lib/math";

export function RecentTrades({ asset, trades, available, scanned = 0, rows = 6 }: { asset: Asset; trades: Trade[]; available: boolean; /** transactions read so far */ scanned?: number; rows?: number }) {
  const shown = available ? trades.slice(0, rows) : [];
  const message = !available
    ? "Trades are read from the program's fill events on devnet."
    : trades.length === 0
      ? scanned
        ? `No trades among the market's last ${scanned} transactions read.`
        : "Loading the latest fills…"
      : null;
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2 pb-2 text-right">
        <Label className="text-left">Price</Label>
        <Label>Size {asset}</Label>
        <Label className="w-[52px]">Time</Label>
      </div>
      <div className="relative">
        {shown.map((t) => (
          <a
            key={`${t.sig}${t.price}${t.size}`}
            href={`https://explorer.solana.com/tx/${t.sig}?cluster=devnet`}
            target="_blank"
            rel="noreferrer"
            title={`${t.side === "long" ? "Buyer" : "Seller"} took the book · open the transaction`}
            className="rowtint grid grid-cols-[1fr_1fr_auto] items-center gap-2 py-[3px] text-right text-[13px] tabular [--tint-bleed:0px]"
          >
            <span className="flex items-center gap-1.5 text-left">
              <span className={cx("label w-8 shrink-0", t.side === "long" ? "text-up" : "text-down")}>{t.side === "long" ? "Buy" : "Sell"}</span>
              <span className={t.side === "long" ? "text-up" : "text-down"}>{fmtPrice(asset, t.price)}</span>
            </span>
            <span className="text-fg-2">{fmtSize(asset, t.size)}</span>
            <span className="w-[52px] text-fg-3">{clock(t.at * 1000)}</span>
          </a>
        ))}
        {Array.from({ length: Math.max(0, rows - shown.length) }, (_, i) => (
          // (keyed by its slot, so a blank row stays where it is when fills arrive above it)
          <div key={`slot-${shown.length + i}`} aria-hidden className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 py-[3px] text-right text-[13px] tabular">
            <span className="flex items-center gap-1.5 text-left">
              <span className="label w-8 shrink-0">{"\u00a0"}</span>
              <span>{"\u00a0"}</span>
            </span>
            <span />
            <span className="w-[52px]" />
          </div>
        ))}
        {message && <p className="absolute inset-x-0 top-0 py-[3px] text-[13px] leading-snug text-fg-3">{message}</p>}
      </div>
    </div>
  );
}
