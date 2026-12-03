"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, useRef } from "react";
import { Arrow, Button, Choices, Label, Rule, Segmented, Status, Switch } from "@/components/ui";
import { Odometer } from "@/components/ui/Odometer";
import { client, summarize, useAccount, useVenue } from "@/lib/client";
import { cx } from "@/lib/cx";
import { ASSETS, ASSET_INFO, plainCap, protectedCap, type Asset } from "@/lib/engine/params";
import { payoff, type Side, type TicketInput } from "@/lib/engine/quote";
import { cents, left, lev, pct, price as fmtPrice, size as fmtSize, usd, when } from "@/lib/format";
import { SIGN_IN_HINT, requestSignIn, useSession } from "@/lib/session";
import { CandleChart, type Level } from "./CandleChart";
import { MarketStats } from "./MarketStats";
import { PayoffChart } from "./PayoffChart";
import { useQuote } from "./useQuote";

export function TradeView({ asset }: { asset: Asset }) {
  const venue = useVenue();
  const plain = plainCap(venue.params[asset]);
  const cap = protectedCap(venue.params[asset]);
  const session = useSession();
  const account = useAccount();
  const px = venue.price[asset] ?? 0;

  const [side, setSide] = useState<Side>("long");
  const [amount, setAmount] = useState("500");
  const [leverage, setLeverage] = useState(plain / 2);
  const [protect, setProtect] = useState(false);
  const [strike, setStrike] = useState<number | null>(null);
  const [expiry, setExpiry] = useState<number | null>(null);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  // set at the click itself, before React re-renders the disabled button: a double click cannot send twice
  const sending = useRef(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string; link?: boolean } | null>(null);

  const notional = Math.max(0, Number(amount) || 0);
  // (priced at once when the ticket changes, and refreshed off this thread as the venue moves: ./useQuote.ts)
  const ticket = useMemo<TicketInput>(() => ({ asset, side, notional, leverage, expiry, strike }), [asset, side, notional, leverage, expiry, strike]);
  const q = useQuote(ticket, account, venue);
  // the column shows the protection in force; when none is pre-selected (too dear), what the cheapest would take
  const w = q?.with ?? q?.best ?? null;
  const shown = useMemo(() => (q && w ? { ...q, with: w } : q), [q, w]);
  const pay = useMemo(() => (shown ? payoff(shown) : []), [shown]);

  // above the plain limit the order only exists with protection: switch it on, and say so
  useEffect(() => {
    if (leverage > plain && !protect) {
      setProtect(true);
      setAuto(true);
    }
  }, [leverage, plain, protect]);

  const s = summarize(account, venue);
  const held = account.perps[asset];
  const opposite = held && (held.size > 0 ? "long" : "short") !== side;
  // protection that has nothing to do (no liquidation in range at this leverage) is not bought
  const buying = protect && !!q?.with && q.with.contracts > 0;
  // Protect is on, but no strike is worth pre-selecting and none was picked
  const tooDear = protect && !!q && !q.with && !!q.best;
  // strikes are listed but nobody is quoting them: protection cannot be bought right now, and nothing is shown as its price
  const dry = !!q?.dry;
  const col = q ? (buying && w ? w : q.without) : null;
  const need = q ? (buying ? q.need.with : q.need.without) : 0;
  const deposit = q ? (buying ? q.deposit.with : q.deposit.without) : 0;

  const levels: Level[] = [];
  if (q?.without.liquidation != null) levels.push({ price: q.without.liquidation, label: "Liq. without", strong: !protect });
  if (w?.liquidation != null && w.contracts > 0) levels.push({ price: w.liquidation, label: "Liq. with protection", strong: protect });
  const band: [number, number] | null = q?.without.liquidation != null && w?.liquidation != null && w.contracts > 0 ? [q.without.liquidation, w.liquidation] : null;

  const submit = async () => {
    if (!q || !col || sending.current) return;
    sending.current = true;
    setBusy(true);
    setNote(null);
    try {
      const r = await client.open({
        asset,
        side,
        size: q.size,
        limit: q.perpLimit ?? q.price,
        deposit,
        protect: buying && w ? { market: w.market, contracts: w.contracts, limit: w.limit ?? 0.99 } : null,
      });
      setNote({ tone: "ok", text: `${r.text}.`, link: true });
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : "The order did not go through." });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const drip = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await client.faucet();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const hurt = side === "long" ? "below" : "above";

  // the one primary action, and what stands in its way (said plainly)
  let action: { label: string; onClick?: () => void; disabled?: boolean; hint?: string };
  if (session.status !== "in") action = { label: "Sign in to trade", onClick: requestSignIn, disabled: session.status === "loading", hint: SIGN_IN_HINT };
  else if (!px) action = { label: "Waiting for the price", disabled: true };
  else if (!q || !col) action = { label: "Enter a size", disabled: true };
  else if (opposite) action = { label: `Close your ${held!.size > 0 ? "long" : "short"} first`, disabled: true, hint: `You have a ${asset} ${held!.size > 0 ? "long" : "short"} open. Close it in Portfolio before opening a ${side}.` };
  else if (!q.perpFillable) {
    const max = Math.floor(q.perpAvailable * q.price);
    action = { label: `Lower the size to ${usd(max)}`, onClick: () => setAmount(String(max)), hint: `The book has ${fmtSize(asset, q.perpAvailable)} ${asset} on offer right now.` };
  } else if (!col.allowed)
    action = {
      label: `Lower leverage to ${lev(col.maxLeverage)}`,
      onClick: () => setLeverage(Math.max(1, Math.floor(col.maxLeverage * 2) / 2)),
      hint: buying ? `This protection allows up to ${lev(col.maxLeverage)}. A strike closer to the price allows more.` : protect && dry ? `No protection is on offer right now, and without it the limit is ${lev(plain)}.` : `Without protection the limit is ${lev(plain)}.`,
    };
  else if (buying && w && !w.fillable) {
    const max = Math.floor((q.notional * w.available) / w.contracts);
    action = { label: `Lower the size to ${usd(max)}`, onClick: () => setAmount(String(max)), hint: `The book has ${w.available} contracts at this strike; this position needs ${w.contracts}.` };
  } else if (leverage > plain + 1e-9 && !buying)
    // Past the plain limit an order exists only with protection. An account with funds already free would pass the
    // program's margin check without it, and the ticket would then send the position alone while the screen showed
    // a leverage that is "with protection only": it does not send that. (E2E run 2, R2-1.)
    action = {
      label: `Choose a protection to trade above ${lev(plain)}`,
      disabled: true,
      hint: dry ? `No protection is on offer right now. Up to ${lev(plain)} the position can be opened without it.` : `Pick a strike under Protect, or lower the leverage to ${lev(plain)} or less.`,
    };
  else if (account.wallet < deposit - 1e-6)
    action = { label: busy ? "Sending test USDC…" : "Get test USDC", onClick: drip, disabled: busy, hint: `This order takes ${usd(deposit, true)} from your wallet. It holds ${usd(account.wallet, true)}. The faucet adds $1,000 of test USDC.` };
  else
    action = {
      // (with Protect switched on and no protection in force, the button says what is sent: the position alone)
      label: busy ? "Opening…" : buying ? `Open ${side} with protection` : protect ? `Open ${side} without protection` : `Open ${side}`,
      onClick: submit,
      disabled: busy,
      hint: buying ? "One signature opens the position and its protection together." : protect && dry ? "No protection is on offer right now, so this opens the position without it." : tooDear ? "This opens the position without protection." : protect && w ? "At this leverage the position is not liquidated within the engine's range, so there is nothing to protect." : undefined,
    };

  return (
    <div className="wrap grid gap-x-[clamp(32px,4.5vw,72px)] gap-y-10 pb-24 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] lg:pt-10">
      {/* ── the market ─────────────────────────────────────────────────────────────────────────── */}
      <section className="min-w-0 max-lg:contents">
        <div className="max-lg:order-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <div className="flex items-baseline gap-6">
              {ASSETS.map((a) => (
                <Link key={a} href={`/trade/${a.toLowerCase()}`} aria-current={a === asset ? "page" : undefined} className={cx("nlink label", a === asset ? "text-fg" : "text-fg-2 hover:text-fg")}>
                  {a}-PERP
                </Link>
              ))}
            </div>
            {/* what the large figure is: the price positions are marked and liquidated at */}
            <span className="label text-fg-2" title={venue.source === "devnet" ? "The Pyth price the program reads on devnet. Margin and liquidation use it." : "The live price this build runs on: Coinbase's last price, or the devnet oracle when Coinbase cannot be reached."}>
              Mark price{venue.source === "devnet" ? " · Pyth oracle" : ""}
            </span>
          </div>
          {/* (until the price is read, a dash set exactly as the number will be: the line is as tall with either) */}
          <h1 className="mt-5 text-[clamp(3.5rem,1.6rem+7.4vw,8rem)] font-bold leading-[0.86] tracking-[-0.055em] text-fg">{px ? <Odometer value={fmtPrice(asset, px)} /> : <Odometer value="—" className="text-fg-3" />}</h1>
          <Rule strong className="mt-6" />
          <div className="py-4">
            <MarketStats asset={asset} />
          </div>
        </div>
        {/* (on a narrow screen: price, chart, order form, then what the order pays) */}
        <div className="max-lg:order-2 max-lg:-mt-6">
          <Rule />
          <div className="mt-4">
            <CandleChart asset={asset} levels={levels} band={band} />
          </div>
          <p className="mt-4 max-w-[62ch] text-[14px] leading-snug text-fg-2">
            The two dashed lines are where this order would be liquidated: without protection, and with it. The hatched band between them is the room protection buys. A level that lies beyond the chart is named at the edge it lies beyond; “Show liquidation levels” brings both into view.
          </p>
        </div>
        <div className="max-lg:order-4">
          <Rule className="lg:mt-10" />
          <div className="mt-6 flex items-baseline justify-between gap-6">
            <h2 className="text-title font-medium">If the price ends here</h2>
            <Label>when protection ends · {w ? when(w.market.expiry * 1000) : "—"}</Label>
          </div>
          <div className="mt-5">{q && w ? <PayoffChart asset={asset} points={pay} entry={q.price} strike={w.market.strike} protect={buying} /> : <div className="h-[210px]" />}</div>
          <div className="mt-3 flex flex-wrap gap-x-8 gap-y-1.5">
            <Key dashed>Position alone</Key>
            <Key>Position with protection, its cost included</Key>
          </div>
        </div>
      </section>

      {/* ── the ticket ─────────────────────────────────────────────────────────────────────────── */}
      <section aria-label="Order" className="min-w-0 max-lg:order-3 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:self-start">
        <Segmented
          label="Direction"
          value={side}
          onChange={(v) => {
            setSide(v);
            setStrike(null);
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
          <span className="tabular text-[13px] text-fg-2">{q ? `${fmtSize(asset, q.size)} ${asset}` : "\u00a0"}</span>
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
        <LeverageSlider value={leverage} onChange={setLeverage} plain={plain} max={cap} />

        <Rule strong className="mt-6" />
        <div className="flex items-center justify-between gap-4 py-4">
          <label htmlFor="protect" className="flex min-w-0 flex-col gap-1">
            <span className="text-[19px] font-medium leading-none tracking-[-0.02em] text-fg">Protect</span>
            <span className="text-[13px] leading-snug text-fg-2">{auto && protect ? `On: required above ${lev(plain)}.` : "Lowers your margin and moves liquidation away."}</span>
          </label>
          <Switch
            id="protect"
            label="Protect"
            checked={protect}
            onChange={(v) => {
              setProtect(v);
              setAuto(false);
              if (!v && leverage > plain) setLeverage(plain);
            }}
          />
        </div>

        <div className={cx("grid transition-[grid-template-rows,opacity] duration-500 ease-out", protect ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")} inert={!protect}>
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-4 pb-5">
              {tooDear && <p className="text-[15px] font-medium leading-snug text-fg">No protection worth its price right now at this leverage. The cheapest that moves liquidation {pct(q!.targetRoom, 0)} away costs {pct(q!.best!.costPerDay, 2)} of the position a day. Pick a strike to buy it anyway.</p>}
              {dry && <p className="text-[15px] font-medium leading-snug text-fg">No protection is on offer right now: nobody is quoting these contracts at the moment. The position can still be opened without it.</p>}
              {q && q.options.length > 0 ? (
                <>
                  <div className="flex flex-col gap-2">
                    <Label>
                      Pays if {asset} is {hurt}
                    </Label>
                    <Choices
                      label="Protection strike"
                      value={q.with?.market.strike ?? 0}
                      onChange={setStrike}
                      options={q.options.map((o) => ({ value: o.market.strike, label: fmtPrice(asset, o.market.strike), hint: o.available <= 0 ? "none" : o.contracts > 0 ? usd(o.cost, true) : "—" }))}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>Until</Label>
                    <Choices
                      label="Protection term"
                      value={q.term?.expiry ?? 0}
                      onChange={(e) => {
                        setExpiry(e);
                        setStrike(null);
                      }}
                      options={q.terms.slice(0, 4).map((x) => ({ value: x.expiry, label: when(x.expiry * 1000), hint: left(x.left * 1000) }))}
                    />
                    <span className="text-[13px] leading-snug text-fg-2">Renews by itself before it ends. You can switch that off in Portfolio.</span>
                  </div>
                </>
              ) : (
                <p className="text-[14px] leading-snug text-fg-2">No protection is listed for this side right now. The next set opens with the next expiry.</p>
              )}
            </div>
          </div>
        </div>

        {/* without / with: the comparison is always shown, so the case for Protect is made before it is switched on */}
        <div className="border-t border-rule-strong">
          <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] items-end gap-x-3 border-b border-rule py-2.5">
            <span />
            <Label className={cx("transition-colors duration-300", (!protect || dry) && "text-fg")}>Without</Label>
            <Label className={cx("transition-colors duration-300", protect && !dry && "text-fg")}>With protection</Label>
          </div>
          <Row k="Minimum margin" a={q ? usd(q.without.margin, true) : "—"} b={w ? usd(w.margin, true) : "—"} on={protect && !dry} />
          <Row
            k="Liquidation price"
            a={q ? (q.without.allowed ? (q.without.liquidation !== null ? fmtPrice(asset, q.without.liquidation) : "none") : `max ${lev(plain)}`) : "—"}
            b={w ? (w.allowed ? (w.liquidation !== null ? fmtPrice(asset, w.liquidation) : "none") : `max ${lev(w.maxLeverage)}`) : "—"}
            on={protect && !dry}
            plainA={!!q && !q.without.allowed}
            plainB={!!w && !w.allowed}
          />
          <Row k="Room before liquidation" a={q && q.without.allowed && q.without.room !== null ? pct(q.without.room) : "—"} b={w && w.allowed && w.room !== null ? pct(w.room) : "—"} on={protect && !dry} />
          <Row k="Protection cost" a="—" b={w && w.contracts > 0 ? `${pct(w.costPerDay, 2)} a day` : "—"} sub={w && w.contracts > 0 ? `${usd(w.cost, true)} now, for ${left(w.left * 1000)}` : dry ? "none on offer right now" : "\u00a0"} on={protect && !dry} plainA plainB />
        </div>
        {/* what exactly is bought, so the cost can be checked. (Its room is kept from the first paint: nothing below it
            moves when the quote arrives, or when there is no protection to describe.) */}
        <p className={cx("mt-3 min-h-[4lh] font-mono text-[11px] leading-relaxed transition-colors duration-300 xl:min-h-[3lh]", protect ? "text-fg-2" : "text-fg-3")}>
          {w && w.contracts > 0 && (
            <>
              {w.contracts} contracts of “{asset} {hurt} {fmtPrice(asset, w.market.strike)} at {when(w.market.expiry * 1000)}”, {cents(w.avgPrice)} each on the book (model value {cents(w.fair)}). Each pays $1 if that happens.{" "}
              {w.sizedBy === "room" ? `Protection sized to move your liquidation price at least ${pct(q!.targetRoom, 0)} away.` : w.sizedBy === "margin" ? `Protection sized to make ${lev(leverage)} possible.` : `The most this ticket buys at this strike.`}
            </>
          )}
        </p>

        <div className="mt-5 flex items-baseline justify-between gap-4">
          <Label className="shrink-0">You pay now</Label>
          <span className="tabular text-[17px] font-medium leading-none tracking-[-0.02em] text-fg">{q ? usd(need, true) : "—"}</span>
        </div>
        <p className="tabular mt-1.5 min-h-[2lh] text-right text-[12px] leading-snug text-fg-2">
          {q && (
            <>
              {usd(q.posted, true)} margin{buying && w ? ` + ${usd(w.cost, true)} protection` : ""} + {usd(q.fee + q.spread, true)} fee and spread + {usd(q.buffer, true)} buffer against price moves (stays yours)
            </>
          )}
        </p>
        {q && s.free > 0.005 && need > deposit + 0.005 && <p className="mt-1 text-right text-[12px] text-fg-2">{usd(need - deposit, true)} of it from what is free in your account.</p>}
        <Button full arrow className="mt-3" onClick={action.onClick} disabled={action.disabled || !action.onClick}>
          {action.label}
        </Button>
        {/* (two lines kept for what stands in the way of the action: the lines under it do not move when it comes or goes) */}
        <p className="mt-2.5 min-h-[2lh] text-[13px] leading-snug text-fg-2">{action.hint}</p>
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
        <p className="mt-6 font-mono text-[11px] leading-relaxed text-fg-3">
          {ASSET_INFO[asset].name} volatility in the model: {pct(venue.sigma[asset], 1)} a year (30-day realized). {venue.source === "mock" ? "Preview from the margin engine; books simulated from the market maker's rules." : "Read from the program on devnet."}
        </p>
      </section>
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
          <button key={v} type="button" onClick={() => onChange(v)} className="tabular absolute -translate-x-1/2 font-mono text-[11px] text-fg-2 hover:text-fg first:translate-x-0 last:-translate-x-full" style={{ left: `${f(v)}%` }}>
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
