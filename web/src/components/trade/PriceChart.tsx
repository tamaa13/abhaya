"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset } from "@/lib/engine/params";
import { clock, price as fmtPrice } from "@/lib/format";

export type Level = { price: number; label: string; strong?: boolean };

/**
 * The price, and the two lines the product is about: where this order is liquidated without protection, and with it.
 * The band between them (hatched) is the room protection buys. One ink, no colour: the lines differ by weight and dash.
 */
export function PriceChart({ asset, trail, levels, band }: { asset: Asset; trail: [number, number][]; levels: Level[]; band?: [number, number] | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const H = 380;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    if (!w || trail.length < 2) return null;
    const padR = 132;
    const padT = 18;
    const padB = 28;
    const t0 = trail[0][0];
    const t1 = trail[trail.length - 1][0];
    let lo = Infinity;
    let hi = -Infinity;
    for (const [, p] of trail) {
      if (p < lo) lo = p;
      if (p > hi) hi = p;
    }
    for (const l of levels) {
      if (l.price < lo) lo = l.price;
      if (l.price > hi) hi = l.price;
    }
    const pad = (hi - lo) * 0.08 || hi * 0.01;
    lo -= pad;
    hi += pad;
    const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * (w - padR);
    const y = (p: number) => padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB);
    let d = "";
    for (let i = 0; i < trail.length; i++) d += `${i ? "L" : "M"}${x(trail[i][0]).toFixed(1)},${y(trail[i][1]).toFixed(1)}`;
    const ticks = Array.from({ length: 4 }, (_, i) => t0 + ((t1 - t0) * i) / 3);
    return { x, y, d, lastX: x(t1), lastY: y(trail[trail.length - 1][1]), ticks, plotW: w - padR };
  }, [w, trail, levels]);

  const last = trail[trail.length - 1]?.[1];

  return (
    <div ref={box} className="relative w-full" style={{ height: H }}>
      {!g ? (
        <div className="flex h-full items-end border-b border-rule pb-3">
          <span className="label text-fg-3">Reading the price…</span>
        </div>
      ) : (
        <svg width={w} height={H} className="block overflow-visible" role="img" aria-label={`${asset} price, last three hours, with liquidation levels`}>
          <defs>
            <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="7" stroke="var(--fg)" strokeOpacity="0.16" strokeWidth="1" />
            </pattern>
          </defs>
          <line x1="0" x2={g.plotW} y1={H - 28} y2={H - 28} stroke="var(--rule)" />
          {g.ticks.map((t, i) => (
            <text key={i} x={g.x(t)} y={H - 8} className="fill-[var(--fg-3)] font-mono text-[11px]" textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}>
              {clock(t)}
            </text>
          ))}
          {band && (
            <rect
              x="0"
              width={g.plotW}
              y={Math.min(g.y(band[0]), g.y(band[1]))}
              height={Math.abs(g.y(band[0]) - g.y(band[1]))}
              fill="url(#hatch)"
              style={{ transition: "y 600ms var(--ease-out), height 600ms var(--ease-out)" }}
            />
          )}
          <path d={g.d} fill="none" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" />
          {levels.map((l) => (
            <g key={l.label} style={{ transform: `translateY(${g.y(l.price)}px)`, transition: "transform 600ms var(--ease-out)" }}>
              <line x1="0" x2={g.plotW} y1="0" y2="0" stroke="var(--fg)" strokeOpacity={l.strong ? 0.9 : 0.5} strokeWidth="1" strokeDasharray={l.strong ? undefined : "3 4"} />
              <text x={g.plotW + 10} y="-3" className="fill-[var(--fg-2)] font-mono text-[10px] uppercase tracking-[0.07em]">
                {l.label}
              </text>
              <text x={g.plotW + 10} y="11" className="tabular fill-[var(--fg)] text-[13px] font-medium">
                {fmtPrice(asset, l.price)}
              </text>
            </g>
          ))}
          <rect x={g.lastX - 3} y={g.lastY - 3} width="6" height="6" fill="var(--fg)" />
          {last !== undefined && levels.every((l) => Math.abs(g.y(l.price) - g.lastY) > 26) && (
            <text x={g.plotW + 10} y={g.lastY + 4} className="tabular fill-[var(--fg-2)] text-[13px]">
              {fmtPrice(asset, last)}
            </text>
          )}
        </svg>
      )}
    </div>
  );
}
