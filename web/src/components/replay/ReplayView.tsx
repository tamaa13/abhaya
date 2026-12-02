"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Arrow, Button, Label, Rule, Segmented, Status } from "@/components/ui";
import { Odometer } from "@/components/ui/Odometer";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { pct, price as fmtPrice, usd } from "@/lib/format";
import { NOTIONAL, SOURCE, run, type Leg, type Run } from "@/lib/replay/sim";

const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);
/** tape minutes per second of playback */
const SPEEDS = [4, 12, 30] as const;

export function ReplayView() {
  const [asset, setAsset] = useState<Asset>("SOL");
  const sim = useMemo(() => run(asset), [asset]);
  const [i, setI] = useState(sim.open);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(12);
  const last = sim.bars.length - 1;

  useEffect(() => {
    setI(sim.open);
    setPlaying(false);
  }, [sim]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setI((v) => {
        if (v >= last) {
          setPlaying(false);
          return v;
        }
        return v + 1;
      });
    }, 1000 / speed);
    return () => clearInterval(t);
  }, [playing, speed, last]);

  const bar = sim.bars[i];
  const done = i >= last;
  const saved = sim.bare.liquidated && !sim.covered.liquidated && i >= sim.bare.liquidated.i;

  return (
    <div className="wrap pb-24 pt-8 lg:pt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
        <Status tone="idle">Replay · not live</Status>
        <Label>10 Oct 2025 · {utc(bar.t)} UTC</Label>
      </div>
      <div className="mt-4 grid items-end gap-x-[clamp(32px,4.5vw,72px)] gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <h1 className="max-w-[13ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">The night $19 billion was liquidated.</h1>
        <p className="max-w-[52ch] text-[15px] leading-snug text-fg-2">
          The same {sim.leverage}x {asset} long of {usd(NOTIONAL)}, opened at 20:00 UTC, run twice through that night&rsquo;s real prices: once without protection, once with one day of protection bought in the same order. Press play.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-rule-strong py-3">
        <Button onClick={() => (done ? (setI(sim.open), setPlaying(true)) : setPlaying((p) => !p))} className="h-11 min-w-[9.5rem]" arrow={!playing}>
          {done ? "Play again" : playing ? "Pause" : i > sim.open ? "Resume" : "Play the crash"}
        </Button>
        <div className="w-[160px]">
          <Segmented label="Market" value={asset} onChange={setAsset} options={[{ value: "SOL", label: "SOL" }, { value: "BTC", label: "BTC" }]} />
        </div>
        <div className="flex items-baseline gap-4">
          <Label>Speed</Label>
          {SPEEDS.map((s) => (
            <button key={s} type="button" onClick={() => setSpeed(s)} aria-pressed={speed === s} className={cx("nlink tabular font-mono text-[12px]", speed === s ? "text-fg" : "text-fg-2 hover:text-fg")} data-on={speed === s}>
              {s} min/s
            </button>
          ))}
        </div>
        <input
          type="range"
          aria-label="Position in the tape"
          className="lev min-w-[160px] flex-1 [--track:var(--rule-strong)]"
          min={sim.open}
          max={last}
          value={i}
          onChange={(e) => {
            setPlaying(false);
            setI(Number(e.target.value));
          }}
        />
      </div>

      <div className="mt-8 grid gap-x-[clamp(32px,4.5vw,72px)] gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="min-w-0">
          <div className="flex items-end justify-between gap-6">
            <span className="text-[clamp(3rem,1.4rem+5.6vw,6.5rem)] font-bold leading-[0.86] tracking-[-0.055em] text-fg">
              <Odometer value={fmtPrice(asset, bar.close)} still={playing} />
            </span>
            <span className="tabular pb-1 text-[15px] text-fg-2">{pct((bar.close - sim.entry) / sim.entry)} since 20:00</span>
          </div>
          <Rule strong className="mt-5" />
          <Tape sim={sim} i={i} />
        </section>

        <section className="min-w-0">
          <div className="grid grid-cols-2 gap-x-6">
            <Side title="Without protection" leg={sim.bare} sim={sim} i={i} still={playing} />
            <Side title="With protection" leg={sim.covered} sim={sim} i={i} still={playing} extra={`Cost ${usd(sim.cost, true)} for one day: pays ${usd(sim.contracts)} if ${asset} is below ${fmtPrice(asset, sim.strike)}.`} />
          </div>
          <div className="mt-8 min-h-[5.5rem] border-t border-rule-strong pt-4">
            {saved ? (
              <p className="enter text-[19px] font-medium leading-snug tracking-[-0.02em] text-fg">
                Protection saved the position at {utc(sim.bars[sim.bare.liquidated!.i].t)} UTC. Without it, it was liquidated at {fmtPrice(asset, sim.bare.liquidated!.price)}.
              </p>
            ) : sim.covered.liquidated && i >= sim.covered.liquidated.i ? (
              <p className="enter text-[19px] font-medium leading-snug tracking-[-0.02em] text-fg">
                Protection bought {Math.round((sim.bars[sim.covered.liquidated.i].t - sim.bars[sim.bare.liquidated?.i ?? sim.open].t) / 60000)} more minutes here, then this drop went past it too. It moves liquidation away; it does not remove it.
              </p>
            ) : (
              <p className="text-[15px] leading-snug text-fg-2">Both positions are open. Watch the upper line: that is where the unprotected one ends.</p>
            )}
          </div>
          {done && (
            <Link href={`/trade/${asset.toLowerCase()}`} className="group mt-6 inline-flex h-13 w-full items-center justify-between bg-fg px-5 text-[15px] font-medium text-bg transition-colors duration-200 hover:bg-fg/85">
              Open a protected position <Arrow className="nudge inline-block size-[11px]" />
            </Link>
          )}
        </section>
      </div>

      <p className="mt-14 max-w-[80ch] border-t border-rule pt-4 font-mono text-[11px] leading-relaxed text-fg-3">
        Prices: {SOURCE}. Margin and liquidation: the app&rsquo;s engine preview with its current parameters, not on-chain transactions. The $19 billion figure is the total liquidated across crypto derivatives in the 24 hours of 10–11 Oct 2025, as reported by CoinGlass.
      </p>
    </div>
  );
}

