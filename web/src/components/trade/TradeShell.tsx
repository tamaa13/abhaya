"use client";
// The Trade page: its market row (SOL-PERP, BTC-PERP, and the Simple|Pro switch at the row's right end), and under it
// whichever of its two screens was chosen (lib/mode.ts).
//   simple   ./SimpleTradeView.tsx, what a first visit sees
//   pro      components/pro/ProTradeView (ab-program's): the order book, recent trades, resting orders, the full
//            ticket and the account's tables. It brings its own header.
// The row is the same in both, so the switch does not move when it is used.
// The server builds the page for Simple. A browser that chose Pro says so on <html> before the first paint
// (data-mode), and the rule on [data-trade] in globals.css keeps the Simple screen from showing for the moment it
// takes this component to swap it. The Pro screen's code is fetched only when Pro is shown.
import dynamic from "next/dynamic";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { ASSETS, type Asset } from "@/lib/engine/params";
import { ModeSwitch } from "@/components/shell/ModeSwitch";
import { useMode } from "@/lib/useMode";
import { SimpleTradeView } from "./SimpleTradeView";

const ProTradeView = dynamic(() => import("@/components/pro/ProTradeView").then((m) => m.ProTradeView), {
  ssr: false,
  // (its room is held while it arrives, so the page under it does not jump, and it says what it is doing. No spinner.)
  loading: () => (
    <div className="wrap min-h-[80svh] pt-6">
      <p className="label text-fg-2">Loading the Pro screen</p>
    </div>
  ),
});

/** the markets, as a row of text tabs */
export function AssetTabs({ asset }: { asset: Asset }) {
  return (
    <div className="flex items-baseline gap-6">
      {ASSETS.map((a) => (
        <Link key={a} href={`/trade/${a.toLowerCase()}`} aria-current={a === asset ? "page" : undefined} className={cx("nlink label", a === asset ? "text-fg" : "text-fg-2 hover:text-fg")}>
          {a}-PERP
        </Link>
      ))}
    </div>
  );
}

export function TradeShell({ asset }: { asset: Asset }) {
  const mode = useMode();
  return (
    <>
      <div className="wrap flex items-center justify-between gap-4 pt-6">
        <AssetTabs asset={asset} />
        <ModeSwitch />
      </div>
      <div data-trade={mode}>{mode === "pro" ? <ProTradeView asset={asset} /> : <SimpleTradeView asset={asset} />}</div>
    </>
  );
}
