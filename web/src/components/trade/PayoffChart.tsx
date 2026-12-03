"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset } from "@/lib/engine/params";
import type { PayoffPoint } from "@/lib/engine/quote";
import { price as fmtPrice, usd, usdSigned } from "@/lib/format";

/** Profit or loss when the protection ends, across prices: the perp alone (dashed) and with protection (solid). */
export function PayoffChart({ asset, points, entry, strike, protect }: { asset: Asset; points: PayoffPoint[]; entry: number; strike: number; protect: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const H = 210;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    if (!w || points.length < 2) return null;
    const padL = 0;
    const padR = 56;
    const padT = 14;
    const padB = 26;
    const x0 = points[0].price;
    const x1 = points[points.length - 1].price;
    let lo = 0;
    let hi = 0;
    for (const p of points) {
      lo = Math.min(lo, p.without, p.with);
      hi = Math.max(hi, p.without, p.with);
    }
    const x = (p: number) => padL + ((p - x0) / (x1 - x0)) * (w - padL - padR);
    const y = (v: number) => padT + (1 - (v - lo) / (hi - lo || 1)) * (H - padT - padB);
    const line = (k: "without" | "with") => points.map((p, i) => `${i ? "L" : "M"}${x(p.price).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
    return { x, y, without: line("without"), with: line("with"), lo, hi, x0, x1, plotR: w - padR };
  }, [w, points]);

  const hovered = g && at !== null ? points[Math.max(0, Math.min(points.length - 1, at))] : null;
  return (
    <div
      ref={box}
      className="relative w-full outline-offset-4"
      style={{ height: H }}
      tabIndex={0}
      role="group"
      aria-label="Profit or loss by closing price. Arrow keys move along the price."
      onPointerMove={(e) => {
        if (!g) return;
        const r = e.currentTarget.getBoundingClientRect();
        const f = (e.clientX - r.left) / g.plotR;
        setAt(f >= 0 && f <= 1 ? Math.round(f * (points.length - 1)) : null);
      }}
      onPointerLeave={() => setAt(null)}
      onFocus={() => at === null && setAt(Math.floor(points.length / 2))}
      onBlur={() => setAt(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") setAt((v) => Math.max(0, (v ?? 0) - 1));
        else if (e.key === "ArrowRight") setAt((v) => Math.min(points.length - 1, (v ?? 0) + 1));
        else if (e.key === "Escape") setAt(null);
        else return;
        e.preventDefault();
      }}
    >
      {g && hovered && (
        <div className="pointer-events-none absolute top-0 z-10 border border-rule-strong bg-raised px-3 py-2" style={g.x(hovered.price) > g.plotR - 230 ? { right: `calc(100% - ${g.x(hovered.price) - 10}px)` } : { left: g.x(hovered.price) + 10 }}>
          <span className="font-mono text-[11px] text-fg-2">
            if {asset} ends at {fmtPrice(asset, hovered.price)}
          </span>
          <dl className="mt-1.5 grid grid-cols-[auto_auto] items-center gap-x-4 gap-y-0.5">
            <dt className="inline-flex items-center gap-2 text-[12px] text-fg-2">
              <svg width="16" height="2" aria-hidden>
                <line x1="0" x2="16" y1="1" y2="1" stroke="var(--fg)" strokeOpacity="0.55" strokeWidth="1.25" strokeDasharray="4 4" />
              </svg>
              Position alone
            </dt>
            <dd className="tabular text-right text-[13px] font-medium text-fg">{usdSigned(hovered.without)}</dd>
            <dt className="inline-flex items-center gap-2 text-[12px] text-fg-2">
              <svg width="16" height="2" aria-hidden>
                <line x1="0" x2="16" y1="1" y2="1" stroke="var(--fg)" strokeWidth="1.75" />
              </svg>
              With protection
            </dt>
            <dd className="tabular text-right text-[13px] font-medium text-fg">{usdSigned(hovered.with)}</dd>
          </dl>
        </div>
      )}
      {g && (
        <svg width={w} height={H} className="block overflow-visible" role="img" aria-label="Profit or loss at the end of the protection, without and with protection">
          <line x1="0" x2={g.plotR} y1={g.y(0)} y2={g.y(0)} stroke="var(--rule-strong)" />
          <text x={g.plotR + 8} y={g.y(0) + 4} className="fill-[var(--fg-3)] font-mono text-[11px]">
            $0
          </text>
          <text x={g.plotR + 8} y={g.y(g.hi) + 8} className="tabular fill-[var(--fg-3)] font-mono text-[11px]">
            {usd(g.hi, false)}
          </text>
          <text x={g.plotR + 8} y={g.y(g.lo)} className="tabular fill-[var(--fg-3)] font-mono text-[11px]">
            {usd(g.lo, false)}
          </text>
          {/* entry and strike */}
          <line x1={g.x(entry)} x2={g.x(entry)} y1="6" y2={H - 26} stroke="var(--rule)" />
          <text x={g.x(entry)} y={H - 8} textAnchor="middle" className="tabular fill-[var(--fg-2)] font-mono text-[11px]">
            now {fmtPrice(asset, entry)}
          </text>
          <g style={{ opacity: protect ? 1 : 0.35, transition: "opacity 400ms var(--ease-out)" }}>
            <line x1={g.x(strike)} x2={g.x(strike)} y1="6" y2={H - 26} stroke="var(--fg)" strokeOpacity="0.5" strokeDasharray="2 3" />
            {(() => {
              // the label sits on the far side of the strike from the price; on a narrow chart there may be no room
              // there, and then it sits inside the plot's edge instead (never cut off)
              const label = `pays ${strike < entry ? "below" : "above"} ${fmtPrice(asset, strike)}`;
              const wide = label.length * 6.7;
              const below = strike < entry;
              const x = below ? Math.max(g.x(strike) - 6, wide + 2) : Math.min(g.x(strike) + 6, g.plotR - wide);
              // (and if that brings it into the "now" label, it goes one line up)
              const clash = below ? x > g.x(entry) - 36 : x < g.x(entry) + 36;
              return (
                <text x={x} y={clash ? H - 22 : H - 8} textAnchor={below ? "end" : "start"} className="tabular fill-[var(--fg-2)] font-mono text-[11px]">
                  {label}
                </text>
              );
            })()}
          </g>
          {hovered && <line x1={g.x(hovered.price)} x2={g.x(hovered.price)} y1="6" y2={H - 26} stroke="var(--fg)" strokeOpacity="0.45" />}
          <path d={g.without} fill="none" stroke="var(--fg)" strokeOpacity="0.55" strokeWidth="1.25" strokeDasharray="4 4" />
          <path d={g.with} fill="none" stroke="var(--fg)" strokeWidth={protect ? 1.75 : 1} strokeOpacity={protect ? 1 : 0.35} strokeLinejoin="round" style={{ transition: "stroke-opacity 400ms var(--ease-out)" }} />
        </svg>
      )}
    </div>
  );
}
