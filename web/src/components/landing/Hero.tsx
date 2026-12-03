import { Go, GoLine } from "@/components/site/Frame";
import { SiteNav } from "@/components/site/SiteNav";
import { price, usd } from "@/lib/format";
import { HeroStory, type StoryCopy } from "./HeroStory";
import type { LandingTape } from "./tape";

/**
 * Decides, before anything is painted, whether this page load plays the opening: only the first visit in this tab,
 * and never under reduced motion (`?loader` forces it, for looking at it). The answer goes on <html> as data-loader:
 *   run   one candle appears and the view pulls back to the chart, then the words come in (HeroStory, and the
 *         ld-words rule in globals.css); the page does not scroll meanwhile
 *   skip  the chart is simply there
 *   done  set once the opening is over
 * Without JavaScript there is no attribute, and the words are simply there.
 */
const LOADER = `(function(){var d=document.documentElement;try{var rm=matchMedia("(prefers-reduced-motion: reduce)").matches,seen=sessionStorage.getItem("abhaya-seen")==="1",force=/[?&]loader(=|&|$)/.test(location.search);if(rm||(seen&&!force)){d.dataset.loader="skip";return}sessionStorage.setItem("abhaya-seen","1");d.dataset.loader="run";setTimeout(function(){d.dataset.loader="done"},3500)}catch(e){d.dataset.loader="skip"}})()`;

/** what the story says in words: every figure from the tape */
export function storyCopy(tape: LandingTape): StoryCopy {
  const f = tape.film;
  const hm = (ms: number | null) => (ms === null ? "" : new Date(ms).toISOString().slice(11, 16));
  return {
    entry: price("SOL", tape.entry),
    bare: price("SOL", tape.bare),
    covered: price("SOL", tape.covered),
    low: price("SOL", tape.low),
    gap: price("SOL", f.gap),
    wickLow: price("SOL", f.wickLow),
    wickClose: price("SOL", f.wickClose),
    liquidatedAt: hm(f.liquidatedAt),
    lowAt: hm(f.lowAt),
    contracts: f.contracts,
    strike: price("SOL", f.strike).replace(/\.00$/, ""),
    cost: usd(f.cost, true),
  };
}

/**
 * The landing's first screen: the claim and the two ways in, over the evening the claim is about as a chart of
 * machined candles; scrolling goes into that chart and the film follows (HeroStory).
 */
export function Hero({ tape }: { tape: LandingTape }) {
  const words = (
    <>
      <SiteNav />
      <div className="mx-auto w-[min(var(--frame),calc(100%-2*var(--frame-edge)))] px-2 pt-[clamp(32px,8svh,96px)] text-center">
        <h1 className="mx-auto max-w-[22ch] font-display text-[clamp(2.5rem,0.7rem+4.05vw,4.25rem)] font-normal leading-[1.05] tracking-[-0.022em] text-fg xl:max-w-none">Don&rsquo;t get liquidated by a sudden wick.</h1>
        <div className="mt-[clamp(24px,4svh,36px)] flex flex-wrap items-center justify-center gap-3">
          <Go href="/trade/sol">Open the app</Go>
          <GoLine href="/docs">Read the docs</GoLine>
        </div>
      </div>
    </>
  );
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LOADER }} />
      <HeroStory data={{ candles: tape.five, crash: tape.crash, lowIndex: tape.lowIndex, bare: tape.bare, covered: tape.covered }} c={storyCopy(tape)} words={words} />
    </>
  );
}
