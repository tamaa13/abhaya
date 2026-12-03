"use client";
// Pro mode for Trade (mounted by web's TradeShell when the mode is "pro"; the shell keeps only the SOL-PERP / BTC-PERP
// tabs above it). Wide: chart | book + trades | ticket, the account's tables below. Narrow (390): price, chart, ticket,
// book and trades, tables. The chart and the stats row are web's (slots below, filled when web's new chart lands).

import { useMemo, useState } from "react";
import { Label, Rule } from "@/components/ui";
import { CLIENT_MODE, useVenue } from "@/lib/client";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { left, price as fmtPrice } from "@/lib/format";
import { depthOf, tradesOf } from "./lib/math";
import { usePro } from "./lib/usePro";
import { OrderBook } from "./OrderBook";
import { ProTables } from "./ProTables";
import { ProTicket } from "./ProTicket";
import { RecentTrades } from "./RecentTrades";

export function ProTradeView({ asset }: { asset: Asset }) {
  const venue = useVenue();
  const ps = usePro();
  const [picked, setPicked] = useState<{ price: number; n: number } | null>(null);
  const [pane, setPane] = useState<"book" | "trades">("book");
  const [totalIn, setTotalIn] = useState<"asset" | "usdc">("asset");
  const px = venue.price[asset];
  const book = venue.perpBook(asset);
  const d = depthOf(book, 1);
  const units = ps.units[asset];
  const trades = useMemo(() => (units ? tradesOf(ps.fills[asset], units.tick, units.lotsPerUnit) : []), [ps.fills, asset, units]);
  const mine = ps.orders.filter((o) => o.kind === "perp" && o.asset === asset).map((o) => o.price);
  const lf = ps.lastFunding[asset];
  const next = lf ? lf.at + 3600 - venue.now : null;

  const bookPane = <OrderBook asset={asset} book={book} rows={10} mine={mine} totalIn={totalIn} onTotalIn={setTotalIn} onPick={(price) => setPicked((p) => ({ price, n: (p?.n ?? 0) + 1 }))} />;
  const tradesPane = <RecentTrades asset={asset} trades={trades} available={CLIENT_MODE === "devnet"} scanned={ps.scanned[asset]} />;

  return (
    <div className="wrap pb-20 pt-5">
      {/* compact header: the price the program margins at, the book's spread, funding */}
      <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
        <div>
          <Label>{asset}-PERP · oracle</Label>
          <div className="tabular text-[clamp(1.75rem,1.2rem+1.6vw,2.5rem)] font-bold leading-none tracking-[-0.03em]">{px ? fmtPrice(asset, px) : "—"}</div>
        </div>
        <Stat k="Bid / ask">{d.bids[0] && d.asks[0] ? `${fmtPrice(asset, d.bids[0].price)} / ${fmtPrice(asset, d.asks[0].price)}` : "—"}</Stat>
        <Stat k="Spread">{d.spreadBps != null ? `${d.spreadBps.toFixed(1)} bps` : "—"}</Stat>
        <Stat k="Funding / h">{lf ? `${lf.ratePpm >= 0 ? "+" : "−"}${(Math.abs(lf.ratePpm) / 1e4).toFixed(4)}%` : "—"}</Stat>
        <Stat k="Next funding">{next != null ? (next > 0 ? left(next * 1000) : "due") : "—"}</Stat>
        {/* slot: web's stats row (mark, 24h, funding, open interest) replaces these when it lands */}
      </div>
      <Rule strong className="mt-4" />

      <div className="mt-5 grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1fr)_280px_minmax(320px,360px)]">
        {/* slot: web's chart */}
        <section className="min-w-0 max-lg:order-1" aria-label="Chart">
          <div data-slot="chart" className="flex h-[300px] items-center justify-center border border-rule lg:h-[460px]">
            <Label>Chart</Label>
          </div>
        </section>

        {/* the book and the tape: side by side on a wide screen, a switch on a narrow one */}
        <section className="min-w-0 max-lg:order-3" aria-label="Order book and trades">
          <div className="flex gap-5 border-b border-rule pb-2 lg:hidden">
            {(["book", "trades"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={pane === k} onClick={() => setPane(k)} className={cx("text-[14px]", pane === k ? "font-medium text-fg" : "text-fg-2")}>
                {k === "book" ? "Order book" : "Trades"}
              </button>
            ))}
          </div>
          <div className="max-lg:mt-3 lg:block">
            <div className={cx(pane === "trades" && "max-lg:hidden")}>
              <Label className="mb-2 hidden lg:block">Order book</Label>
              {bookPane}
            </div>
            <div className={cx("lg:mt-6", pane === "book" && "max-lg:hidden")}>
              <Label className="mb-2 hidden lg:block">Trades</Label>
              {tradesPane}
            </div>
          </div>
        </section>

        <section className="min-w-0 max-lg:order-2" aria-label="Order ticket">
          <ProTicket asset={asset} pickedPrice={picked} />
        </section>

        <section className="min-w-0 max-lg:order-4 lg:col-span-3" aria-label="Your account">
          <ProTables asset={asset} />
        </section>
      </div>
    </div>
  );
}

function Stat({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <Label>{k}</Label>
      <span className="tabular text-[15px]">{children}</span>
    </div>
  );
}
