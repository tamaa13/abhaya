"use client";
// The row of figures over the chart: how the price has moved in 24 hours, the funding rate and when the next funding
// is due, and the open interest. Where each comes from:
//   24h change, high, low   worked out here from five-minute candles of the last 24 hours and the live price. The
//                           chain holds only the price now, so these cannot be read from it; the title on each says so.
//   funding / h             the perp market's own account on devnet: the rate its last hourly funding charged
//                           (last_funding_rate_ppm) and when that ran (last_funding_ts). The next is due an hour
//                           later; anyone may run it from then, and the keeper does. Its rate is not known before it
//                           runs (it is set from the book's mid price at that moment), so none is shown for it.
//   open interest           the same account: open_interest_lots, the longs' total size (the shorts' equals it).
// The mock build simulates neither funding nor other traders: both cells then say so instead of showing a number.
// The mark price is the page's large figure, not repeated here.
// Two figures have a direction and wear its colour with their sign (--up, --down): the 24-hour change and the funding
// rate. The high, the low and the open interest are ink.

import type { ReactNode } from "react";
import { dirTone } from "@/components/ui";
import { useVenue } from "@/lib/client";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { clock, left, pct, pctSigned, price as fmtPrice, size as fmtSize, usd } from "@/lib/format";
import { useNow } from "@/lib/now";
import { dayNote } from "@/lib/prices/legend";
import { usePrices } from "@/lib/prices/store";

export function MarketStats({ asset }: { asset: Asset }) {
  const prices = usePrices();
  const venue = useVenue();
  const now = useNow();
  const px = venue.price[asset] ?? 0;
  const day = prices.day[asset];
  const change = day && px ? (px - day.open) / day.open : null;
  const note = dayNote(prices.daySource[asset], prices.live ?? (venue.source === "devnet" ? "chain" : null));
  const st = venue.perpStats(asset);
  const sec = Math.floor(now / 1000);

  const rate = st ? (st.fundingRate === 0 ? "0.0000%" : pctSigned(st.fundingRate, 4)) : "—";
  const who = st ? (st.fundingRate > 0 ? "longs paid shorts" : st.fundingRate < 0 ? "shorts paid longs" : "nobody paid") : "";
  const next = !st || !now ? "" : st.nextFunding > sec ? `next in ${left((st.nextFunding - sec) * 1000)}` : "next is due now";
  // (no figures: the mock simulates neither, and on devnet the market's account has not been read yet)
  const mock = venue.source === "mock";
  const none = mock ? "not simulated" : "";
  const fundingTitle = st
    ? `The rate charged at the last hourly funding, at ${clock(st.lastFunding * 1000)}: ${who}. The next is due at ${clock(st.nextFunding * 1000)}; its rate is set then, from the book's mid price against the oracle${st.fundingCap ? `, and is never more than ${pct(st.fundingCap, 2)} an hour either way` : ""}. Read from the market's account on devnet.`
    : mock
      ? "This build charges no funding, so there is no rate to show."
      : "Read from the market's account on devnet. It has not been read yet.";
  const oiTitle = st ? "The longs' total size, which the shorts' equals. Read from the market's account on devnet." : mock ? "This build has one trader, so there is no open interest to show." : "Read from the market's account on devnet. It has not been read yet.";

  return (
    <dl className="grid grid-cols-3 gap-x-6 gap-y-4 sm:flex sm:gap-x-0">
      <Stat k="24h change" title={note} dir={change === null ? 0 : change}>
        {change !== null ? pctSigned(change) : "—"}
      </Stat>
      <Stat k="24h high" title={note}>
        {day ? fmtPrice(asset, day.high) : "—"}
      </Stat>
      <Stat k="24h low" title={note}>
        {day ? fmtPrice(asset, day.low) : "—"}
      </Stat>
      <Stat k="Funding / h" title={fundingTitle} sub={st ? next : none} dir={st ? st.fundingRate : 0}>
        {rate}
      </Stat>
      <Stat k="Open interest" title={oiTitle} sub={st ? (px ? usd(st.openInterest * px, false) : "") : none}>
        {st ? `${fmtSize(asset, st.openInterest)} ${asset}` : "—"}
      </Stat>
    </dl>
  );
}

/** one figure: its name, the figure (in its direction's colour when it has one: `dir` above or below zero), and a line under it where there is something to add */
function Stat({ k, title, sub, dir = 0, children }: { k: string; title: string; sub?: string; dir?: number; children: ReactNode }) {
  return (
    <div title={title} className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:border-l sm:border-rule sm:pl-5 sm:first:border-l-0 sm:first:pl-0">
      <dt className="label whitespace-nowrap text-fg-2">{k}</dt>
      <dd className={cx("tabular whitespace-nowrap text-[15px] leading-tight", dirTone(dir))}>{children}</dd>
      {/* (the line is there whether or not there is something on it yet: the row is as tall before the chain is read as after) */}
      {sub !== undefined && <dd className="tabular h-[14px] whitespace-nowrap font-mono text-[11px] leading-[14px] text-fg-2">{sub}</dd>}
    </div>
  );
}
