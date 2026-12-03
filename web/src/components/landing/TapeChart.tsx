// The hero's picture: SOL on the evening of 10 Oct 2025 as one ink line on paper, with the two prices that matter
// drawn across it: where a 10x long opened at 20:00 UTC is liquidated without protection, and where it would be with
// it. The line goes through the first and stops above the second. Every figure is computed from the tape
// (lib/evidence/oct10); nothing is drawn by hand.
//
// On a first visit this same drawing is the loader: a cover hides the rest of the page while the lines draw, then
// lifts (LoaderCover, and the ld-* rules in globals.css). There is no second copy of it.

import type { CSSProperties } from "react";
import { price } from "@/lib/format";
import type { LandingTape } from "./tape";

const hm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const d = (ms: number): CSSProperties => ({ ["--d" as string]: `${ms}ms` });

export function TapeChart({ tape, className }: { tape: LandingTape; className?: string }) {
  const f = tape.film;
  // the scale: a little air above the highest price (for the entry's caption) and below the lower line
  const hi = tape.hi + 5;
  const lo = tape.covered - 4.5;
  const y = (p: number) => ((hi - p) / (hi - lo)) * 100;
  const x = (ms: number) => ((ms - tape.from) / (tape.to - tape.from)) * 100;
  const path = (points: [number, number][]) => points.map(([px, p], i) => `${i ? "L" : "M"}${(px * 100).toFixed(2)},${y(p).toFixed(2)}`).join("");
  const liqX = f.liquidatedAt === null ? null : x(f.liquidatedAt);
  const lowX = x(f.lowAt);
  const start = Date.UTC(2025, 9, 10, 20, 0);
  // (the highest the tape gets in the half hour after the long is opened: the caption of the entry goes above that)
  const x0 = x(start) / 100;
  const entryTop = Math.max(tape.entry, ...tape.candles.filter((c) => c[0] >= x0 && c[0] <= x0 + 30 / ((tape.to - tape.from) / 60_000)).map((c) => c[2]));
  const ticks = [0, 30, 60, 90, 120, 150].map((m) => start + m * 60_000);
  const left = "left-[calc(max(var(--frame-edge),(100%-var(--frame))/2)+var(--frame-pad))]";

  return (
    <div
      role="img"
      aria-label={`SOL on 10 October 2025, 19:50 to 22:30 UTC. A 10x long opened at ${price("SOL", tape.entry)} is liquidated at ${price("SOL", tape.bare)} without protection${f.liquidatedAt === null ? "" : `, at ${hm(f.liquidatedAt)} UTC`}. With protection its liquidation price is ${price("SOL", tape.covered)}. The low of the evening is ${price("SOL", tape.low)} at ${hm(f.lowAt)} UTC, ${price("SOL", f.gap)} above it.`}
      className={`hero-tape relative w-full ${className ?? ""}`}
    >
      <div aria-hidden className="absolute inset-x-0 bottom-9 top-0">
        {/* the room protection buys: the band between the two liquidation prices */}
        <div className="ld-fade absolute inset-x-0" style={{ top: `${y(tape.bare)}%`, height: `${y(tape.covered) - y(tape.bare)}%`, ...d(2300) }}>
          <svg className="size-full" preserveAspectRatio="none">
            <defs>
              <pattern id="tape-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="8" stroke="var(--fg)" strokeOpacity="0.09" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#tape-hatch)" />
          </svg>
        </div>

        {/* without protection: a dashed hairline */}
        <span className="ld-line absolute inset-x-0 h-px bg-[repeating-linear-gradient(90deg,var(--fg)_0_5px,transparent_5px_10px)] opacity-70" style={{ top: `${y(tape.bare)}%` }} />
        {/* with protection: a full ink line */}
        <span className="ld-floor absolute inset-x-0 h-[1.5px] bg-fg" style={{ top: `${y(tape.covered)}%` }} />

        {/* the tape */}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="ld-path absolute inset-0 size-full overflow-visible">
          {tape.swings.map((s, i) => (
            <path key={i} d={path(s.points)} fill="none" stroke="var(--fg)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>

        {/* the two prices, named at the left where the tape is far above them */}
        <div className={`ld-fade absolute ${left} -translate-y-[calc(100%+9px)]`} style={{ top: `${y(tape.bare)}%`, ...d(350) }}>
          <span className="label block text-fg-2">
            Liquidated here <span className="max-sm:hidden">without protection</span>
          </span>
          <span className="tabular mt-1 block text-[17px] font-medium leading-none tracking-[-0.02em] text-fg">{price("SOL", tape.bare)}</span>
        </div>
        <div className={`ld-fade absolute ${left} -translate-y-[calc(100%+9px)]`} style={{ top: `${y(tape.covered)}%`, ...d(2150) }}>
          <span className="label block text-fg">
            {/* (on a phone the clearance is written just right of this: the short form leaves it room) */}
            <span className="max-sm:hidden">Liquidated here with protection</span>
            <span className="sm:hidden">With protection</span>
          </span>
          <span className="tabular mt-1 block text-[17px] font-medium leading-none tracking-[-0.02em] text-fg">{price("SOL", tape.covered)}</span>
        </div>

        {/* where the long was opened: its caption sits above whatever the tape does in the minutes it is written over */}
        <Dot x={x(start)} y={y(tape.entry)} delay={900} />
        <span className="ld-fade label absolute -translate-y-[calc(100%+7px)] whitespace-nowrap text-fg-2 max-sm:hidden" style={{ left: `${x(start)}%`, top: `${y(entryTop)}%`, ...d(900) }}>
          10x long opened · {price("SOL", tape.entry)}
        </span>
        {/* where the unprotected long ends */}
        {liqX !== null && f.liquidatedAt !== null && (
          <Dot x={liqX} y={y(tape.bare)} delay={1500}>
            <span className="label absolute right-3 top-2.5 whitespace-nowrap text-right text-fg">
              {hm(f.liquidatedAt)} UTC
              <span className="mt-1 block text-fg-2 max-sm:hidden">The long is liquidated</span>
            </span>
          </Dot>
        )}
        {/* the low, and how far it stayed above the lower line */}
        <Dot x={lowX} y={y(tape.low)} delay={1800}>
          <span className="absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap">
            <span className="tabular block text-[15px] font-medium leading-none tracking-[-0.01em] text-fg">{price("SOL", tape.low)}</span>
            <span className="label mt-1.5 block text-fg-2">The low, {hm(f.lowAt)}</span>
          </span>
        </Dot>
        <div className="ld-fade absolute w-px bg-fg/70" style={{ left: `${lowX}%`, top: `calc(${y(tape.low)}% + 9px)`, height: `calc(${y(tape.covered) - y(tape.low)}% - 9px)`, ...d(2450) }}>
          <span className="absolute -left-[5px] bottom-0 h-px w-[11px] bg-fg/70" />
          <span className="tabular absolute left-3 top-1/2 -translate-y-1/2 whitespace-nowrap font-mono text-[12px] text-fg">{price("SOL", f.gap)} clear</span>
        </div>
      </div>

      {/* the hours, and where the prices are from */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-9 border-t border-rule">
        {ticks.map((t, i) => (
          // (the last hour is at the very edge and reads leftward from it; the first starts at its own mark)
          <span key={t} className={`tabular absolute top-2.5 font-mono text-[11px] text-fg-3 ${i === ticks.length - 1 ? "-translate-x-[calc(100%+12px)]" : i === 0 ? "-translate-x-[14px]" : "-translate-x-1/2"} ${i % 2 ? "max-sm:hidden" : ""}`} style={{ left: `${x(t)}%` }}>
            {hm(t)}
            {i === 0 ? " UTC" : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/** a small square on a point of the tape, with whatever is said about it */
function Dot({ x, y, delay, children }: { x: number; y: number; delay: number; children?: React.ReactNode }) {
  return (
    <div className="ld-fade absolute size-0" style={{ left: `${x}%`, top: `${y}%`, ...d(delay) }}>
      <span className="absolute left-0 top-0 size-[7px] -translate-x-1/2 -translate-y-1/2 bg-fg" />
      {children}
    </div>
  );
}
