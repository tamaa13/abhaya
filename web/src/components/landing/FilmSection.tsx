"use client";
// The landing's second part: a film of the evening of 10 Oct 2025 as a machined object, pinned to the screen and
// scrubbed by scroll on a canvas.
//   - first paint needs one frame: the film's first is an <img>, placed in CSS exactly where the canvas will draw it;
//     the canvas takes over once it has a frame
//   - frames arrive progressively (film.ts loadOrder): every 4th first, then the rest; a frame not here yet shows its
//     nearest neighbour
//   - the whole film is driven by scroll, from the first candle lowered onto its pin to the whole row
//   - the numbers are HTML, laid on the object at positions exported from the film's own camera
//   - reduced motion: no scrubbing and no tall track; the last frame as a still, with its labels

import { useEffect, useRef } from "react";
import { Label } from "@/components/ui";
import { DESKTOP, MOBILE, clamp01, filmProgress, frameAt, loadOrder, nearest, place, pointAt, srcOf, windowed, type FilmSet, type Placement } from "./film";

/** the film's ground: exactly what the frames are flattened on */
const GROUND = "#0f0f0f";

export type FilmCopy = {
  entry: string;
  bare: string;
  covered: string;
  low: string;
  gap: string;
  wickLow: string;
  wickClose: string;
  liquidatedAt: string;
  lowAt: string;
  contracts: number;
  strike: string;
  cost: string;
};

type MarkKey = "glass" | "glassEnd" | "wick" | "low" | "base";

/** when each caption is on, in film progress (see film.ts for what the film shows when) */
const BEATS: [number, number][] = [
  [-1, 0.19],
  [0.23, 0.43],
  [0.47, 0.63],
  [0.67, 0.86],
  [0.9, 2],
];
/** the caption shown beside the still under reduced motion: the protected long */
const STILL_BEAT = 3;

