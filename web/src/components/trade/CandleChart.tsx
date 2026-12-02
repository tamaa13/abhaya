"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset } from "@/lib/engine/params";
import { price as fmtPrice } from "@/lib/format";
import type { Candle } from "@/lib/prices/store";

export type Level = { price: number; label: string; strong?: boolean };

const STEPS = [1, 2, 3, 5, 10, 15, 30, 60];
const MINUTE = 60_000;

/** one-minute candles grouped into `n`-minute ones */
function group(candles: readonly Candle[], n: number): Candle[] {
  if (n === 1) return candles as Candle[];
  const out: Candle[] = [];
  for (const c of candles) {
    const t = Math.floor(c[0] / (n * MINUTE)) * n * MINUTE;
    const last = out[out.length - 1];
    if (last && last[0] === t) {
      last[2] = Math.max(last[2], c[2]);
      last[3] = Math.min(last[3], c[3]);
      last[4] = c[4];
    } else out.push([t, c[1], c[2], c[3], c[4]]);
  }
  return out;
}

/**
 * The price in candles, and the two lines the product is about: where this order is liquidated without protection,
 * and with it. The hatched band between them is the room protection buys.
 *
 * Direction is the only thing colour says here: up is green, down is red (tokens --up / --down, checked for contrast
 * and for separation under red-green colour blindness). It is never colour alone: an up candle is hollow, a down
 * candle is filled. Levels, labels and every number stay in ink.
 * Hover or focus the chart (arrow keys move) for a candle's open, high, low and close; the same figures are in the
 * table under it.
 */
