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
  /** the tape's first and last minute (ms): x runs 0..1 between them */
  from: number;
  to: number;
  source: string;
  /** what the hero's film says in words, from the same evidence */
  film: {
    /** the 15-minute candle that first reaches the unprotected liquidation price: its low, its close, and the minute the bare long is liquidated */
    wickLow: number;
    wickClose: number;
    liquidatedAt: number | null;
    /** the minute of the night's low */
    lowAt: number;
    /** how far the low stayed above the protected liquidation price */
    gap: number;
    /** the protection held: contracts, strike, what it cost in all */
    contracts: number;
    strike: number;
    cost: number;
  };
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
  // the film's candles are 15 minutes long from 20:00 UTC: the first whose low is under the bare liquidation price
  const start = Date.UTC(2025, 9, 10, 20, 0);
  const quarter = (k: number) => n.bars.filter((x) => x.t >= start + k * 900_000 && x.t < start + (k + 1) * 900_000);
  const first = [0, 1, 2, 3, 4, 5, 6, 7].map(quarter).find((c) => c.length > 0 && Math.min(...c.map((x) => x.low)) < bare) ?? quarter(3);
  return {
    film: {
      wickLow: Math.min(...first.map((x) => x.low)),
      wickClose: first[first.length - 1].close,
      liquidatedAt: n.bare.liquidated ? n.bars[n.bare.liquidated.i].t : null,
      lowAt: n.bars[n.low.i].t,
      gap: lowBar.low - covered,
      contracts: n.protection.contracts,
      strike: n.protection.market.strike,
      cost: n.protection.cost,
    },
    candles: bars.map((b) => [(b.t - from) / (to - from), b.open, b.high, b.low, b.close]),
    swings: parts,
    entry: n.price,
    bare,
    covered,
    held: !n.covered.liquidated,
    low: lowBar.low,
    lo: Math.min(covered, lowBar.low) - 3,
    hi: Math.max(...bars.map((b) => b.high)) + 2,
    from,
    to,
    source: SOURCE,
  };
}
