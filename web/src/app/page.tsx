import { Hero } from "@/components/landing/Hero";
import { Loader } from "@/components/landing/Loader";
import { Sections } from "@/components/landing/Sections";
import { landingTape } from "@/components/landing/tape";
import { night } from "@/lib/evidence/oct10";

export default function Home() {
  // (computed at build: the 10 Oct 2025 evidence never changes at run time)
  const n = night("SOL");
  const tape = landingTape(n);
  return (
    <main>
      <Loader tape={tape} />
      <Hero tape={tape} />
      <Sections n={n} />
    </main>
  );
}