export function FilmSection({ c }: { c: FilmCopy }) {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useRef<HTMLElement>(null);
  const hint = useRef<HTMLSpanElement>(null);
  const beats = useRef<(HTMLDivElement | null)[]>([]);
  const marks = useRef<Partial<Record<MarkKey, HTMLDivElement | null>>>({});
  const gap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = { track: track.current!, stage: stage.current!, canvas: canvas.current! };
    const ctx = el.canvas.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const narrow = window.matchMedia("(max-width: 767px)");
    let set: FilmSet = narrow.matches ? MOBILE : DESKTOP;
    let images: (HTMLImageElement | undefined)[] = [];
    let W = 0;
    let H = 0;
    let dpr = 1;
    let target = reduce ? 1 : 0; // the film progress wanted
    let shown = target; // the film progress drawn: eases toward the target
    let drawn = -1;
    let raf = 0;
    let token = 0;
    let alive = true;

    const scrolled = () => {
      const r = el.track.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      return span > 1 ? clamp01(-r.top / span) : 0;
    };

    const size = () => {
      const r = el.stage.getBoundingClientRect();
      W = r.width;
      H = r.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      el.canvas.width = Math.max(1, Math.round(W * dpr));
      el.canvas.height = Math.max(1, Math.round(H * dpr));
      drawn = -1;
    };

    /** the words and the numbers, for film progress s */
    const lay = (s: number, i: number, p: Placement) => {
      const on = BEATS.map(([from, to], k) => (reduce ? (k === STILL_BEAT ? 1 : 0) : windowed(s, from, to)));
      beats.current.forEach((b, k) => {
        if (!b) return;
        b.style.opacity = on[k].toFixed(3);
        b.style.visibility = on[k] < 0.01 ? "hidden" : "visible";
        b.style.transform = `translate3d(0, ${((1 - on[k]) * 12).toFixed(1)}px, 0)`;
      });
      if (hint.current) hint.current.style.opacity = (reduce ? 0 : windowed(s, -1, 0.05, 0.03)).toFixed(3);
      // the blade's figure sits beside the candles while the camera is close, and at the blade's far end once it has
      // pulled back (so it is never on a candle); the low and the steel are labelled once the low is in place
      const show: Record<MarkKey, number> = reduce
        ? { glass: 0, glassEnd: 1, wick: 0, low: 1, base: 1 }
        : { glass: windowed(s, 0.03, 0.42, 0.02), glassEnd: windowed(s, 0.46, 2, 0.03), wick: windowed(s, 0.345, 0.44, 0.02), low: windowed(s, 0.665, 2, 0.02), base: windowed(s, 0.665, 2, 0.02) };
      const at: Partial<Record<MarkKey, { x: number; y: number }>> = {};
      (Object.keys(show) as MarkKey[]).forEach((k) => {
        const m = marks.current[k];
        if (!m) return;
        const q = pointAt(set, k, i, p);
        const inside = !!q && q.x > 8 && q.x < W - 8 && q.y > 56 && q.y < H - 10;
        const o = inside ? show[k] : 0;
        m.style.opacity = o.toFixed(3);
        m.style.visibility = o < 0.01 ? "hidden" : "visible";
        if (q && inside) {
          at[k] = q;
          m.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
          // the label reads away from the nearer edge. The blade's far end reads outward, into the empty ground beside
          // the object, whenever there is room for its words there.
          // The low reads to the right, away from the clearance written on its left, unless the edge is too near.
          m.dataset.flip = (k === "glassEnd" ? W - q.x < 270 : k === "low" ? W - q.x < 130 : q.x > W * 0.62) ? "1" : "0";
        }
      });
      // the clearance between the low and the steel, drawn as a dimension
      const g = gap.current;
      if (g) {
        const a = at.low;
        const b = pointAt(set, "steel", i, p);
        const o = a && b && b.y - a.y > 26 && b.y < H - 8 ? show.low : 0;
        g.style.opacity = o.toFixed(3);
        g.style.visibility = o < 0.01 ? "hidden" : "visible";
        if (a && b && o > 0) {
          // (drawn beside the pin, not on it)
          g.style.transform = `translate3d(${(a.x - 16).toFixed(1)}px, ${a.y.toFixed(1)}px, 0)`;
          g.style.height = `${(b.y - a.y).toFixed(1)}px`;
        }
      }
    };

    const paint = () => {
      const i = frameAt(set, shown);
      const k = nearest(images, i);
      const p = place(set, W, H, shown, reduce);
      if (k !== null) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = GROUND;
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(images[k]!, p.x, p.y, set.w * p.scale, set.h * p.scale);
        if (drawn < 0 && still.current) still.current.style.visibility = "hidden";
        drawn = k;
      }
      // (the numbers follow the frame that is actually on screen, which may be a neighbour of the one wanted)
      lay(shown, k ?? i, p);
    };

    const tick = () => {
      raf = 0;
      target = reduce ? 1 : filmProgress(scrolled());
      const d = target - shown;
      shown = Math.abs(d) < 0.0012 ? target : shown + d * 0.2;
      paint();
      if (shown !== target) raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (!raf && alive) raf = requestAnimationFrame(tick);
    };

    /** fetch the frames in order, a few at a time */
    const fetchFrames = () => {
      const mine = ++token;
      // (under reduced motion only the last frame is ever shown: fetch that one and nothing else)
      const order = reduce ? [set.frames - 1] : loadOrder(set);
      let next = 0;
      const pump = () => {
        if (!alive || mine !== token) return;
        const i = order[next++];
        if (i === undefined) return;
        if (images[i]) return pump();
        const im = new Image();
        im.decoding = "async";
        im.onload = im.onerror = () => {
          if (!alive || mine !== token) return;
          if (im.naturalWidth) {
            images[i] = im;
            const want = frameAt(set, shown);
            // draw if this is the frame wanted, or nearer to it than what is on the canvas
            if (drawn < 0 || Math.abs(i - want) < Math.abs(drawn - want) || i === want) kick();
          }
          pump();
        };
        im.src = srcOf(set, i);
      };
      for (let k = 0; k < 6; k += 1) pump();
    };

    const onResize = () => {
      const next = narrow.matches ? MOBILE : DESKTOP;
      if (next !== set) {
        set = next;
        images = [];
        fetchFrames();
      }
      size();
      kick();
    };

    size();
    lay(shown, frameAt(set, shown), place(set, W, H, shown, reduce));
    // (the film is below the first screen: its frames are fetched once it is within two screens of the viewport)
    let started = false;
    const near = new IntersectionObserver(
      (es) => {
        if (started || !es.some((e) => e.isIntersecting)) return;
        started = true;
        near.disconnect();
        fetchFrames();
      },
      { rootMargin: "200% 0px" },
    );
    near.observe(el.track);
    window.addEventListener("scroll", kick, { passive: true });
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(el.stage);
    kick();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      near.disconnect();
      window.removeEventListener("scroll", kick);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const first = { d: srcOf(DESKTOP, 0), m: srcOf(MOBILE, 0) };
  const last = { d: srcOf(DESKTOP, DESKTOP.frames - 1), m: srcOf(MOBILE, MOBILE.frames - 1) };
  const beat = (k: number) => (n: HTMLDivElement | null) => {
    beats.current[k] = n;
  };
  const side = "max(var(--frame-edge),(100% - var(--frame)) / 2)";

  return (
    <section aria-label="The evening of 10 October 2025" data-ground="night" className="band relative" style={{ background: GROUND, ["--bg" as string]: GROUND }}>
      <div ref={track} className="hero-track relative">
        <div ref={stage} className="sticky top-0 h-[100svh] overflow-clip">
          {/* the film's first frame, for first paint; the canvas draws over it at the same place */}
          <picture ref={still}>
            <source media="(prefers-reduced-motion: reduce) and (max-width: 767px)" srcSet={last.m} />
            <source media="(prefers-reduced-motion: reduce)" srcSet={last.d} />
            <source media="(max-width: 767px)" srcSet={first.m} />
            {/* eslint-disable-next-line @next/next/no-img-element -- one art-directed frame of a film; the canvas replaces it */}
            <img src={first.d} alt="" loading="lazy" decoding="async" className="hero-still" />
          </picture>
          <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
          {/* what the film shows, for anyone who cannot see it */}
          <p className="sr-only">
            A film of SOL&rsquo;s price on 10 October 2025 between 20:00 and 22:00 UTC, drawn as eight machined 15-minute candles standing on pins. A glass blade marks {c.bare}, where a 10x long opened at {c.entry} is liquidated without
            protection. At {c.liquidatedAt} UTC a candle&rsquo;s wick dips to {c.wickLow}, under the glass, though the candle closes at {c.wickClose}. The fall then continues to a low of {c.low} at {c.lowAt} UTC. The steel base marks{" "}
            {c.covered}, where the same long with protection would be liquidated: the low stops {c.gap} above it.
          </p>
          {/* the ground under the captions, so a frame never sits behind their words */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[34%] bg-[linear-gradient(180deg,var(--bg)_0%,rgb(15_15_15/0.86)_46%,rgb(15_15_15/0)_100%)] md:h-[30%] md:w-[58%] md:bg-[linear-gradient(180deg,var(--bg)_0%,rgb(15_15_15/0.8)_50%,rgb(15_15_15/0)_100%)]" />
          {/* the frame's sides run through the film too */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-rule" style={{ left: side }} />
          <div aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-rule" style={{ right: side }} />

          {/* the numbers, on the object. The film itself carries no text. */}
          <div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden>
            <Mark put={(n) => (marks.current.glass = n)} value={c.bare} label="Liquidation without protection" short="No protection" />
            <Mark put={(n) => (marks.current.glassEnd = n)} value={c.bare} label="Liquidation without protection" short="No protection" />
            <Mark put={(n) => (marks.current.wick = n)} value={c.wickLow} label={`The wick, ${c.liquidatedAt} UTC`} short={`The wick, ${c.liquidatedAt}`} below far />
            <Mark put={(n) => (marks.current.low = n)} value={c.low} label={`The low, ${c.lowAt} UTC`} short="The low" level />
            <Mark put={(n) => (marks.current.base = n)} value={c.covered} label="Liquidation with protection" short="With protection" below />
            <div ref={gap} className="absolute left-0 top-0 w-px bg-fg/70" style={{ opacity: 0, visibility: "hidden" }}>
              <span className="absolute -left-[5px] top-0 h-px w-[11px] bg-fg/70" />
              <span className="absolute -left-[5px] bottom-0 h-px w-[11px] bg-fg/70" />
              <span className="tabular absolute right-3 top-1/2 -translate-y-1/2 whitespace-nowrap font-mono text-[12px] text-fg max-md:text-[10.5px]">{c.gap} clear</span>
            </div>
          </div>

          {/* the words, one block per beat, at the frame's inner edge */}
          <div className="pointer-events-none absolute inset-0 z-10">
            <Beat put={beat(0)} label="10 Oct 2025 · 20:00 UTC">
              A 10x long on SOL, opened at {c.entry}. The glass is where it ends without protection: {c.bare}.
            </Beat>
            <Beat put={beat(1)} label={`${c.liquidatedAt} UTC`}>
              A wick dips to {c.wickLow} for a moment. The long is liquidated. The candle closes at {c.wickClose}.
            </Beat>
            <Beat put={beat(2)} label="21:00 UTC">
              Then the real fall. It goes through the liquidation price and keeps going, down to {c.low}.
            </Beat>
            <Beat put={beat(3)} label="With protection">
              The same long, protected, is liquidated at {c.covered}. The low was {c.low}: {c.gap} above it.
              <span className="mt-3 block font-mono text-[12px] leading-relaxed text-fg-2">
                {c.contracts} contracts of “SOL below {c.strike}”, {c.cost} in all.
              </span>
            </Beat>
            <Beat put={beat(4)} label="10 Oct 2025 · 20:00–22:00 UTC">
              Every candle is the real tape. The glass is where the unprotected long ends. The steel is where the protected one would.
            </Beat>
            <span ref={hint} className="label absolute bottom-[clamp(24px,5vh,56px)] text-fg-3 max-md:hidden" style={{ opacity: 0, left: `calc(${side} + var(--frame-pad))` }}>
              Scroll to play the evening
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** a caption for one beat of the film: top left, at the frame's inner edge, where the picture is empty */
function Beat({ put, label, children }: { put: (n: HTMLDivElement | null) => void; label: string; children: React.ReactNode }) {
  return (
    <div
      ref={put}
      className="absolute top-[clamp(28px,6vh,72px)] max-w-[34ch] pr-4 max-md:top-6"
      style={{ opacity: 0, visibility: "hidden", left: "calc(max(var(--frame-edge),(100% - var(--frame)) / 2) + var(--frame-pad))" }}
    >
      <Label>{label}</Label>
      <p className="mt-4 text-[clamp(1.25rem,0.9rem+1.1vw,1.9rem)] font-medium leading-[1.14] tracking-[-0.03em] text-fg max-md:mt-3">{children}</p>
    </div>
  );
}

/** a number on the object: a small square on the point, the figure, and what it is in the mono voice. The words sit
 *  above the point, below it (far: clear of the blade it is under), or level with it. */
function Mark({ put, value, label, short, below = false, far = false, level = false }: { put: (n: HTMLDivElement | null) => void; value: string; label: string; short: string; below?: boolean; far?: boolean; level?: boolean }) {
  const where = level ? "top-0 -translate-y-1/2" : below ? (far ? "top-12" : "top-3") : "bottom-3";
  return (
    <div ref={put} className="mark group absolute left-0 top-0" style={{ opacity: 0, visibility: "hidden" }}>
      <span className="absolute left-0 top-0 size-[5px] -translate-x-1/2 -translate-y-1/2 bg-fg" />
      <div className={`absolute whitespace-nowrap ${where} left-3 group-data-[flip=1]:left-auto group-data-[flip=1]:right-3 group-data-[flip=1]:text-right`}>
        <span className="tabular block text-[15px] font-medium leading-none tracking-[-0.01em] text-fg max-md:text-[13px]">{value}</span>
        {/* (on a narrower screen the object is smaller: the caption is a word or two, and the beat's sentence says the rest) */}
        <span className="label mt-1.5 hidden text-fg-2 min-[1400px]:block">{label}</span>
        <span className="label mt-1 block text-fg-2 max-md:text-[9.5px] min-[1400px]:hidden">{short}</span>
      </div>
    </div>
  );
}
