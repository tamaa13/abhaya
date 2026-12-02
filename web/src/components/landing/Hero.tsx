import { price, usd } from "@/lib/format";
import { HeroFilm } from "./HeroFilm";
import type { LandingTape } from "./tape";

/** The landing's first screen: the claim, and the film of the evening it is about. Every figure comes from the tape. */
export function Hero({ tape }: { tape: LandingTape }) {
  const f = tape.film;
  const hm = (ms: number | null) => (ms === null ? "" : new Date(ms).toISOString().slice(11, 16));
  return (
    <HeroFilm
      c={{
        entry: price("SOL", tape.entry),
        bare: price("SOL", tape.bare),
        covered: price("SOL", tape.covered),
        low: price("SOL", tape.low),
        gap: price("SOL", f.gap),
        wickLow: price("SOL", f.wickLow),
        wickClose: price("SOL", f.wickClose),
        liquidatedAt: hm(f.liquidatedAt),
        lowAt: hm(f.lowAt),
        contracts: f.contracts,
        strike: price("SOL", f.strike).replace(/\.00$/, ""),
        cost: usd(f.cost, true),
      }}
    />
  );
}
