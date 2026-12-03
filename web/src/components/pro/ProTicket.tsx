"use client";
// The Pro ticket. Market orders are priced by the same quote() the Simple ticket uses (lib/engine/quote: the margin
// engine, the protection ladder of active rungs, the deposit), and sent the same way: one signature, place_protected
// + set_auto_roll; with an expiry, protection then perp as place_orders_with_expiry in one transaction. Limit orders
// rest on the book and are backed by cash at the program's resting rate (lib/math.ts limitTicket): protection does not
// lower what a resting order needs, so it is offered on market orders only, and the ticket says so.

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Choices, Label, Segmented, Switch } from "@/components/ui";
import { CLIENT_MODE, client, summarize, useAccount, useVenue } from "@/lib/client";
import { cx } from "@/lib/cx";
import { BUFFER, plainCap, protectedCap, rollCeiling, type Asset } from "@/lib/engine/params";
import { quote } from "@/lib/engine/quote";
import { cents, lev, pct, price as fmtPrice, size as fmtSize, usd, when } from "@/lib/format";
import { requestSignIn, SIGN_IN_HINT, useSession } from "@/lib/session";
import { expiresAt, leverageAllowed, limitTicket, onTick, reduceOnlySize, restingRate, sizeOf, band, type ExpiryChoice, type ProSide, type Unit } from "./lib/math";
import { pro, usePro } from "./lib/usePro";

type Kind = "market" | "limit";
const EXPIRY: { value: ExpiryChoice; label: string }[] = [
  { value: "none", label: "None" },
  { value: "1m", label: "1 min" },
  { value: "5m", label: "5 min" },
  { value: "1h", label: "1 h" },
  { value: "1d", label: "1 day" },
];

