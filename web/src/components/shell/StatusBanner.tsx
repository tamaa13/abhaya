"use client";
// What the chain says about upkeep, in plain words under the header. Read from accounts only (lib/client view.ts
// health): no server of ours is asked, so it is true wherever the app is hosted. It informs and never blocks:
// closing and withdrawing do not depend on the keeper or the market maker.
import { useHealth } from "@/lib/client";
import { clock } from "@/lib/format";

export function StatusBanner() {
  const h = useHealth();
  if (!h || (!h.liquidityPaused.length && h.keeperDelayedSince === null)) return null;
  return (
    <div role="status" className="border-b border-rule bg-raised">
      <div className="wrap flex flex-col gap-1.5 py-2.5 text-[13px] leading-snug text-fg">
        {h.liquidityPaused.length > 0 && (
          <p className="flex items-baseline gap-2.5">
            <span aria-hidden className="size-[7px] shrink-0 translate-y-[-1px] border-[1.5px] border-fg" />
            <span>
              <span className="font-medium">Liquidity paused on {h.liquidityPaused.join(" and ")}.</span> One side of the book has no quotes, so a new order may not fill. Closing at the quotes that are there and withdrawing are not affected.
            </span>
          </p>
        )}
        {h.keeperDelayedSince !== null && (
          <p className="flex items-baseline gap-2.5">
            <span aria-hidden className="size-[7px] shrink-0 translate-y-[-1px] border-[1.5px] border-fg" />
            <span>
              <span className="font-medium">Keeper delayed since {clock(h.keeperDelayedSince * 1000)}.</span> Funding or a settlement is running late. The app settles the markets you hold by itself, and withdrawing is not affected.
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
