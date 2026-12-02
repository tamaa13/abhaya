"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset } from "@/lib/engine/params";
import type { PayoffPoint } from "@/lib/engine/quote";
import { price as fmtPrice, usd } from "@/lib/format";

/** Profit or loss when the protection ends, across prices: the perp alone (dashed) and with protection (solid). */
export function PayoffChart({ asset, points, entry, strike, protect }: { asset: Asset; points: PayoffPoint[]; entry: number; strike: number; protect: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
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

  return (
    <div ref={box} className="w-full" style={{ height: H }}>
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
            <text x={g.x(strike)} y={H - 8} textAnchor={strike < entry ? "end" : "start"} dx={strike < entry ? -6 : 6} className="tabular fill-[var(--fg-2)] font-mono text-[11px]">
              pays {strike < entry ? "below" : "above"} {fmtPrice(asset, strike)}
            </text>
          </g>
          <path d={g.without} fill="none" stroke="var(--fg)" strokeOpacity="0.55" strokeWidth="1.25" strokeDasharray="4 4" />
          <path d={g.with} fill="none" stroke="var(--fg)" strokeWidth={protect ? 1.75 : 1} strokeOpacity={protect ? 1 : 0.35} strokeLinejoin="round" style={{ transition: "stroke-opacity 400ms var(--ease-out)" }} />
        </svg>
      )}
    </div>
  );
}
