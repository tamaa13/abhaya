import Link from "next/link";
import { Arrow, Label, Rule } from "@/components/ui";
import { pct, price, usd } from "@/lib/format";
import { NOTIONAL, run } from "@/lib/replay/sim";
import type { LandingTape } from "./tape";

const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** Everything under the hero: the problem in numbers, the product in two ideas, the same order priced twice, the replay. */
export function Sections({ tape }: { tape: LandingTape }) {
  const sim = run("SOL");
  const liqAt = sim.bare.liquidated ? utc(sim.bars[sim.bare.liquidated.i].t) : "—";
  const lowAt = utc(sim.bars[sim.low.i].t);
  const drop = (sim.low.price - sim.entry) / sim.entry;
  const y = (p: number) => 100 - ((p - tape.lo) / (tape.hi - tape.lo)) * 100;
  const d = tape.points.map(([x, p], i) => `${i ? "L" : "M"}${(x * 100).toFixed(2)},${y(p).toFixed(2)}`).join("");

  return (
    <div data-ground="paper">
      {/* the problem */}
      <section className="wrap section-y">
        <Label>10–11 October 2025</Label>
        <div className="mt-6 grid gap-x-[clamp(32px,6vw,96px)] gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div>
            <p className="text-[clamp(5rem,2rem+15vw,17rem)] font-bold leading-[0.8] tracking-[-0.065em] text-fg">$19B</p>
            <p className="mt-8 max-w-[26ch] text-title font-medium text-fg">liquidated in 24 hours. The largest liquidation event crypto has recorded.</p>
          </div>
          <dl className="self-end border-t border-rule-strong">
            <Fact k={`SOL, 20:00 to ${lowAt} UTC`} v={pct(drop)}>
              From {price("SOL", sim.entry)} to {price("SOL", sim.low.price)}, then most of the way back within the hour.
            </Fact>
            <Fact k={`A ${sim.leverage}x long opened at 20:00`} v={`Gone at ${liqAt}`}>
              Liquidated at {price("SOL", sim.bare.liquidation!)}. The price was back above that level {minutesBack(sim)} minutes later. The position was not.
            </Fact>
            <Fact k="The same long, with protection" v="Still open">
              Its liquidation price was {price("SOL", sim.covered.liquidation!)}. The low was {price("SOL", sim.low.price)}.
            </Fact>
          </dl>
        </div>
        <p className="mt-10 max-w-[90ch] font-mono text-[11px] leading-relaxed text-fg-3">
          $19B: total liquidations across crypto derivatives, as reported by CoinGlass. Prices: {tape.source}. Liquidation levels: this app&rsquo;s margin engine preview, not on-chain transactions.
        </p>
      </section>

      {/* the product: two ideas */}
      <section className="wrap pb-[var(--section-y)]">
        <Rule strong />
        <h2 className="mt-10 max-w-[15ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">A perp, and protection, in one account.</h2>
        <div className="mt-12 grid gap-x-[clamp(32px,6vw,96px)] gap-y-10 md:grid-cols-2">
          <Idea title="The perp">Long or short SOL and BTC against USDC, on an order book that lives on Solana. Up to 10x on SOL and 20x on BTC on its own.</Idea>
          <Idea title="The protection">
            A contract that pays out if the price is past a level you choose when its term ends. It sits in the same margin account as the perp, so the engine counts it: you post less margin, and your liquidation price moves away.
          </Idea>
        </div>

        {/* the same order, priced twice */}
        <div className="mt-16 border-t border-rule-strong">
          <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] items-end gap-x-4 border-b border-rule py-3">
            <Label>
              {sim.leverage}x SOL long, {usd(NOTIONAL)}, 10 Oct 2025 20:00 UTC
            </Label>
            <Label>Without</Label>
            <Label className="text-fg">With protection</Label>
          </div>
          <Line k="Minimum margin" a={usd(sim.minMargin.bare, true)} b={usd(sim.minMargin.covered, true)} />
          <Line k="Liquidation price" a={price("SOL", sim.bare.liquidation!)} b={price("SOL", sim.covered.liquidation!)} />
          <Line k="Room before liquidation" a={pct((sim.entry - sim.bare.liquidation!) / sim.entry)} b={pct((sim.entry - sim.covered.liquidation!) / sim.entry)} />
          <Line k="Cost of one day of protection" a="—" b={`${usd(sim.cost, true)} (${pct(sim.cost / NOTIONAL, 2)})`} />
          <Line k="After that night" a={`Liquidated ${liqAt} UTC`} b="Open" />
        </div>
        <p className="mt-5 max-w-[70ch] text-[14px] leading-snug text-fg-2">
          Protection moves liquidation away. It does not remove it: a deeper or longer fall can still reach the lower line, and the protection has a cost every day you hold it.
        </p>
      </section>

      {/* the replay */}
      <section data-ground="night" className="grain relative">
        <div className="wrap section-y">
          <Label>Replay · not live</Label>
          <div className="mt-6 grid items-end gap-x-[clamp(32px,6vw,96px)] gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <div>
              <h2 className="max-w-[11ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">Watch that night again.</h2>
              <p className="mt-6 max-w-[40ch] text-[15px] leading-snug text-fg-2">Real one-minute prices from 10 October 2025. The same position, run twice, side by side.</p>
              <Link href="/replay" className="group mt-8 inline-flex h-13 items-center gap-10 bg-fg px-5 text-[15px] font-medium text-bg transition-colors duration-200 ease-out hover:bg-fg/85">
                Watch the replay <Arrow className="nudge inline-block size-[11px]" />
              </Link>
            </div>
            <div className="relative h-[clamp(220px,30vw,380px)]">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label="SOL price on 10 Oct 2025 with both liquidation levels">
                <line x1="0" x2="100" y1={y(tape.bare)} y2={y(tape.bare)} stroke="var(--fg)" strokeOpacity="0.5" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
                <line x1="0" x2="100" y1={y(tape.covered)} y2={y(tape.covered)} stroke="var(--fg)" vectorEffect="non-scaling-stroke" />
                <path d={d} fill="none" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
              <span className="label absolute left-0 -translate-y-[calc(100%+6px)] text-fg-2" style={{ top: `${y(tape.bare)}%` }}>
                Liq. without · {price("SOL", tape.bare)}
              </span>
              <span className="label absolute left-0 translate-y-[6px] text-fg" style={{ top: `${y(tape.covered)}%` }}>
                Liq. with protection · {price("SOL", tape.covered)}
              </span>
            </div>
          </div>
        </div>
        <footer className="wrap flex flex-wrap items-baseline justify-between gap-x-10 gap-y-3 border-t border-rule py-6">
          <span className="text-[14px] text-fg-2">Abhaya runs on Solana devnet with test USDC. Nothing here is real money.</span>
          <Link href="/trade/sol" className="group ulink inline-flex items-center gap-2 text-[14px] text-fg">
            Open the app <Arrow className="nudge inline-block size-[10px]" />
          </Link>
        </footer>
      </section>
    </div>
  );
}

