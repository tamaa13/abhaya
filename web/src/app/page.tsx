import { Hero } from "@/components/landing/Hero";
import { Loader } from "@/components/landing/Loader";
import { Sections } from "@/components/landing/Sections";
import { landingTape } from "@/components/landing/tape";

export default function Home() {
  const tape = landingTape();
  return (
    <main>
      <Loader tape={tape} />
      <Hero tape={tape} />
      <Sections tape={tape} />
    </main>
  );
}
