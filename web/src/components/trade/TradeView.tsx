"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Arrow, Button, Choices, Label, Rule, Segmented, Status, Switch } from "@/components/ui";
import { Odometer } from "@/components/ui/Odometer";
import { faucet, open, summarize, TERMS, useAccount } from "@/lib/account/mock";
import { cx } from "@/lib/cx";
import { MARKETS, type Asset } from "@/lib/engine/params";
import type { Side } from "@/lib/engine/margin";
import { defaultStrike, payoff, quote, strikeLadder } from "@/lib/engine/quote";
import { clock, left, lev, pct, pctSigned, price as fmtPrice, size as fmtSize, usd } from "@/lib/format";
import { useNow } from "@/lib/now";
import { usePrices } from "@/lib/prices/store";
import { requestSignIn, useSession } from "@/lib/session";
import { PayoffChart } from "./PayoffChart";
import { PriceChart, type Level } from "./PriceChart";

type TermKey = keyof typeof TERMS;
const TERM_LABEL: Record<TermKey, string> = { demo: "10 min", day: "1 day", week: "1 week" };
const SLOT = 10 * 60_000;

export function TradeView({ asset }: { asset: Asset }) {
  const m = MARKETS[asset];
  const prices = usePrices();
  const now = useNow();
  const session = useSession();
  const account = useAccount();
  const tick = prices[asset];
  const px = tick?.price ?? 0;

  const [side, setSide] = useState<Side>("long");
  const [amount, setAmount] = useState("500");
  const [leverage, setLeverage] = useState(Math.min(5, m.maxLeverage));
  const [protect, setProtect] = useState(false);
  const [pickedStrike, setPickedStrike] = useState<number | null>(null);
  const [term, setTerm] = useState<TermKey>("day");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string; link?: boolean } | null>(null);
  const [auto, setAuto] = useState(false);

  const notional = Math.max(0, Number(amount) || 0);
  // (the protection ends on a ten-minute mark, so the numbers hold still while you read them)
  const expiry = now ? Math.ceil((now + TERMS[term]) / SLOT) * SLOT : 0;

  const view = useMemo(() => {
    if (!px || !now || notional <= 0) return null;
    const ladder = strikeLadder(asset, side, px);
    const base = { asset, side, notional, leverage, price: px, now, expiry };
    const strike = pickedStrike !== null && ladder.includes(pickedStrike) ? pickedStrike : defaultStrike(ladder, quote({ ...base, leverage: m.maxLeverage, strike: ladder[0] }).without.liquidation);
    const t = { ...base, strike };
    const q = quote(t);
    return { ladder, strike, t, q, pay: payoff(t, q) };
  }, [asset, side, notional, leverage, px, now, expiry, pickedStrike, m.maxLeverage]);

  // above the plain limit the order only exists with protection: switch it on, and say so
  useEffect(() => {
    if (leverage > m.maxLeverage && !protect) {
      setProtect(true);
      setAuto(true);
    }
  }, [leverage, m.maxLeverage, protect]);

  const s = summarize(account, { SOL: prices.SOL?.price, BTC: prices.BTC?.price }, now);
  const q = view?.q;
  const leg = q ? (protect ? q.with : q.without) : null;
  const due = leg ? leg.margin + (protect && q ? q.with.cost : 0) : 0;
  const position = account.positions[asset];
  const opposite = position && position.side !== side;

  const levels: Level[] = [];
  if (q) {
    if (q.without.liquidation !== null) levels.push({ price: q.without.liquidation, label: "Liq. without", strong: !protect });
    if (q.with.liquidation !== null) levels.push({ price: q.with.liquidation, label: "Liq. with protection", strong: protect });
  }
  const band: [number, number] | null = q && q.without.liquidation !== null && q.with.liquidation !== null ? [q.without.liquidation, q.with.liquidation] : null;

  const submit = async () => {
    if (!view || !q || !leg) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await open({
        asset,
        side,
        notional,
        leverage,
        protect: protect ? { strike: view.strike, expiry, term: TERMS[term], contracts: q.with.contracts, autoRoll: true } : null,
      });
      setNote({ tone: "ok", text: `${r.text}.`, link: true });
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : "The order did not go through." });
    } finally {
      setBusy(false);
    }
  };

  const change = tick ? (tick.price - tick.open24h) / tick.open24h : 0;
  const verb = side === "long" ? "long" : "short";

  // the one primary action, and what stands in its way (said plainly)
  let action: { label: string; onClick?: () => void; disabled?: boolean; hint?: string };
  if (session.status !== "in") action = { label: "Sign in to trade", onClick: requestSignIn, disabled: session.status === "loading", hint: "It takes an email, nothing else. You get a devnet wallet and test USDC." };
  else if (!px) action = { label: "Waiting for the price", disabled: true };
  else if (notional <= 0) action = { label: "Enter a size", disabled: true };
  else if (opposite) action = { label: `Close your ${position!.side} first`, disabled: true, hint: `You have a ${asset} ${position!.side} open. Close it in Portfolio before opening a ${verb}.` };
  else if (leg && !leg.allowed)
    action = {
      label: `Lower leverage to ${lev(leg.maxLeverage)}`,
      onClick: () => setLeverage(Math.floor(leg.maxLeverage * 2) / 2),
      hint: protect ? `This protection allows up to ${lev(leg.maxLeverage)}. A strike closer to the price allows more.` : `Without protection the limit is ${lev(m.maxLeverage)}.`,
    };
  else if (s.free < due - 1e-6)
    action = {
      label: busy ? "Sending test USDC…" : "Get test USDC",
      onClick: async () => {
        setBusy(true);
        try {
          await faucet();
        } finally {
          setBusy(false);
        }
      },
      disabled: busy,
      hint: `This order needs ${usd(due, true)}. You have ${usd(Math.max(0, s.free), true)} free. The faucet adds $1,000 of test USDC.`,
    };
  else action = { label: busy ? "Opening…" : protect ? `Open ${verb} with protection` : `Open ${verb}`, onClick: submit, disabled: busy, hint: protect ? "One signature opens the position and its protection together." : undefined };

  return (
    <div className="wrap grid gap-x-[clamp(32px,4.5vw,72px)] gap-y-10 pb-24 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] lg:pt-10">
      {/* ── the market ─────────────────────────────────────────────────────────────────────────── */}
      <section className="min-w-0 max-lg:contents">
        <div className="max-lg:order-1">
        <div className="flex items-baseline gap-6">
          {(Object.keys(MARKETS) as Asset[]).map((a) => (
            <Link key={a} href={`/trade/${a.toLowerCase()}`} aria-current={a === asset ? "page" : undefined} className={cx("nlink label", a === asset ? "text-fg" : "text-fg-2 hover:text-fg")}>
              {a}-PERP
            </Link>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <h1 className="text-[clamp(3.5rem,1.6rem+7.4vw,8rem)] font-bold leading-[0.86] tracking-[-0.055em] text-fg">
            {px ? <Odometer value={fmtPrice(asset, px)} /> : <span className="text-fg-3">—</span>}
          </h1>
          <dl className="grid grid-cols-3 gap-x-8 pb-1.5">
            <Meta k="24h">{tick ? pctSigned(change) : "—"}</Meta>
            <Meta k="24h high">{tick ? fmtPrice(asset, tick.high24h) : "—"}</Meta>
            <Meta k="24h low">{tick ? fmtPrice(asset, tick.low24h) : "—"}</Meta>
          </dl>
        </div>
        </div>
        <div className="max-lg:order-3">
        <Rule strong className="lg:mt-6" />
        <div className="mt-6">
          <PriceChart asset={asset} trail={prices.trail[asset]} levels={levels} band={band} />
        </div>
        <p className="mt-4 max-w-[58ch] text-[14px] leading-snug text-fg-2">
          The two lines are where this order would be liquidated: without protection, and with it. The hatched band between them is the room protection buys.
        </p>

        <Rule className="mt-10" />
        <div className="mt-6 flex items-baseline justify-between gap-6">
          <h2 className="text-title font-medium">If the price ends here</h2>
          <Label>
            when protection ends · {expiry ? clock(expiry) : "—"}
          </Label>
        </div>
        <div className="mt-5">{view && q ? <PayoffChart asset={asset} points={view.pay} entry={px} strike={view.strike} protect={protect} /> : <div className="h-[210px]" />}</div>
        <div className="mt-3 flex flex-wrap gap-x-8 gap-y-1.5">
          <Key dashed>Position alone</Key>
          <Key>Position with protection, its cost included</Key>
        </div>
        </div>
      </section>

      {/* ── the ticket ─────────────────────────────────────────────────────────────────────────── */}
      <section aria-label="Order" className="min-w-0 max-lg:order-2 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:self-start">
        <Segmented
          label="Direction"
          value={side}
          onChange={(v) => {
            setSide(v);
            setPickedStrike(null);
          }}
          options={[
            { value: "long", label: "Long" },
            { value: "short", label: "Short" },
          ]}
        />

        <div className="mt-6 flex items-end justify-between gap-4">
          <label htmlFor="size" className="label text-fg-2">
            Size
          </label>
          <span className="tabular text-[13px] text-fg-2">{px && notional ? `≈ ${fmtSize(asset, notional / px)} ${asset}` : ""}</span>
        </div>
        <div className="mt-2 flex h-14 items-center border border-rule-strong focus-within:border-fg">
          <input
            id="size"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            className="tabular h-full min-w-0 flex-1 bg-transparent px-4 text-[26px] font-medium tracking-[-0.03em] text-fg focus:outline-none"
          />
          <span className="label pr-4 text-fg-2">USDC</span>
        </div>

        <div className="mt-6 flex items-end justify-between gap-4">
          <label htmlFor="lev" className="label text-fg-2">
            Leverage
          </label>
          <span className="tabular text-[20px] font-medium leading-none tracking-[-0.03em] text-fg">{lev(leverage)}</span>
        </div>
        <LeverageSlider value={leverage} onChange={setLeverage} plain={m.maxLeverage} max={m.maxLeverageProtected} />

        <Rule strong className="mt-6" />
        <div className="flex items-center justify-between gap-4 py-4">
          <label htmlFor="protect" className="flex min-w-0 flex-col gap-1">
            <span className="text-[19px] font-medium leading-none tracking-[-0.02em] text-fg">Protect</span>
            <span className="text-[13px] leading-snug text-fg-2">
              {auto && protect ? `On: required above ${lev(m.maxLeverage)}.` : "Lowers your margin and moves liquidation away."}
            </span>
          </label>
          <Switch
            id="protect"
            label="Protect"
            checked={protect}
            onChange={(v) => {
              setProtect(v);
              setAuto(false);
              if (!v && leverage > m.maxLeverage) setLeverage(m.maxLeverage);
            }}
          />
        </div>

        <div className={cx("grid transition-[grid-template-rows,opacity] duration-500 ease-out", protect ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!protect}>
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-4 pb-5">
              <div className="flex flex-col gap-2">
                <Label>Pays if {asset} is {side === "long" ? "below" : "above"}</Label>
                {view && (
                  <Choices
                    label="Protection strike"
                    value={view.strike}
                    onChange={setPickedStrike}
                    options={view.ladder.map((k) => ({ value: k, label: fmtPrice(asset, k), hint: pctSigned((k - px) / px, 1) }))}
                  />
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label>For</Label>
                <Choices label="Protection term" value={term} onChange={setTerm} options={(Object.keys(TERMS) as TermKey[]).map((k) => ({ value: k, label: TERM_LABEL[k] }))} />
                <span className="text-[13px] leading-snug text-fg-2">Renews by itself when it ends. You can switch that off in Portfolio.</span>
              </div>
            </div>
          </div>
        </div>

        {/* without / with: the comparison is always shown, so the case for Protect is made before it is switched on */}
        <div className="border-t border-rule-strong">
          <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] items-end gap-x-3 border-b border-rule py-2.5">
            <span />
            <Label className={cx("transition-colors duration-300", !protect && "text-fg")}>Without</Label>
            <Label className={cx("transition-colors duration-300", protect && "text-fg")}>With protection</Label>
          </div>
          <Row k="Minimum margin" a={q ? usd(q.without.minMargin, true) : "—"} b={q ? usd(q.with.minMargin, true) : "—"} on={protect} />
          <Row
            k="Liquidation price"
            a={q ? (q.without.allowed ? (q.without.liquidation !== null ? fmtPrice(asset, q.without.liquidation) : "none") : `max ${lev(m.maxLeverage)}`) : "—"}
            b={q ? (q.with.allowed ? (q.with.liquidation !== null ? fmtPrice(asset, q.with.liquidation) : "none") : `max ${lev(q.with.maxLeverage)}`) : "—"}
            on={protect}
            plainA={!!q && !q.without.allowed}
            plainB={!!q && !q.with.allowed}
          />
          <Row
            k="Room before liquidation"
            a={q && q.without.allowed && q.without.distance !== null ? pct(q.without.distance) : "—"}
            b={q && q.with.allowed && q.with.distance !== null ? pct(q.with.distance) : "—"}
            on={protect}
          />
          <Row k="Protection cost" a="—" b={q ? `${pct(q.with.costPerDay, 2)} a day` : "—"} sub={q ? `${usd(q.with.cost, true)} now, for ${left(expiry - now)}` : undefined} on={protect} plainA plainB />
        </div>

        <div className="mt-5 flex items-baseline justify-between gap-4">
          <Label>You pay now</Label>
          <span className="tabular text-[15px] text-fg">
            {leg ? (
              <>
                {usd(leg.margin, true)} margin{protect && q ? ` + ${usd(q.with.cost, true)} protection` : ""}
              </>
            ) : (
              "—"
            )}
          </span>
        </div>
        <Button full arrow className="mt-3" onClick={action.onClick} disabled={action.disabled || !action.onClick}>
          {action.label}
        </Button>
        {action.hint && <p className="mt-2.5 text-[13px] leading-snug text-fg-2">{action.hint}</p>}
        {note && (
          <div className="enter mt-4 flex items-center justify-between gap-4 border-t border-rule pt-3">
            <Status tone={note.tone}>{note.tone === "ok" ? "Done" : "Not sent"}</Status>
            <span className="min-w-0 flex-1 text-[14px] leading-snug text-fg">{note.text}</span>
            {note.link && (
              <Link href="/portfolio" className="group ulink inline-flex shrink-0 items-center gap-1.5 text-[14px] text-fg">
                Portfolio <Arrow className="nudge inline-block size-[10px]" />
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Meta({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="label text-fg-2">{k}</dt>
      <dd className="tabular text-[15px] text-fg">{children}</dd>
    </div>
  );
}

function Key({ dashed = false, children }: { dashed?: boolean; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-[13px] text-fg-2">
      <svg width="22" height="2" aria-hidden>
        <line x1="0" x2="22" y1="1" y2="1" stroke="var(--fg)" strokeWidth={dashed ? 1.25 : 1.75} strokeOpacity={dashed ? 0.55 : 1} strokeDasharray={dashed ? "4 4" : undefined} />
      </svg>
      {children}
    </span>
  );
}

/** one line of the comparison; the column in force is ink, the other muted. Figures roll when they change. */
function Row({ k, a, b, sub, on, plainA = false, plainB = false }: { k: string; a: string; b: string; sub?: string; on: boolean; plainA?: boolean; plainB?: boolean }) {
  const cell = "tabular text-[17px] font-medium leading-none tracking-[-0.02em] transition-colors duration-300 ease-out";
  const roll = (v: string, plain: boolean) => (plain || v === "—" || v === "none" ? v : <Odometer value={v} />);
  return (
    <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-x-3 border-b border-rule py-3">
      <span className="text-[14px] leading-snug text-fg-2">{k}</span>
      <span className={cx(cell, on ? "text-fg-3" : "text-fg")}>{roll(a, plainA)}</span>
      <span className={cx("flex flex-col gap-1.5", on ? "text-fg" : "text-fg-3")}>
        <span className={cell}>{roll(b, plainB)}</span>
        {sub && <span className="text-[12px] leading-snug text-fg-2">{sub}</span>}
      </span>
    </div>
  );
}

/** leverage on a hairline: solid up to the plain limit, dashed beyond it (the part only protection unlocks) */
function LeverageSlider({ value, onChange, plain, max }: { value: number; onChange: (v: number) => void; plain: number; max: number }) {
  const f = (v: number) => ((v - 1) / (max - 1)) * 100;
  const marks = [1, plain / 2, plain, (plain + max) / 2, max];
  return (
    <div className="mt-2">
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px">
          <span className="absolute inset-y-0 left-0 bg-rule-strong" style={{ width: `${f(plain)}%` }} />
          <span className="absolute inset-y-0 right-0 border-t border-dashed border-rule-strong" style={{ left: `${f(plain)}%` }} />
          <span className="absolute -top-px left-0 h-[3px] bg-fg transition-[width] duration-150 ease-out" style={{ width: `${f(value)}%` }} />
          <span className="absolute -top-[5px] h-[11px] w-px bg-fg-2" style={{ left: `${f(plain)}%` }} />
        </div>
        <input id="lev" className="lev relative block" type="range" min={1} max={max} step={max > 20 ? 1 : 0.5} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={`${value} times`} />
      </div>
      <div className="relative mt-1 h-4">
        {marks.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            className="tabular absolute -translate-x-1/2 font-mono text-[11px] text-fg-2 hover:text-fg first:translate-x-0 last:-translate-x-full"
            style={{ left: `${f(v)}%` }}
          >
            {v}x
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-end">
        <span className="font-mono text-[11px] text-fg-3">past {plain}x: with protection only</span>
      </div>
    </div>
  );
}
