/**
 * Replay player: turns a 1-minute fixture into a price path on a replay clock. Pure.
 *
 * Path modes:
 *   'close' one point per bar: the close, at bar end. Exactly the source data.
 *   'ohlc'  four points per bar, 15 s apart: O, then H and L, then C. The real
 *           intra-minute order is not in the source, so it is ASSUMED: O→H→L→C for down
 *           bars and O→L→H→C for up bars. This shows wicks inside a minute. Disclosed in
 *           bots/README.md.
 */
import type { Asset } from '@abhaya/shared';
import { niceStep } from '@abhaya/shared';

export type PathMode = 'close' | 'ohlc';

export interface PathPoint {
  /** Replay (historical) unix seconds. */
  t: number;
  price: number;
}

export interface ReplayFixture {
  source: string;
  provider: string;
  resolutionSeconds: number;
  assets: Partial<Record<Asset, { candles: Array<[number, number, number, number, number]> }>>;
}

export function buildPath(candles: ReadonlyArray<readonly [number, number, number, number, number]>, mode: PathMode): PathPoint[] {
  const out: PathPoint[] = [];
  for (const [t, o, h, l, c] of candles) {
    if (mode === 'close') {
      out.push({ t: t + 59, price: c });
      continue;
    }
    const [mid1, mid2] = c < o ? [h, l] : [l, h];
    out.push({ t, price: o }, { t: t + 15, price: mid1 }, { t: t + 30, price: mid2 }, { t: t + 45, price: c });
  }
  return out;
}

/** Last path point at or before t (step function: never interpolates prices). */
export function priceAt(path: readonly PathPoint[], t: number): PathPoint | null {
  let lo = 0;
  let hi = path.length - 1;
  if (hi < 0 || path[0]!.t > t) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path[mid]!.t <= t) lo = mid;
    else hi = mid - 1;
  }
  return path[lo]!;
}

export interface ReplayClockConfig {
  /** Replay start/end, historical unix seconds. */
  start: number;
  end: number;
  /** Replay seconds per wall second. */
  speed: number;
  loop: boolean;
}

/** Default demo window: 10 Oct 2025 20:30–22:30 UTC (covers the 21:00–21:45 cascade). */
export const DEFAULT_REPLAY: ReplayClockConfig = {
  start: Date.UTC(2025, 9, 10, 20, 30) / 1000,
  end: Date.UTC(2025, 9, 10, 22, 30) / 1000,
  speed: 10,
  loop: false,
};

/** Replay time for a wall-clock instant; null once a non-looping replay has finished. */
export function replayTime(cfg: ReplayClockConfig, wallStartMs: number, wallNowMs: number): number | null {
  const elapsed = (Math.max(0, wallNowMs - wallStartMs) / 1000) * cfg.speed;
  const span = cfg.end - cfg.start;
  if (!cfg.loop && elapsed > span) return null;
  return cfg.start + (cfg.loop ? elapsed % span : elapsed);
}

/** Replay outcome expiries: every `every` replay seconds after start, up to end. */
export function replayExpiries(cfg: ReplayClockConfig, every = 1800): number[] {
  const out: number[] = [];
  for (let t = cfg.start + every; t <= cfg.end; t += every) out.push(t);
  return out;
}

/** Expiries crossed when the replay clock moves from lastT (exclusive) to t (inclusive). */
export function expiriesCrossed(expiries: readonly number[], lastT: number, t: number): number[] {
  return expiries.filter((e) => e > lastT && e <= t).sort((a, b) => a - b);
}

/**
 * Replay protection strikes: fixed % offsets from spot at replay start, rounded to a nice
 * unit (~0.5% of spot), so the ladder spans typical 10x–20x liquidation distances.
 * Default −10%, −7.5%, −5%, −2.5%, 0%: all "below K" (protection for longs).
 */
export const DEFAULT_REPLAY_STRIKE_PCTS = [-0.1, -0.075, -0.05, -0.025, 0] as const;

export function replayStrikes(spot: number, pcts: readonly number[] = DEFAULT_REPLAY_STRIKE_PCTS): number[] {
  const unit = niceStep(spot * 0.005);
  const ks = pcts.map((p) => Number((Math.round((spot * (1 + p)) / unit) * unit).toPrecision(12)));
  return [...new Set(ks)].sort((a, b) => a - b);
}
