import { FilmSection, type FilmCopy } from "@/components/landing/FilmSection";
import { Hero } from "@/components/landing/Hero";
import { Sections } from "@/components/landing/Sections";
import { landingTape, type LandingTape } from "@/components/landing/tape";
import { night } from "@/lib/evidence/oct10";
import { price, usd } from "@/lib/format";

/** what the film says in words: every figure from the tape */
function filmCopy(tape: LandingTape): FilmCopy {
  const f = tape.film;
  const hm = (ms: number | null) => (ms === null ? "" : new Date(ms).toISOString().slice(11, 16));
  return {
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
  };
}

export default function Home() {
  // (computed at build: the 10 Oct 2025 evidence never changes at run time)
  const n = night("SOL");
  const tape = landingTape(n);
  return (
    <main>
      <Hero tape={tape} />
      <FilmSection c={filmCopy(tape)} />
      <Sections n={n} />
    </main>
  );
}
