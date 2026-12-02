"use client";
import { useEffect, useState } from "react";
import type { LandingTape } from "./tape";

const KEY = "abhaya-seen";

/**
 * First visit only: one hairline (the liquidation line) draws across the screen, the real 10 Oct 2025 SOL line runs
 * (green where it rose, red where it fell) and plunges through it, the lower line (with protection) draws and holds; then the screen opens onto the hero, whose
 * photograph is the same three things as an object. No spinner. Skipped on later visits and under reduced motion.
 */
export function Loader({ tape }: { tape: LandingTape }) {
  const [phase, setPhase] = useState<"wait" | "run" | "open" | "gone">("wait");

  useEffect(() => {
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "1";
      sessionStorage.setItem(KEY, "1");
    } catch {}
    if (rm || (seen && !new URLSearchParams(location.search).has("loader"))) {
      setPhase("gone");
      return;
    }
    setPhase("run");
    const a = setTimeout(() => setPhase("open"), 3100);
    const b = setTimeout(() => setPhase("gone"), 4000);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);

  if (phase === "gone") return null;
  const y = (p: number) => 100 - ((p - tape.lo) / (tape.hi - tape.lo)) * 100;
  const path = (points: [number, number][]) => points.map(([x, p], i) => `${i ? "L" : "M"}${(x * 100).toFixed(2)},${y(p).toFixed(2)}`).join("");
  const run = phase !== "wait";

  return (
    <div
      aria-hidden
      data-ground="night"
      className="fixed inset-0 z-[100] transition-opacity duration-[800ms] ease-out"
      style={{ opacity: phase === "open" ? 0 : 1, pointerEvents: phase === "open" ? "none" : "auto" }}
    >
      <div className="absolute inset-x-0 top-[22%] bottom-[18%]">
        {run && (
          <>
            <span className="ld-line absolute inset-x-0 h-px bg-fg/55" style={{ top: `${y(tape.bare)}%` }} />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="ld-path absolute inset-0 size-full overflow-visible">
              {/* one colour per swing, as the block in the photograph is cut: green rose, red fell */}
              {tape.swings.map((s, i) => (
                <path key={i} d={path(s.points)} fill="none" stroke={s.up ? "var(--up)" : "var(--down)"} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
            <span className="ld-floor absolute inset-x-0 h-px bg-fg" style={{ top: `${y(tape.covered)}%` }} />
          </>
        )}
        {run && (
          <>
            <span className="label track-in absolute left-[var(--gut)] -translate-y-[calc(100%+8px)] text-fg-2" style={{ top: `${y(tape.bare)}%`, ["--d" as string]: "300ms" }}>
              Liquidation
            </span>
            <span className="label track-in absolute left-[var(--gut)] translate-y-[8px] text-fg" style={{ top: `${y(tape.covered)}%`, ["--d" as string]: "2100ms" }}>
              With protection
            </span>
          </>
        )}
      </div>
      <span className="label absolute bottom-[var(--gut)] left-[var(--gut)] text-fg-3">SOL/USD · 10 Oct 2025 · real prices</span>
    </div>
  );
}
