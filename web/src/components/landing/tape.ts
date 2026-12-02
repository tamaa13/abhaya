// The 10 Oct 2025 SOL tape as the landing draws it (loader and figures): one-minute closes plus the night's low, and
// the two liquidation levels of a 10x long opened at 20:00 UTC, from the engine mirror. Computed once, on the server.

import tape from "@/content/replay-2025-10-10.json";
import { run } from "@/lib/replay/sim";

export type LandingTape = {
  /** [x 0..1, price] */
  points: [number, number][];
  entry: number;
  bare: number;
  covered: number;
  low: number;
  lo: number;
  hi: number;
  source: string;
};

export function landingTape(): LandingTape {
  const sim = run("SOL");
  const from = Date.UTC(2025, 9, 10, 19, 50);
  const to = Date.UTC(2025, 9, 10, 22, 30);
  const bars = sim.bars.filter((b) => b.t >= from && b.t <= to);
  const lowBar = bars.reduce((a, b) => (b.low < a.low ? b : a));
  const points: [number, number][] = [];
  for (const b of bars) {
    const x = (b.t - from) / (to - from);
    if (b === lowBar) points.push([x - 0.5 / bars.length, b.low]);
    points.push([x, b.close]);
  }
  return {
    points,
    entry: sim.entry,
    bare: sim.bare.liquidation!,
    covered: sim.covered.liquidation!,
    low: lowBar.low,
    lo: Math.min(sim.covered.liquidation!, lowBar.low) - 3,
    hi: Math.max(...bars.map((b) => b.high)) + 2,
    source: tape.source,
  };
}