export function ProTicket({ asset, pickedPrice }: { asset: Asset; /** a price clicked on the book, with a counter so the same price can be picked twice */ pickedPrice: { price: number; n: number } | null }) {
  const venue = useVenue();
  const account = useAccount();
  const session = useSession();
  const ps = usePro();
  const devnet = CLIENT_MODE === "devnet";
  const P = venue.params[asset];
  const plain = plainCap(P);
  const cap = protectedCap(P);
  const px = venue.price[asset] ?? 0;
  const tick = ps.units[asset]?.tick ?? (asset === "SOL" ? 0.001 : 0.1);

  const [side, setSide] = useState<ProSide>("long");
  const [kind, setKind] = useState<Kind>("market");
  const [unit, setUnit] = useState<Unit>("usdc");
  const [amount, setAmount] = useState("500");
  const [limitPrice, setLimitPrice] = useState("");
  const [leverage, setLeverage] = useState(Math.min(5, plain));
  const [reduceOnly, setReduceOnly] = useState(false);
  const [postOnly, setPostOnly] = useState(true);
  const [expiry, setExpiry] = useState<ExpiryChoice>("none");
  const [protect, setProtect] = useState(false);
  const [term, setTerm] = useState<number | null>(null);
  const [strike, setStrike] = useState<number | null>(null);
  const [auto, setAuto] = useState(true);
  const [autoCap, setAutoCap] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string; sig?: string } | null>(null);

  // a price clicked on the book: a limit order at it
  useEffect(() => {
    if (!pickedPrice) return;
    setKind("limit");
    setLimitPrice(String(pickedPrice.price));
  }, [pickedPrice]);
  // past the plain limit the order exists only with protection (R2-1): switch it on
  useEffect(() => {
    if (kind === "market" && !reduceOnly && leverage > plain + 1e-9 && !protect) setProtect(true);
  }, [kind, reduceOnly, leverage, plain, protect]);

  const s = summarize(account, venue);
  const held = account.perps[asset];
  const size = sizeOf(Number(amount) || 0, unit, px);
  const notional = size * px;

  // ── market ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const q = useMemo(
    () => (kind === "market" && !reduceOnly ? quote({ asset, side, notional, leverage, expiry: term, strike }, account, venue) : null),
    [kind, reduceOnly, asset, side, notional, leverage, term, strike, account, venue],
  );
  const w = q?.with ?? null;
  const buying = protect && !!w && w.contracts > 0;
  const col = q ? (buying && w ? w : q.without) : null;
  const marketDeposit = q ? (buying ? q.deposit.with : q.deposit.without) : 0;
  const capDefault = w ? rollCeiling(w.cost) : 5;
  const capValue = autoCap === null ? capDefault : Math.max(0, Number(autoCap) || 0);

  // ── reduce-only ──────────────────────────────────────────────────────────────────────────────────────────────────
  const ro = reduceOnly && kind === "market" ? reduceOnlySize(held?.size ?? 0, side, size) : null;
  const roLimit = useMemo(() => {
    if (!ro || !ro.size || !px) return 0;
    const book = venue.perpBook(asset);
    const levels = side === "long" ? book.asks : book.bids;
    const [lo, hi] = band(px, P);
    // An immediate close may take the whole resting side, never past the program's band: the book can move between
    // this screen and the block (the market maker re-quotes every minute), and a close must not miss it.
    const far = levels.at(-1)?.price ?? (side === "long" ? hi : lo);
    return side === "long" ? Math.min(Math.max(far, px), hi) : Math.max(Math.min(far, px), lo);
  }, [ro, px, venue, asset, side, P]);

  // ── limit ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const lp = onTick(Number(limitPrice) || 0, tick, side);
  const restingBacking = ps.orders.filter((o) => o.kind === "perp").reduce((t, o) => t + o.size * (venue.price[o.asset] ?? o.price) * restingRate(venue.params[o.asset]), 0);
  // (web's account summary does not know the account's resting orders; the program charges them in both checks: the
  //  cash they must be backed by, and the initial margin of their worst side. Both come off what is free.)
  const freeCash = Math.max(0, Math.min(s.free - restingBacking, account.collateral - restingBacking));
  const lt = kind === "limit" && px ? limitTicket({ side, size, price: lp, postOnly, oracle: px, book: venue.perpBook(asset), params: P, takerFee: venue.fees.taker, freeCash, buffer: BUFFER }) : null;

  const nowSec = Math.floor(Date.now() / 1000);
  const deposit = kind === "limit" ? (lt?.deposit ?? 0) : ro ? 0 : marketDeposit;

  const done = (sig: string, text: string) => setNote({ tone: "ok", text, sig: sig.startsWith("mock") ? undefined : sig });
  const lotsPer = ps.units[asset]?.lotsPerUnit ?? (asset === "SOL" ? 1000 : 10000);
  /** what an order did, in words, from its own transaction's events */
  const said = (o: { sig: string; filledLots: number; restedLots: number; value: number }, verb: string) => {
    const filled = o.filledLots / lotsPer;
    const rested = o.restedLots / lotsPer;
    if (!filled && !rested) {
      setNote({ tone: "bad", text: "Nothing filled: the book moved before the block. Nothing changed.", sig: o.sig });
      return;
    }
    const parts = [];
    if (filled) parts.push(`${verb} ${fmtSize(asset, filled)} ${asset} at ${fmtPrice(asset, o.value / filled)} on average`);
    if (rested) parts.push(`${fmtSize(asset, rested)} ${asset} resting`);
    done(o.sig, parts.join("; ") + ".");
  };
  /** an immediate order's limit: the book's level it was priced at, with 0.3% of room, never past the band */
  const slip = (limit: number) => {
    const [lo, hi] = band(px, P);
    return side === "long" ? Math.min(limit * 1.003, hi) : Math.max(limit * 0.997, lo);
  };
  const run = async (f: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNote(null);
    try {
      await f();
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : "The order did not go through." });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const submit = () =>
    run(async () => {
      const exp = expiresAt(expiry, Math.floor(Date.now() / 1000));
      if (kind === "limit" && lt) {
        if (!pro) throw new Error("Resting orders need the devnet build.");
        const o = await pro.placeLimit({ asset, side, size, price: lp, postOnly, expiresAt: exp, deposit: lt.deposit });
        if (o.restedLots && !o.filledLots) done(o.sig, `${postOnly ? "Post-only" : "Limit"} ${side === "long" ? "bid" : "ask"} for ${fmtSize(asset, o.restedLots / lotsPer)} ${asset} at ${fmtPrice(asset, lp)} resting${exp ? `, expiring ${when(exp * 1000)}` : ""}.`);
        else said(o, side === "long" ? "Bought" : "Sold");
      } else if (ro) {
        if (pro) {
          const o = await pro.placeMarket({ asset, side, size: ro.size, limit: roLimit, reduceOnly: true, deposit: 0, protect: null, autoRoll: 0, expiresAt: exp });
          said(o, `Reduced the ${held!.size > 0 ? "long" : "short"} by`);
        } else {
          const r = await client.close(asset);
          done(r.sig, r.text);
        }
      } else if (q) {
        const protectArg = buying && w ? { market: w.market, contracts: w.contracts, limit: w.limit ?? 0.99 } : null;
        if (pro) {
          const o = await pro.placeMarket({ asset, side, size: q.size, limit: slip(q.perpLimit ?? q.price), reduceOnly: false, deposit: marketDeposit, protect: protectArg, autoRoll: buying && auto ? capValue : 0, expiresAt: exp });
          said(o, protectArg ? `${side === "long" ? "Bought" : "Sold"} (with protection, one signature)` : side === "long" ? "Bought" : "Sold");
        } else {
          const r = await client.open({ asset, side, size: q.size, limit: q.perpLimit ?? q.price, deposit: marketDeposit, protect: protectArg });
          done(r.sig, r.text);
        }
      }
    });

  // ── the one action, and what stands in its way ───────────────────────────────────────────────────────────────────
  let action: { label: string; onClick?: () => void; disabled?: boolean; hint?: string };
  if (session.status !== "in") action = { label: "Sign in to trade", onClick: requestSignIn, disabled: session.status === "loading", hint: SIGN_IN_HINT };
  else if (!px) action = { label: "Waiting for the price", disabled: true };
  else if (kind === "limit") {
    if (!devnet) action = { label: "Resting orders need devnet", disabled: true, hint: "This build simulates the venue; limit orders rest on the program's book on devnet." };
    else if (!lt || lt.reason) action = { label: lt?.reason?.startsWith("Enter") ? lt.reason.replace(/\.$/, "") : "Check the order", disabled: true, hint: lt?.reason ?? undefined };
    else if (account.wallet < lt.deposit - 1e-6) action = { label: "Get test USDC", onClick: () => run(async () => void (await client.faucet())), hint: `This order takes ${usd(lt.deposit, true)} from your wallet.` };
    else action = { label: busy ? "Placing…" : `Place ${postOnly ? "post-only " : ""}${side === "long" ? "bid" : "ask"}`, onClick: submit, disabled: busy, hint: "A resting order is backed by cash at the program's resting rate. Protection does not lower it; protect the position once it fills." };
  } else if (ro) {
    if (ro.reason) action = { label: "Reduce-only", disabled: true, hint: ro.reason };
    else if (!ro.size) action = { label: "Enter a size", disabled: true };
    else action = { label: busy ? "Reducing…" : `Reduce by ${fmtSize(asset, ro.size)} ${asset}`, onClick: submit, disabled: busy, hint: "An immediate order that can only shrink the position." };
  } else if (!q || !col) action = { label: "Enter a size", disabled: true };
  else if (held && (held.size > 0 ? "long" : "short") !== side) action = { label: `Close your ${held.size > 0 ? "long" : "short"} first`, disabled: true, hint: "Use reduce-only, or Close in the positions table." };
  else if (!q.perpFillable) action = { label: "Not enough on the book", disabled: true, hint: `The book has ${fmtSize(asset, q.perpAvailable)} ${asset} on offer.` };
  else if (!leverageAllowed(leverage, plain, cap, buying)) action = { label: `Choose a protection to trade above ${lev(plain)}`, disabled: true, hint: `Pick a strike under Protect, or lower the leverage to ${lev(plain)} or less.` };
  else if (!col.allowed) action = { label: `Lower leverage to ${lev(col.maxLeverage)}`, onClick: () => setLeverage(Math.max(1, Math.floor(col.maxLeverage * 2) / 2)) };
  else if (buying && w && !w.fillable) action = { label: "Not enough protection on offer", disabled: true, hint: `The book has ${w.available} contracts at this strike; the position needs ${w.contracts}.` };
  else if (account.wallet < marketDeposit - 1e-6) action = { label: "Get test USDC", onClick: () => run(async () => void (await client.faucet())), hint: `This order takes ${usd(marketDeposit, true)} from your wallet.` };
  else action = { label: busy ? "Opening…" : buying ? `Open ${side} with protection` : protect ? `Open ${side} without protection` : `Open ${side}`, onClick: submit, disabled: busy, hint: buying ? "One signature opens the position and its protection together." : undefined };

  const row = (k: string, v: React.ReactNode, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-[14px]">
      <span className="text-fg-2">{k}</span>
      <span className={cx("tabular text-right", strong ? "font-medium text-fg" : "text-fg")}>{v}</span>
    </div>
  );

  return (
    <div className="grid gap-4">
      <SideToggle value={side} onChange={setSide} />
      <Segmented label="Order type" value={kind} onChange={setKind} options={[{ value: "market", label: "Market" }, { value: "limit", label: "Limit" }]} />

      {kind === "limit" && (
        <label className="grid gap-1.5">
          <Label>Limit price</Label>
          <span className="flex h-11 items-center border border-rule-strong px-3 focus-within:border-fg">
            <input inputMode="decimal" value={limitPrice} placeholder={px ? fmtPrice(asset, px) : ""} onChange={(e) => setLimitPrice(e.target.value)} className="tabular w-full bg-transparent text-[15px] outline-none" aria-label="Limit price" />
            <span className="label text-fg-3">USD</span>
          </span>
        </label>
      )}

      <label className="grid gap-1.5">
        <span className="flex items-baseline justify-between">
          <Label>Size</Label>
          <span className="tabular text-[13px] text-fg-3">{size > 0 ? (unit === "usdc" ? `${fmtSize(asset, size)} ${asset}` : usd(notional, false)) : ""}</span>
        </span>
        <span className="flex h-11 items-center border border-rule-strong px-3 focus-within:border-fg">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="tabular w-full bg-transparent text-[15px] outline-none" aria-label="Size" />
          <button type="button" onClick={() => setUnit(unit === "usdc" ? "asset" : "usdc")} className="label shrink-0 text-fg-2 hover:text-fg" title="Enter the size in the other unit">
            {unit === "usdc" ? "USDC" : asset} ⇄
          </button>
        </span>
      </label>

      {kind === "market" && !reduceOnly && (
        <div className="grid gap-1.5">
          <span className="flex items-baseline justify-between">
            <Label>Leverage</Label>
            <span className="tabular text-[15px] font-medium">{lev(leverage)}</span>
          </span>
          <input type="range" min={1} max={cap} step={0.5} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} aria-label="Leverage" className="w-full accent-[var(--fg)]" />
          <span className="flex justify-between text-[12px] text-fg-3 tabular">
            <span>1x</span>
            <span>{lev(plain)} plain</span>
            <span>{lev(cap)} with protection</span>
          </span>
        </div>
      )}

      <div className="grid gap-2 border-y border-rule py-3">
        {kind === "market" ? (
          <ToggleRow label="Reduce-only" hint="Only shrinks the position" checked={reduceOnly} onChange={setReduceOnly} />
        ) : (
          <ToggleRow label="Post-only" hint="Rest on the book or be refused" checked={postOnly} onChange={setPostOnly} />
        )}
        <div className="grid gap-1.5">
          <Label>Order expiry</Label>
          <Choices label="Order expiry" value={expiry} onChange={setExpiry} options={EXPIRY.map((e) => ({ value: e.value, label: e.label }))} />
          <span className="text-[12px] leading-snug text-fg-3">
            {expiry === "none"
              ? kind === "limit"
                ? "Good till cancelled."
                : "No time limit on reaching the network."
              : kind === "limit"
                ? `It cannot fill after ${when((nowSec + { "1m": 60, "5m": 300, "1h": 3600, "1d": 86400 }[expiry]) * 1000)}; the program refuses it if it lands later.`
                : "Refused by the program if it reaches the network after this."}
          </span>
        </div>
      </div>

      {kind === "market" && !reduceOnly && (
        <div className="grid gap-3">
          <ToggleRow label="Protect" hint={`Pays if ${asset} is ${side === "long" ? "below" : "above"} the strike at expiry`} checked={protect} onChange={setProtect} />
          {protect && q && (
            <>
              {q.terms.length > 1 && (
                <Choices label="Protection expiry" value={q.term?.expiry ?? 0} onChange={(e) => { setTerm(e); setStrike(null); }} options={q.terms.map((t) => ({ value: t.expiry, label: when(t.expiry * 1000) }))} />
              )}
              <div role="radiogroup" aria-label="Protection strike" className="grid">
                <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 pb-1">
                  <Label>{side === "long" ? "Below" : "Above"}</Label>
                  <Label className="text-right">Contracts</Label>
                  <Label className="text-right">Cost</Label>
                  <Label className="text-right">Per day</Label>
                </div>
                {q.options.length === 0 && <p className="py-2 text-[13px] text-fg-3">No protection is listed for this side right now.</p>}
                {q.options.map((o) => {
                  const on = w?.market.id === o.market.id;
                  const none = o.available <= 0;
                  return (
                    <button
                      key={o.market.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={none}
                      onClick={() => setStrike(o.market.strike)}
                      className={cx("rowtint grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-x-3 border-l-2 py-1.5 pl-2 text-left text-[14px] tabular [--tint-bleed:0px] disabled:opacity-45", on ? "border-fg font-medium" : "border-transparent")}
                    >
                      <span>{fmtPrice(asset, o.market.strike)}</span>
                      <span className="text-right text-fg-2">{none ? "—" : o.contracts}</span>
                      <span className="text-right text-fg-2">{none ? "—" : usd(o.cost, true)}</span>
                      <span className="text-right text-fg-3">{none ? "—" : pct(o.costPerDay, 2)}</span>
                    </button>
                  );
                })}
              </div>
              {buying && w && (
                <div className="grid gap-2">
                  <ToggleRow label="Auto-renew" hint="The keeper renews it before it ends, at no more than the cap" checked={auto} onChange={setAuto} />
                  {auto && (
                    <label className="flex items-center justify-between gap-3 text-[14px]">
                      <span className="text-fg-2">Most one renewal may cost</span>
                      <span className="flex h-9 w-28 items-center border border-rule-strong px-2 focus-within:border-fg">
                        <span className="text-fg-3">$</span>
                        <input inputMode="decimal" value={autoCap ?? String(capDefault)} onChange={(e) => setAutoCap(e.target.value)} className="tabular w-full bg-transparent text-right outline-none" aria-label="Auto-renew cap" />
                      </span>
                    </label>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="border-t border-rule pt-2">
        {kind === "limit" && lt ? (
          <>
            {row("Notional", usd(lt.notional, false))}
            {row("Fills at once / rests", `${fmtSize(asset, lt.fills)} / ${fmtSize(asset, lt.rests)} ${asset}`)}
            {row("Cash it needs", usd(lt.cashNeeded, true))}
            {row("Most leverage resting", lev(lt.maxRestingLeverage))}
            {row("From your wallet", usd(lt.deposit, true), true)}
          </>
        ) : ro ? (
          <>
            {row("Closes", ro.size ? `${fmtSize(asset, ro.size)} ${asset}` : "—")}
            {row("Worst price", roLimit ? fmtPrice(asset, roLimit) : "—")}
          </>
        ) : q && col ? (
          <>
            {row("Notional", usd(q.notional, false))}
            {row("Entry (book)", fmtPrice(asset, q.entry))}
            {row("Margin", buying && w ? `${usd(q.without.margin, true)} → ${usd(w.margin, true)}` : usd(q.without.margin, true))}
            {row("Liquidation", buying && w ? `${q.without.liquidation != null ? fmtPrice(asset, q.without.liquidation) : "—"} → ${w.liquidation != null ? fmtPrice(asset, w.liquidation) : "none in range"}` : q.without.liquidation != null ? fmtPrice(asset, q.without.liquidation) : "none in range")}
            {buying && w && row("Protection", `${w.contracts} × ${cents(w.avgPrice)} = ${usd(w.cost, true)}`)}
            {row("Fee and spread", usd(q.fee + q.spread, true))}
            {row("From your wallet", usd(deposit, true), true)}
          </>
        ) : (
          <p className="py-2 text-[14px] text-fg-3">Enter a size.</p>
        )}
      </div>

      <div className="grid gap-2">
        <Button full arrow={!action.disabled} disabled={action.disabled} onClick={action.onClick}>
          {action.label}
        </Button>
        {action.hint && <p className="text-[13px] leading-snug text-fg-2">{action.hint}</p>}
        {note && (
          <p role="status" className={cx("text-[13px] leading-snug", note.tone === "bad" ? "text-fg" : "text-fg-2")}>
            <span className="label mr-2">{note.tone === "bad" ? "Not sent" : "Done"}</span>
            {note.text}{" "}
            {note.sig && (
              <a className="ulink" href={`https://explorer.solana.com/tx/${note.sig}?cluster=devnet`} target="_blank" rel="noreferrer">
                View transaction
              </a>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

/** Long / Short: the chosen side carries its direction colour, a faint tint and a coloured label (Agate's Pro) */
function SideToggle({ value, onChange }: { value: ProSide; onChange: (v: ProSide) => void }) {
  return (
    <div role="radiogroup" aria-label="Side" className="grid h-11 grid-cols-2 border border-rule-strong">
      {(["long", "short"] as const).map((s) => {
        const on = s === value;
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(s)}
            className={cx(
              "text-[15px] font-medium tracking-[-0.01em] transition-colors duration-200 ease-out",
              on ? (s === "long" ? "bg-up/10 text-up" : "bg-down/10 text-down") : "text-fg-2 hover:text-fg",
            )}
          >
            {s === "long" ? "Long" : "Short"}
          </button>
        );
      })}
    </div>
  );
}

function ToggleRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="grid">
        <span className="text-[15px] font-medium">{label}</span>
        {hint && <span className="text-[12px] text-fg-3">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}
