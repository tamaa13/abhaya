"use client";
import { useEffect, useRef, useState } from "react";
import { Skel, SrStatus } from "@/components/ui/Loading";
import { Odometer } from "@/components/ui/Odometer";
import { price as fmtPrice } from "@/lib/format";

type Feed = { price: number; publishTime: number } | null;

/**
 * SOL from the price feed contracts settle on (the Pyth account the devnet program reads, through /api/oracle), read
 * every five seconds while this figure is on the screen of a tab in front, with how long ago that price was published.
 * (Not while it is scrolled out of view or the tab is in the background: every read costs the RPC plan.)
 */
export function LivePrice() {
  // undefined: not read yet · null: the feed could not be read
  const [feed, setFeed] = useState<Feed | undefined>(undefined);
  const [now, setNow] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    let seen = false;
    const io = new IntersectionObserver(
      (es) => {
        const was = seen;
        seen = es.some((e) => e.isIntersecting);
        if (seen && !was) void read();
      },
      { rootMargin: "200px" },
    );
    if (box.current) io.observe(box.current);
    const read = async () => {
      if (document.hidden || !seen) return;
      try {
        const j = (await (await fetch("/api/oracle", { cache: "no-store" })).json()) as { SOL: Feed };
        if (alive) setFeed(j.SOL ?? null);
      } catch {
        if (alive) setFeed(null);
      }
      if (alive) setNow(Date.now());
    };
    const t = setInterval(read, 5000);
    return () => {
      alive = false;
      clearInterval(t);
      io.disconnect();
    };
  }, []);
  const age = feed && now ? Math.max(0, Math.round(now / 1000 - feed.publishTime)) : null;
  return (
    <div ref={box} className="lg:text-right">
      <p className="tabular text-[clamp(4rem,1.6rem+7vw,7.75rem)] font-bold leading-[0.85] tracking-[-0.055em] text-fg">{feed ? (
          <Odometer value={"$" + fmtPrice("SOL", feed.price)} />
        ) : feed === undefined ? (
          <span className="inline-flex h-[1em] items-center">
            <Skel w="2.9em" h="0.7em" />
          </span>
        ) : (
          <span className="text-fg-3">—</span>
        )}</p>
      <p className="mt-5 text-[15px] leading-snug text-fg-2">
        {feed === undefined ? (
          // (on its way: bars where the two lines will be, said in words to a screen reader only)
          <>
            <Skel w="24ch" />
            <br />
            <Skel w="16ch" wave={1} />
            <SrStatus>Reading the feed</SrStatus>
          </>
        ) : feed ? (
          <>
            SOL/USD on Pyth&rsquo;s devnet feed,
            <br />
            published {age === null ? "just now" : `${age} s ago`}
          </>
        ) : (
          <>
            The feed cannot be read
            <br />
            right now.
          </>
        )}
      </p>
    </div>
  );
}
