import { Go, GoLine } from "@/components/site/Frame";
import { SiteNav } from "@/components/site/SiteNav";
import { TapeChart } from "./TapeChart";
import type { LandingTape } from "./tape";

/**
 * Decides, before anything is painted, whether this page load plays the loader: only the first visit in this tab,
 * and never under reduced motion (`?loader` forces it, for looking at it). The answer goes on <html> as data-loader:
 *   run   the cover is up and the hero's own chart draws itself over it (the ld-* rules in globals.css)
 *   skip  nothing: the page as it is
 *   done  set four seconds after run, when the cover has lifted
 * Without JavaScript there is no attribute and no cover.
 */
const LOADER = `(function(){var d=document.documentElement;try{var rm=matchMedia("(prefers-reduced-motion: reduce)").matches,seen=sessionStorage.getItem("abhaya-seen")==="1",force=/[?&]loader(=|&|$)/.test(location.search);if(rm||(seen&&!force)){d.dataset.loader="skip";return}sessionStorage.setItem("abhaya-seen","1");d.dataset.loader="run";setTimeout(function(){d.dataset.loader="done"},4000)}catch(e){d.dataset.loader="skip"}})()`;

/**
 * The landing's first screen, on paper: the claim, the two ways in, and under them the evening the claim is about,
 * drawn from the real tape. On a first visit that drawing is also the loader.
 */
export function Hero({ tape }: { tape: LandingTape }) {
  return (
    <section data-ground="paper" className="relative flex min-h-[100svh] flex-col">
      <script dangerouslySetInnerHTML={{ __html: LOADER }} />
      {/* the loader's cover: paper over everything but the chart, which draws above it */}
      <div aria-hidden className="ld-cover">
        <span className="label absolute inset-x-0 top-[24svh] text-center text-fg-3">SOL/USD · 10 Oct 2025 · the real tape</span>
      </div>
      <SiteNav className="ld-words" />
      <div className="ld-words relative z-10 mx-auto w-[min(var(--frame),calc(100%-2*var(--frame-edge)))] px-2 pt-[clamp(36px,8.5svh,96px)] text-center">
        <h1 className="mx-auto max-w-[22ch] font-display text-[clamp(2.5rem,0.7rem+4.05vw,4.25rem)] font-normal leading-[1.05] tracking-[-0.022em] text-fg xl:max-w-none">Don&rsquo;t get liquidated by a sudden wick.</h1>
        <div className="mt-[clamp(24px,4svh,36px)] flex flex-wrap items-center justify-center gap-3">
          <Go href="/trade/sol">Open the app</Go>
          <GoLine href="/docs">Read the docs</GoLine>
        </div>
      </div>
      <TapeChart tape={tape} className="mt-[clamp(20px,4svh,56px)] min-h-[300px] flex-1" />
      <p className="mx-auto w-[min(var(--frame),calc(100%-2*var(--frame-edge)))] px-[var(--frame-pad)] py-3 font-mono text-[11px] leading-relaxed text-fg-3">
        SOL/USD on 10 Oct 2025: Coinbase&rsquo;s one-minute candles. The two liquidation prices are this app&rsquo;s margin engine on a 10x long opened at 20:00 UTC, not on-chain transactions.
      </p>
    </section>
  );
}
