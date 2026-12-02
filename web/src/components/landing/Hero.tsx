import Link from "next/link";
import { Arrow, Label } from "@/components/ui";
import { Rise } from "@/components/ui/Rise";
import { Wordmark } from "@/components/shell/Wordmark";
import { price } from "@/lib/format";
import type { LandingTape } from "./tape";

/** The landing's first screen: the claim, one sentence, two ways on, and the photograph of the wick. */
export function Hero({ tape }: { tape: LandingTape }) {
  return (
    <section data-ground="night" className="grain relative isolate flex min-h-[100svh] flex-col overflow-clip">
      {/* the photograph: bled off the right and bottom edges, falling into the night on the left */}
      <div aria-hidden className="absolute inset-0 -z-10">
        {/* eslint-disable-next-line @next/next/no-img-element -- a single art-directed still; the scroll film replaces it */}
        <img
          src="/hero/wick.webp"
          alt=""
          fetchPriority="high"
          className="absolute bottom-0 right-0 h-[112%] w-auto max-w-none object-cover max-lg:h-[46%] max-lg:left-[-55%] lg:left-[26%] lg:h-full lg:w-[82%]"
          style={{ objectPosition: "58% 60%" }}
        />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--bg)_0%,var(--bg)_24%,rgb(18_18_20/0.72)_44%,rgb(18_18_20/0)_70%)] max-lg:bg-[linear-gradient(180deg,var(--bg)_0%,var(--bg)_56%,rgb(18_18_20/0)_74%)]" />
      </div>

      <header className="wrap flex h-[var(--header-h)] items-center justify-between gap-6">
        <Link href="/" aria-label="Abhaya, home" className="-m-2 p-2">
          <Wordmark />
        </Link>
        <nav aria-label="Main">
          <ul className="flex items-center gap-5 text-[14px] sm:gap-8">
            <li className="max-sm:hidden">
              <Link href="/replay" className="nlink text-fg-2 hover:text-fg">
                Replay
              </Link>
            </li>
            <li className="max-sm:hidden">
              <Link href="/predict" className="nlink text-fg-2 hover:text-fg">
                Predict
              </Link>
            </li>
            <li>
              <Link href="/trade/sol" className="ulink font-medium text-fg">
                Open the app
              </Link>
            </li>
          </ul>
        </nav>
      </header>

      <div className="wrap flex flex-1 flex-col justify-end pb-[clamp(28px,5vh,64px)] pt-10 max-lg:justify-start max-lg:pb-[46svh]">
        <Label className="track-in" style={{ ["--d" as string]: "200ms" }}>
          Perps on Solana · devnet
        </Label>
        <h1 className="mt-5 max-w-[9.5ch] text-[clamp(3.25rem,1rem+8.4vw,9.25rem)] font-bold leading-[0.86] tracking-[-0.055em] text-fg">
          <Rise text="Don’t get liquidated by a sudden wick." by="word" delay={250} />
        </h1>
        <p className="enter mt-7 max-w-[40ch] text-lede text-fg-2" style={{ ["--d" as string]: "700ms" }}>
          Open a SOL or BTC perp and protect it in the same margin account. The protection lowers your margin and moves your liquidation price away.
        </p>
        <div className="enter mt-8 flex flex-wrap items-center gap-x-8 gap-y-4" style={{ ["--d" as string]: "820ms" }}>
          <Link href="/trade/sol" className="group inline-flex h-13 items-center gap-10 bg-fg px-5 text-[15px] font-medium tracking-[-0.01em] text-bg transition-colors duration-200 ease-out hover:bg-fg/85">
            Open the app <Arrow className="nudge inline-block size-[11px]" />
          </Link>
          <Link href="/replay" className="group ulink inline-flex items-center gap-2 text-[15px] text-fg">
            Watch the replay <Arrow className="nudge inline-block size-[10px]" />
          </Link>
        </div>

        {/* what the photograph is, in the mono voice */}
        <dl className="enter mt-[clamp(28px,6vh,72px)] grid max-w-[720px] grid-cols-2 gap-x-8 gap-y-4 border-t border-rule pt-4 sm:grid-cols-4" style={{ ["--d" as string]: "960ms" }}>
          <Cap k="The line">SOL, 10 Oct 2025</Cap>
          <Cap k="Dark plate">Liquidated at {price("SOL", tape.bare)}</Cap>
          <Cap k="Brass rail">With protection: {price("SOL", tape.covered)}</Cap>
          <Cap k="The low">{price("SOL", tape.low)}. It held.</Cap>
        </dl>
      </div>
    </section>
  );
}

function Cap({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="label text-fg-3">{k}</dt>
      <dd className="tabular text-[14px] leading-snug text-fg">{children}</dd>
    </div>
  );
}