export function CandleChart({ asset, candles, levels = [], band, height = 380, utc = false, live = true }: { asset: Asset; candles: readonly Candle[]; levels?: Level[]; band?: [number, number] | null; height?: number; utc?: boolean; live?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const H = height;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const clockOf = (ms: number) => (utc ? new Date(ms).toISOString().slice(11, 16) : new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));

  const g = useMemo(() => {
    if (!w || candles.length < 2) return null;
    const padR = levels.length ? 146 : 56;
    const padT = 18;
    const padB = 28;
    const plotW = w - padR;
    // as fine as fits: every candle keeps a slot of at least 8px, so hollow and filled stay tellable
    const n = STEPS.find((s) => plotW / Math.ceil(candles.length / s) >= 8) ?? 60;
    const cs = group(candles, n);
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of cs) {
      if (c[3] < lo) lo = c[3];
      if (c[2] > hi) hi = c[2];
    }
    // the scale always holds the candles and the nearest level. A level much further off (over 1.6 times as far)
    // would squeeze the candles flat, so it is pinned to the edge it lies beyond, with its price and an arrow.
    const ref = cs[cs.length - 1][4];
    const nearest = levels.length ? Math.min(...levels.map((l) => Math.abs(l.price - ref))) : 0;
    const inScale = levels.filter((l) => Math.abs(l.price - ref) <= nearest * 1.6 + 1e-9);
    for (const l of inScale) {
      if (l.price < lo) lo = l.price;
      if (l.price > hi) hi = l.price;
    }
    const span = hi - lo || hi * 0.01;
    const off = levels.filter((l) => !inScale.includes(l));
    // (a pinned level gets a strip of the scale to itself, so its label clears the last line that is drawn)
    lo -= span * (off.some((l) => l.price < lo) ? 0.24 : 0.08);
    hi += span * (off.some((l) => l.price > hi) ? 0.24 : 0.08);
    const pinned = off.map((l) => ({ ...l, below: l.price < lo }));
    const slot = plotW / cs.length;
    const body = Math.max(1, Math.min(14, slot - 2));
    const x = (i: number) => (i + 0.5) * slot;
    const y = (p: number) => padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB);
    const ticks = [0, 1, 2, 3].map((k) => Math.min(cs.length - 1, Math.round((k * (cs.length - 1)) / 3)));
    // (prices beyond the scale clamp to the plot's edge: the band runs off the chart there)
    const yc = (p: number) => Math.max(padT, Math.min(H - padB, y(p)));
    return { cs, n, slot, body, x, y, yc, plotW, ticks, inScale, pinned, bottom: H - padB, top: padT };
  }, [w, candles, levels, H]);

  const hovered = g && at !== null ? Math.max(0, Math.min(g.cs.length - 1, at)) : null;
  const last = g ? g.cs[g.cs.length - 1] : null;

  return (
    <div>
      <div
        ref={box}
        className="relative w-full outline-offset-4"
        style={{ height: H }}
        tabIndex={0}
        role="group"
        aria-label={`${asset} price in candles. Arrow keys read a candle.`}
        onPointerMove={(e) => {
          if (!g) return;
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((e.clientX - r.left) / g.slot);
          setAt(i >= 0 && i < g.cs.length ? i : null);
        }}
        onPointerLeave={() => setAt(null)}
        onFocus={() => g && at === null && setAt(g.cs.length - 1)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (!g) return;
          if (e.key === "ArrowLeft") setAt((v) => Math.max(0, (v ?? g.cs.length - 1) - 1));
          else if (e.key === "ArrowRight") setAt((v) => Math.min(g.cs.length - 1, (v ?? g.cs.length - 1) + 1));
          else if (e.key === "Escape") setAt(null);
          else return;
          e.preventDefault();
        }}
      >
        {!g ? (
          <div className="flex h-full items-end border-b border-rule pb-3">
            <span className="label text-fg-3">Reading the price…</span>
          </div>
        ) : (
          <>
            <svg width={w} height={H} className="block overflow-visible" role="img" aria-label={`${asset} price, ${g.n}-minute candles${levels.length ? ", with liquidation levels" : ""}`}>
              <defs>
                <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="7" stroke="var(--fg)" strokeOpacity="0.16" strokeWidth="1" />
                </pattern>
              </defs>
              <line x1="0" x2={g.plotW} y1={H - 28} y2={H - 28} stroke="var(--rule)" />
              {g.ticks.map((i, k) => (
                <text key={k} x={g.x(i)} y={H - 8} className="fill-[var(--fg-3)] font-mono text-[11px]" textAnchor={k === 0 ? "start" : k === 3 ? "end" : "middle"}>
                  {clockOf(g.cs[i][0])}
                </text>
              ))}
              {band && <rect x="0" width={g.plotW} y={Math.min(g.yc(band[0]), g.yc(band[1]))} height={Math.abs(g.yc(band[0]) - g.yc(band[1]))} fill="url(#hatch)" style={{ transition: "y 600ms var(--ease-out), height 600ms var(--ease-out)" }} />}
              {g.cs.map((c, i) => {
                const up = c[4] >= c[1];
                const color = up ? "var(--up)" : "var(--down)";
                const top = g.y(Math.max(c[1], c[4]));
                const h = Math.max(1, g.y(Math.min(c[1], c[4])) - top);
                return (
                  <g key={c[0]}>
                    <line x1={g.x(i)} x2={g.x(i)} y1={g.y(c[2])} y2={g.y(c[3])} stroke={color} strokeWidth="1" />
                    {/* up: hollow (the ground shows through). down: filled. */}
                    <rect x={g.x(i) - g.body / 2} y={top} width={g.body} height={h} fill={up ? "var(--bg)" : color} stroke={color} strokeWidth={up && g.body >= 3 ? 1.25 : 0} />
                  </g>
                );
              })}
              {g.inScale.map((l) => (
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
              {g.pinned.map((l) => (
                // off the scale: no line, its label at the edge it lies beyond, an arrow saying which way
                <g key={l.label} transform={`translate(0, ${l.below ? g.bottom - 16 : g.top + 14})`}>
                  <path d={l.below ? "M0,-5V5M-3.5,1.5 0,5 3.5,1.5" : "M0,5V-5M-3.5,-1.5 0,-5 3.5,-1.5"} transform={`translate(${g.plotW + 14}, 2)`} fill="none" stroke="var(--fg-2)" strokeWidth="1.2" />
                  <text x={g.plotW + 24} y="-3" className="fill-[var(--fg-2)] font-mono text-[10px] uppercase tracking-[0.07em]">
                    {l.label}
                  </text>
                  <text x={g.plotW + 24} y="11" className="tabular fill-[var(--fg)] text-[13px] font-medium">
                    {fmtPrice(asset, l.price)}
                  </text>
                </g>
              ))}
              {live && last && g.inScale.every((l) => Math.abs(g.y(l.price) - g.y(last[4])) > 26) && (
                <text x={g.plotW + 10} y={g.y(last[4]) + 4} className="tabular fill-[var(--fg-2)] text-[13px]">
                  {fmtPrice(asset, last[4])}
                </text>
              )}
              {hovered !== null && <line x1={g.x(hovered)} x2={g.x(hovered)} y1="6" y2={H - 28} stroke="var(--fg)" strokeOpacity="0.45" strokeWidth="1" />}
            </svg>
            {hovered !== null && <Readout asset={asset} c={g.cs[hovered]} minutes={g.n} clock={clockOf} left={g.x(hovered)} flip={g.x(hovered) > g.plotW - 190} />}
          </>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-[13px] text-fg-2">
        <span className="inline-flex items-center gap-2">
          <svg width="9" height="12" aria-hidden>
            <rect x="0.75" y="0.75" width="7.5" height="10.5" fill="none" stroke="var(--up)" strokeWidth="1.5" />
          </svg>
          Up (hollow)
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="9" height="12" aria-hidden>
            <rect width="9" height="12" fill="var(--down)" />
          </svg>
          Down (filled)
        </span>
        {g && <span className="font-mono text-[11px] text-fg-3">{g.n}-minute candles</span>}
      </div>
      {g && (
        <details className="mt-2">
          <summary className="slink label inline text-fg-2 hover:text-fg">Table</summary>
          <div className="mt-3 max-h-64 overflow-auto">
            <table className="w-full max-w-[520px] border-collapse text-left">
              <thead>
                <tr className="border-b border-rule">
                  {["Time", "Open", "High", "Low", "Close"].map((h) => (
                    <th key={h} className="label py-1.5 pr-4 font-normal text-fg-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...g.cs].reverse().map((c) => (
                  <tr key={c[0]} className="border-b border-rule">
                    <td className="tabular py-1.5 pr-4 font-mono text-[12px] text-fg-2">{clockOf(c[0])}</td>
                    {[c[1], c[2], c[3], c[4]].map((v, i) => (
                      <td key={i} className="tabular py-1.5 pr-4 text-[13px] text-fg">
                        {fmtPrice(asset, v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/** the hovered candle's four prices: values lead, in ink; the little candle beside the time says up or down */
function Readout({ asset, c, minutes, clock, left, flip }: { asset: Asset; c: Candle; minutes: number; clock: (ms: number) => string; left: number; flip: boolean }) {
  const up = c[4] >= c[1];
  return (
    <div className="pointer-events-none absolute top-1 z-10 border border-rule-strong bg-raised px-3 py-2" style={flip ? { right: `calc(100% - ${left - 10}px)` } : { left: left + 10 }}>
      <div className="flex items-center gap-2">
        <svg width="7" height="10" aria-hidden>
          <rect x="0.75" y="0.75" width="5.5" height="8.5" fill={up ? "none" : "var(--down)"} stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.5" />
        </svg>
        <span className="font-mono text-[11px] text-fg-2">
          {clock(c[0])}
          {minutes > 1 ? `, ${minutes} min` : ""} · {up ? "up" : "down"}
        </span>
      </div>
      <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
        {(["Open", "High", "Low", "Close"] as const).map((k, i) => (
          <div key={k} className="contents">
            <dt className="text-[12px] text-fg-2">{k}</dt>
            <dd className="tabular text-right text-[13px] font-medium text-fg">{fmtPrice(asset, c[i + 1])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