function minutesBack(sim: ReturnType<typeof run>): number {
  const liq = sim.bare.liquidated!;
  for (let i = liq.i + 1; i < sim.bars.length; i++) if (sim.bars[i].close > sim.bare.liquidation! && i > sim.low.i) return Math.round((sim.bars[i].t - sim.bars[liq.i].t) / 60000);
  return 0;
}

function Fact({ k, v, children }: { k: string; v: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-1 border-b border-rule py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div>
        <dt className="label text-fg-2">{k}</dt>
        <dd className="tabular mt-2 text-[clamp(1.75rem,1.2rem+1.6vw,2.5rem)] font-bold leading-none tracking-[-0.04em] text-fg">{v}</dd>
      </div>
      <p className="self-end text-[14px] leading-snug text-fg-2">{children}</p>
    </div>
  );
}

function Idea({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-rule pt-5">
      <h3 className="text-title font-medium text-fg">{title}</h3>
      <p className="mt-3 max-w-[48ch] text-body text-fg-2">{children}</p>
    </div>
  );
}

function Line({ k, a, b }: { k: string; a: string; b: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-x-4 border-b border-rule py-4">
      <span className="text-[15px] text-fg-2">{k}</span>
      <span className="tabular text-[clamp(1.1rem,0.9rem+0.8vw,1.6rem)] font-medium leading-none tracking-[-0.03em] text-fg-3">{a}</span>
      <span className="tabular text-[clamp(1.1rem,0.9rem+0.8vw,1.6rem)] font-medium leading-none tracking-[-0.03em] text-fg">{b}</span>
    </div>
  );
}
