// The hero's film: which frame a scroll position shows, where a frame sits on the stage, and where the things the page
// labels are in each frame. Pure, so it can be tested; the player is HeroFilm.tsx.
//
// The film is rendered by assets/blender/candles.py: the evening of 10 Oct 2025 as machined 15-minute candles. Its
// progress s runs 0..1 (frame = round(s * (frames - 1))):
//   0.00-0.12  the three quiet candles are lowered onto their pins
//   0.12-0.36  the 20:45 candle comes down; at 0.36 its wick is at the glass (20:59)
//   0.38-0.66  the fall goes through the glass to the night's low
//   0.66-0.78  the low is held above the steel
//   0.78-1.00  the rebound, and the whole row
// The page rests on 0.36. Everything before it plays once, by itself, after the first-visit loader; scroll drives the
// rest. The numbers in the picture are HTML laid over it at positions exported from the same camera
// (content/hero-film.json, written by candles.py --shot track).

import track from "@/content/hero-film.json";

export type Point = [number, number] | null;
export type PointKey = "glass" | "glassEnd" | "wick" | "low" | "steel" | "base";
export type FilmSet = { key: "d" | "m"; frames: number; w: number; h: number; points: Record<PointKey, Point[]> };

export const DESKTOP: FilmSet = { key: "d", ...(track.desktop as Omit<FilmSet, "key">) };
export const MOBILE: FilmSet = { key: "m", ...(track.mobile as Omit<FilmSet, "key">) };

/** the film progress the hero rests on at the top of the page: the wick at the glass */
export const REST = 0.36;
/** how long the part before REST takes when it plays by itself after the loader */
export const INTRO_MS = 2400;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const frameAt = (set: FilmSet, s: number) => Math.round(clamp01(s) * (set.frames - 1));
export const srcOf = (set: FilmSet, i: number) => `/hero/film/${set.key}/${String(i).padStart(3, "0")}.webp`;
/** scroll progress over the hero's track (0 at the top, 1 when it lets go) -> film progress */
export const filmProgress = (scroll: number) => REST + (1 - REST) * clamp01(scroll);

const smooth = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
/** piecewise, eased between keys [progress, value] */
export function along(keys: readonly (readonly [number, number])[], s: number): number {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    const [s1, v1] = keys[i];
    const [s0, v0] = keys[i - 1];
    if (s <= s1) return v0 + (v1 - v0) * smooth((s - s0) / (s1 - s0));
  }
  return keys[keys.length - 1][1];
}

/** how far right of centre the picture sits, as a share of the stage's width: it makes room for the headline at the
 *  start and comes back to the middle as the camera pulls out to the whole object */
const SHIFT = [
  [REST, 0.24],
  [0.56, 0.09],
  [0.74, 0.05],
  [1, 0],
] as const;

/** where the last frame sits when it is shown as a still (reduced motion): the same numbers are in globals.css (.hero-still) */
const STILL = { scale: 0.8, shift: 0.18 } as const;

export type Placement = { x: number; y: number; scale: number };

/**
 * Where a frame is drawn on a stage of W x H CSS pixels at film progress s.
 *   wide (desktop set): the frame fills the stage's height, but never so large that the whole object (0.70 of the
 *     frame's width at most) would not fit across; centred, moved right by SHIFT.
 *   tall (phone set): the frame fills the stage's width and sits low, leaving the top for the words.
 */
export function place(set: FilmSet, W: number, H: number, s: number, still = false): Placement {
  if (set.key === "m") {
    const scale = Math.min(W / set.w, (H * 0.74) / set.h);
    return { x: (W - set.w * scale) / 2, y: H - set.h * scale - H * 0.02, scale };
  }
  const fit = Math.min(H / set.h, W / (0.7 * set.w));
  // still (reduced motion): the last frame, the whole object, a little smaller and to the right of the headline
  if (still) return { x: (W - set.w * fit * STILL.scale) / 2 + STILL.shift * W, y: (H - set.h * fit * STILL.scale) / 2, scale: fit * STILL.scale };
  return { x: (W - set.w * fit) / 2 + along(SHIFT, s) * W, y: (H - set.h * fit) / 2, scale: fit };
}

/** a tracked point of frame i, in stage pixels (null when the thing is not in the film yet) */
export function pointAt(set: FilmSet, key: PointKey, i: number, p: Placement): { x: number; y: number } | null {
  const q = set.points[key][Math.min(set.frames - 1, Math.max(0, i))];
  return q ? { x: p.x + q[0] * set.w * p.scale, y: p.y + q[1] * set.h * p.scale } : null;
}

/** 0..1: fully shown between `from` and `to`, fading over `fade` on each side */
export const windowed = (s: number, from: number, to: number, fade = 0.035) => clamp01((s - from) / fade) * clamp01((to - s) / fade);

/**
 * The order frames are fetched in: the one the page rests on first (the only one first paint needs), then every 4th
 * frame of what scroll can reach, then (on a first visit) every 4th of the part that plays by itself, then the rest.
 */
export function loadOrder(set: FilmSet, intro: boolean): number[] {
  const rest = frameAt(set, REST);
  const last = set.frames - 1;
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (i: number) => {
    if (i >= 0 && i <= last && !seen.has(i)) {
      seen.add(i);
      out.push(i);
    }
  };
  add(rest);
  for (let i = rest; i <= last; i += 4) add(i);
  add(last);
  if (intro) for (let i = 0; i < rest; i += 4) add(i);
  for (let i = rest; i <= last; i += 1) add(i);
  for (let i = rest - 1; i >= 0; i -= 1) add(i);
  return out;
}

/** the loaded frame nearest to i (so a frame not fetched yet shows its neighbour, never a blank) */
export function nearest(loaded: readonly unknown[], i: number): number | null {
  for (let d = 0; d < loaded.length; d += 1) {
    if (loaded[i - d]) return i - d;
    if (loaded[i + d]) return i + d;
  }
  return null;
}
