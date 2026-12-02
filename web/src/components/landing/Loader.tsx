"use client";
import { useEffect, useState } from "react";
import { DESKTOP, MOBILE, place, pointAt } from "./film";
import { LOADER_OPEN } from "./HeroFilm";
import type { LandingTape } from "./tape";

const KEY = "abhaya-seen";
/** whether this tab had seen the loader before this page load (null until asked) */
let visited: boolean | null = null;

/**
 * First visit only: one hairline (the liquidation line) draws across the screen, the real 10 Oct 2025 SOL line runs
 * and plunges through it, the lower line (with protection) draws and holds; then the screen opens onto the hero's
 * film, whose first frame is the same thing as an object: the hairline sits where the glass blade's edge is in that
 * frame, and the film plays its opening from there. No spinner. Skipped on later visits and under reduced motion.
 */
export function Loader({ tape }: { tape: LandingTape }) {
  const [phase, setPhase] = useState<"wait" | "run" | "open" | "gone">("wait");
  /** where the glass blade's edge is in the film's first frame on this screen (px from the top), once known */
  const [glassY, setGlassY] = useState<number | null>(null);

  useEffect(() => {
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // (read once per page load: in development React runs this effect twice, and the second run must not take the
    //  first one's own mark for an earlier visit)
    if (visited === null) {
      visited = false;
      try {
        visited = sessionStorage.getItem(KEY) === "1";
        sessionStorage.setItem(KEY, "1");
      } catch {}
    }
    const seen = visited;
    if (rm || (seen && !new URLSearchParams(location.search).has("loader"))) {
      setPhase("gone");
      return;
    }
    // tell the film a loader is running (it then fetches its opening frames early), and where its glass will be
    document.documentElement.dataset.loader = "run";
    const set = window.innerWidth < 768 ? MOBILE : DESKTOP;
    const g = pointAt(set, "glass", 0, place(set, window.innerWidth, window.innerHeight, 0));
    if (g) setGlassY(g.y);
    setPhase("run");
    const a = setTimeout(() => {
      setPhase("open");
      window.dispatchEvent(new Event(LOADER_OPEN));
    }, 3100);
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
      {/* (moved so the liquidation hairline lies on the film's glass edge) */}
      <div className="absolute inset-x-0 top-[22%] bottom-[18%]" style={glassY === null ? undefined : { transform: `translateY(calc(${glassY}px - 22svh - ${y(tape.bare) * 0.6}svh))` }}>
        {run && (
          <>
            <span className="ld-line absolute inset-x-0 h-px bg-fg/55" style={{ top: `${y(tape.bare)}%` }} />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="ld-path absolute inset-0 size-full overflow-visible">
              {/* one ink line, drawn swing by swing */}
              {tape.swings.map((s, i) => (
                <path key={i} d={path(s.points)} fill="none" stroke="var(--fg)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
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
