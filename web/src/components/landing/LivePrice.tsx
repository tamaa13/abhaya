"use client";
import { useEffect, useState } from "react";
import { Odometer } from "@/components/ui/Odometer";
import { price as fmtPrice } from "@/lib/format";

type Feed = { price: number; publishTime: number } | null;

/**
 * SOL from the price feed contracts settle on (the Pyth account the devnet program reads, through /api/oracle), read
 * every five seconds while the tab is in front, with how long ago that price was published.
 */
export function LivePrice() {
  // undefined: not read yet · null: the feed could not be read
  const [feed, setFeed] = useState<Feed | undefined>(undefined);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      if (document.hidden) return;
      try {
        const j = (await (await fetch("/api/oracle", { cache: "no-store" })).json()) as { SOL: Feed };
        if (alive) setFeed(j.SOL ?? null);
      } catch {
        if (alive) setFeed(null);
      }
      if (alive) setNow(Date.now());
    };
    void read();
    const t = setInterval(read, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const age = feed && now ? Math.max(0, Math.round(now / 1000 - feed.publishTime)) : null;
  return (
    <div className="lg:text-right">
      <p className="tabular text-[clamp(4rem,1.6rem+7vw,7.75rem)] font-bold leading-[0.85] tracking-[-0.055em] text-fg">{feed ? <Odometer value={"$" + fmtPrice("SOL", feed.price)} /> : <span className="text-fg-3">—</span>}</p>
      <p className="mt-5 text-[15px] leading-snug text-fg-2">
        {feed === undefined ? (
          "Reading the feed…"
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
