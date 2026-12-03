"use client";
// The chart in Pro: web's own chart component, mounted exactly as the Simple Trade view mounts it (one file to swap when
// web's rebuilt chart lands). Its lines are the open position's liquidation prices, with and without its protection.

import { CandleChart, type Level } from "@/components/trade/CandleChart";
import { summarize, useAccount, useVenue } from "@/lib/client";
import type { Asset } from "@/lib/engine/params";
import { CANDLE_MINUTES, usePrices } from "@/lib/prices/store";

export function ProChart({ asset, bare }: { asset: Asset; /** the position's liquidation price without its protection (null: none, or no protection) */ bare: number | null }) {
  const prices = usePrices();
  const account = useAccount();
  const venue = useVenue();
  const liq = account.perps[asset] ? summarize(account, venue).liquidation[asset] : null;
  const levels: Level[] = [];
  if (bare != null) levels.push({ price: bare, label: "Liq. without", strong: false });
  if (liq != null) levels.push({ price: liq, label: bare != null ? "Liq. with protection" : "Liquidation", strong: true });
  const band: [number, number] | null = bare != null && liq != null ? [bare, liq] : null;
  return (
    <CandleChart
      asset={asset}
      candles={prices.candles[asset]}
      minutes={CANDLE_MINUTES}
      levels={levels}
      band={band}
      note={prices.history[asset] === "none" ? "Price history is unavailable right now. The chart starts from when you opened this page; the price is live." : undefined}
    />
  );
}