function Side({ title, leg, sim, i, extra, still }: { title: string; leg: Leg; sim: Run; i: number; extra?: string; still: boolean }) {
  const dead = leg.liquidated && i >= leg.liquidated.i;
  const eq = leg.equity[i];
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Label className="text-fg">{title}</Label>
      <Status tone={dead ? "bad" : "ok"}>{dead ? `Liquidated ${utc(sim.bars[leg.liquidated!.i].t)}` : "Open"}</Status>
      <div className="flex flex-col gap-1.5 border-t border-rule pt-3">
        <Label>Equity</Label>
        <span className={cx("tabular text-[clamp(1.75rem,1.2rem+1.6vw,2.5rem)] font-bold leading-none tracking-[-0.04em] transition-colors duration-500", dead ? "text-fg-3" : "text-fg")}>
          <Odometer value={usd(eq, true)} still={still} />
        </span>
        <span className="text-[13px] text-fg-2">from {usd(leg.margin, true)} margin</span>
      </div>
      <div className="flex flex-col gap-1 border-t border-rule pt-3">
        <Label>Liquidation at open</Label>
        <span className="tabular text-[17px] font-medium tracking-[-0.02em] text-fg">{leg.liquidation !== null ? fmtPrice(sim.asset, leg.liquidation) : "none"}</span>
      </div>
      {extra && <p className="text-[13px] leading-snug text-fg-2">{extra}</p>}
    </div>
  );
}

