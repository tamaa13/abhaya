// The 10 Oct 2025 SOL tape as the landing draws it (loader, hero captions), cut down from the evidence
// (lib/evidence/oct10): one-minute candles for 19:50-22:30 UTC and the two liquidation levels of the long opened at
// 20:00 UTC. Computed once, on the server.

import { SOURCE, type Night } from "@/lib/evidence/oct10";
import { swings } from "@/lib/evidence/swings";

export type LandingTape = {
  /** [x 0..1, open, high, low, close] per minute */
  candles: [number, number, number, number, number][];
  /** the line in swings: [x 0..1, price] points per swing, and whether the price rose over it */
  swings: { points: [number, number][]; up: boolean }[];
  entry: number;
  bare: number;
  covered: number;
  /** the protected long was still open at the end of the tape */
  held: boolean;
  low: number;
  lo: number;
  hi: number;
  source: string;
};

export function landingTape(n: Night): LandingTape {
  const from = Date.UTC(2025, 9, 10, 19, 50);
  const to = Date.UTC(2025, 9, 10, 22, 30);
  const bars = n.bars.filter((b) => b.t >= from && b.t <= to);
  const lowBar = bars.reduce((a, b) => (b.low < a.low ? b : a));
  // one point per minute: its close, and for the minute of the low, the low itself (as the hero's block is cut)
  const line: [number, number][] = bars.map((b) => [(b.t - from) / (to - from), b === lowBar ? b.low : b.close]);
  const parts = swings(line.map((p) => p[1])).map((s) => ({ points: line.slice(s.from, s.to + 1), up: s.up }));
  const bare = n.quote.without.liquidation!;
  const covered = n.protection.liquidation ?? lowBar.low * 0.9;
  return {
    candles: bars.map((b) => [(b.t - from) / (to - from), b.open, b.high, b.low, b.close]),
    swings: parts,
    entry: n.price,
    bare,
    covered,
    held: !n.covered.liquidated,
    low: lowBar.low,
    lo: Math.min(covered, lowBar.low) - 3,
    hi: Math.max(...bars.map((b) => b.high)) + 2,
    source: SOURCE,
  };
}