/** the tape so far, the part still to come as a ghost, and the two liquidation levels */
function Tape({ sim, i }: { sim: Run; i: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const H = 400;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const g = useMemo(() => {
    if (!w) return null;
    const padR = 128;
    const padT = 16;
    const padB = 28;
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of sim.bars) {
      lo = Math.min(lo, b.low);
      hi = Math.max(hi, b.high);
    }
    for (const l of [sim.bare.liquidation, sim.covered.liquidation]) if (l !== null) lo = Math.min(lo, l);
    const pad = (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;
    const n = sim.bars.length - 1;
    const x = (k: number) => (k / n) * (w - padR);
    const y = (p: number) => padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB);
    // each minute drawn through its low and close, so the wicks are the real ones
    const path = (to: number) => {
      let d = `M${x(0).toFixed(1)},${y(sim.bars[0].close).toFixed(1)}`;
      for (let k = 1; k <= to; k++) d += `L${(x(k) - 0.5 * (x(1) - x(0))).toFixed(1)},${y(sim.bars[k].low).toFixed(1)}L${x(k).toFixed(1)},${y(sim.bars[k].close).toFixed(1)}`;
      return d;
    };
    return { x, y, full: path(n), plotW: w - padR, path };
  }, [w, sim]);

  const a = sim.bare.liquidation;
  const b = sim.covered.liquidation;
  return (
    <div ref={box} className="mt-5 w-full" style={{ height: H }}>
      {g && (
        <svg width={w} height={H} className="block overflow-visible" role="img" aria-label={`${sim.asset} price on 10 Oct 2025 with both liquidation levels`}>
          <defs>
            <pattern id="hatch-r" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="7" stroke="var(--fg)" strokeOpacity="0.16" strokeWidth="1" />
            </pattern>
          </defs>
          <line x1="0" x2={g.plotW} y1={H - 28} y2={H - 28} stroke="var(--rule)" />
          {[0, 60, 120, 180, 240].filter((k) => k < sim.bars.length).map((k) => (
            <text key={k} x={g.x(k)} y={H - 8} textAnchor={k === 0 ? "start" : "middle"} className="fill-[var(--fg-3)] font-mono text-[11px]">
              {utc(sim.bars[k].t)}
            </text>
          ))}
          {a !== null && b !== null && <rect x={g.x(sim.open)} width={g.plotW - g.x(sim.open)} y={g.y(a)} height={g.y(b) - g.y(a)} fill="url(#hatch-r)" />}
          <line x1={g.x(sim.open)} x2={g.x(sim.open)} y1="8" y2={H - 28} stroke="var(--rule)" />
          <text x={g.x(sim.open) + 6} y="16" className="fill-[var(--fg-2)] font-mono text-[10px] uppercase tracking-[0.07em]">
            opened 20:00
          </text>
          {a !== null && <LevelLine y={g.y(a)} x0={g.x(sim.open)} x1={g.plotW} label="Liq. without" value={fmtPrice(sim.asset, a)} dashed />}
          {b !== null && <LevelLine y={g.y(b)} x0={g.x(sim.open)} x1={g.plotW} label="Liq. with protection" value={fmtPrice(sim.asset, b)} />}
          <path d={g.full} fill="none" stroke="var(--fg)" strokeOpacity="0.14" strokeWidth="1" />
          <path d={g.path(i)} fill="none" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x={g.x(i) - 3} y={g.y(sim.bars[i].close) - 3} width="6" height="6" fill="var(--fg)" />
          {sim.bare.liquidated && i >= sim.bare.liquidated.i && (
            <g transform={`translate(${g.x(sim.bare.liquidated.i)},${g.y(sim.bare.liquidated.price)})`}>
              <path d="M-5,-5L5,5M-5,5L5,-5" stroke="var(--fg)" strokeWidth="1.5" />
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

function LevelLine({ y, x0, x1, label, value, dashed = false }: { y: number; x0: number; x1: number; label: string; value: string; dashed?: boolean }) {
  return (
    <g>
      <line x1={x0} x2={x1} y1={y} y2={y} stroke="var(--fg)" strokeOpacity={dashed ? 0.55 : 0.9} strokeDasharray={dashed ? "3 4" : undefined} />
      <text x={x1 + 10} y={y - 3} className="fill-[var(--fg-2)] font-mono text-[10px] uppercase tracking-[0.07em]">
        {label}
      </text>
      <text x={x1 + 10} y={y + 11} className="tabular fill-[var(--fg)] text-[13px] font-medium">
        {value}
      </text>
    </g>
  );
}
