"use client";
import { useMemo, useState } from "react";
import { Button, Label, Rule, Segmented, Status } from "@/components/ui";
import { faucet, predict, summarize, useAccount } from "@/lib/account/mock";
import { cx } from "@/lib/cx";
import { outcomeValue } from "@/lib/engine/model";
import { MARKETS, SPREAD, YEAR_MS, type Asset } from "@/lib/engine/params";
import { clock, left, price as fmtPrice, usd } from "@/lib/format";
import { useNow } from "@/lib/now";
import { usePrices } from "@/lib/prices/store";
import { requestSignIn, useSession } from "@/lib/session";

const HOUR = 3600_000;
type Pick = { asset: Asset; strike: number; pick: "yes" | "no" };

/** five round strikes around the price */
function strikes(asset: Asset, px: number): number[] {
  const raw = px * MARKETS[asset].strikeStep * 0.4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * pow;
  const mid = Math.round(px / step) * step;
  return [2, 1, 0, -1, -2].map((i) => +(mid + i * step).toFixed(6));
}

const cents = (v: number) => `${Math.round(v * 100)}¢`;

export function PredictView() {
  const prices = usePrices();
  const now = useNow();
  const session = useSession();
  const account = useAccount();
  const [asset, setAsset] = useState<Asset>("SOL");
  const [sel, setSel] = useState<Pick | null>(null);
  const [amount, setAmount] = useState("20");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const px = prices[asset]?.price ?? 0;
  // the market open now closes at the next full hour (at least five minutes away)
  const expiry = now ? Math.ceil((now + 5 * 60_000) / HOUR) * HOUR : 0;
  const rows = useMemo(() => {
    if (!px || !now) return [];
    const tau = Math.max(0, expiry - now) / YEAR_MS;
    return strikes(asset, px).map((k) => {
      const v = outcomeValue("above", px, k, MARKETS[asset].sigma, tau);
      return { strike: k, yes: Math.min(0.99, Math.max(0.01, v + SPREAD)), no: Math.min(0.99, Math.max(0.01, 1 - v + SPREAD)) };
    });
  }, [asset, px, now, expiry]);

  const chosen = sel && sel.asset === asset ? rows.find((r) => r.strike === sel.strike) : undefined;
  const unit = chosen && sel ? chosen[sel.pick] : 0;
  const spend = Math.max(0, Number(amount) || 0);
  const contracts = unit ? Math.floor(spend / unit) : 0;
  const s = summarize(account, { SOL: prices.SOL?.price, BTC: prices.BTC?.price }, now);
  const mine = account.predictions;

  const buy = async () => {
    if (!sel || !chosen || contracts < 1) return;
    setBusy(true);
    setNote(null);
    try {
      const r = await predict({ asset, strike: sel.strike, expiry, pick: sel.pick, contracts, paid: unit });
      setNote({ tone: "ok", text: `${r.text}. It settles at ${clock(expiry)}.` });
    } catch (e) {
      setNote({ tone: "bad", text: e instanceof Error ? e.message : "The order did not go through." });
    } finally {
      setBusy(false);
    }
  };

  let action: { label: string; onClick?: () => void; hint?: string };
  if (session.status !== "in") action = { label: "Sign in to predict", onClick: requestSignIn, hint: "It takes an email, nothing else." };
  else if (!sel || !chosen) action = { label: "Pick Yes or No on a line", hint: "Each line is one question. Tap its Yes or No price." };
  else if (contracts < 1) action = { label: "Enter an amount", hint: `One contract costs ${cents(unit)}.` };
  else if (s.free < contracts * unit - 1e-6)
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
      hint: `This costs ${usd(contracts * unit, true)}. You have ${usd(Math.max(0, s.free), true)} free.`,
    };
  else action = { label: busy ? "Buying…" : `Buy ${sel.pick === "yes" ? "Yes" : "No"} for ${usd(contracts * unit, true)}`, onClick: busy ? undefined : buy };

  return (
    <div className="wrap grid gap-x-[clamp(32px,4.5vw,72px)] gap-y-10 pb-24 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:pt-10">
      <section className="min-w-0">
        <Label>Closes at {expiry ? clock(expiry) : "—"} · {now && expiry ? left(expiry - now) : "—"} left</Label>
        <h1 className="mt-4 max-w-[14ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">
          Where will {asset} be at {expiry ? clock(expiry) : "the hour"}?
        </h1>
        <p className="mt-5 max-w-[54ch] text-[15px] leading-snug text-fg-2">
          One question per line. A contract costs its price and pays $1 if you are right, nothing if you are wrong. A new set opens every hour and settles on the oracle price.
        </p>
        <div className="mt-8 max-w-[260px]">
          <Segmented
            label="Market"
            value={asset}
            onChange={(v) => {
              setAsset(v);
              setSel(null);
            }}
            options={[
              { value: "SOL", label: "SOL" },
              { value: "BTC", label: "BTC" },
            ]}
          />
        </div>

        <div className="mt-8 border-t border-rule-strong">
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-end gap-x-3 border-b border-rule py-2.5 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
            <Label>
              {asset} now {px ? fmtPrice(asset, px) : "—"}
            </Label>
            <Label>Yes</Label>
            <Label>No</Label>
          </div>
          {rows.length === 0 && <p className="border-b border-rule py-5 text-[15px] text-fg-2">Reading the price…</p>}
          {rows.map((r) => (
            <div key={r.strike} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-3 border-b border-rule py-2 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
              <span className="text-[17px] font-medium tracking-[-0.02em] text-fg">
                Above <span className="tabular">{fmtPrice(asset, r.strike)}</span>?
              </span>
              {(["yes", "no"] as const).map((p) => {
                const on = sel?.asset === asset && sel.strike === r.strike && sel.pick === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSel({ asset, strike: r.strike, pick: p })}
                    className={cx("tabular h-11 border text-left text-[16px] font-medium transition-colors duration-200 ease-out px-3", on ? "border-fg bg-fg text-bg" : "border-rule text-fg hover:border-fg")}
                  >
                    {cents(r[p])}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <h2 className="mt-16 text-title font-medium text-fg">Your open predictions</h2>
        <Rule strong className="mt-4" />
        {mine.length === 0 ? (
          <p className="border-b border-rule py-5 text-[15px] leading-snug text-fg-2">None yet. Pick Yes or No on a line above; results land in Portfolio history when the hour closes.</p>
        ) : (
          <ul>
            {mine.map((p) => (
              <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-b border-rule py-3.5">
                <span className="text-[15px] text-fg">
                  {p.pick === "yes" ? "Yes" : "No"}: {p.asset} above <span className="tabular">{fmtPrice(p.asset, p.strike)}</span> at {clock(p.expiry)}
                  <span className="text-fg-2">
                    {" "}
                    · {p.contracts} at {cents(p.paid)} · pays {usd(p.contracts)}
                  </span>
                </span>
                <span className="tabular font-mono text-[12px] text-fg-2">{now ? left(p.expiry - now) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Order" className="min-w-0 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:self-start">
        <Label>Your pick</Label>
        <p className={cx("mt-3 min-h-[3.2em] text-[22px] font-medium leading-[1.15] tracking-[-0.025em]", sel && chosen ? "text-fg" : "text-fg-3")}>
          {sel && chosen ? (
            <>
              {sel.pick === "yes" ? "Yes" : "No"}, {asset} will {sel.pick === "yes" ? "" : "not "}be above {fmtPrice(asset, sel.strike)} at {clock(expiry)}.
            </>
          ) : (
            "Nothing picked yet."
          )}
        </p>
        <div className="mt-6 flex items-end justify-between gap-4">
          <label htmlFor="spend" className="label text-fg-2">
            Amount
          </label>
        </div>
        <div className="mt-2 flex h-14 items-center border border-rule-strong focus-within:border-fg">
          <input
            id="spend"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            className="tabular h-full min-w-0 flex-1 bg-transparent px-4 text-[26px] font-medium tracking-[-0.03em] text-fg focus:outline-none"
          />
          <span className="label pr-4 text-fg-2">USDC</span>
        </div>
        <dl className="mt-5 border-t border-rule-strong">
          <Line k="Price per contract">{unit ? cents(unit) : "—"}</Line>
          <Line k="Contracts">{unit ? contracts : "—"}</Line>
          <Line k="You pay">{unit ? usd(contracts * unit, true) : "—"}</Line>
          <Line k="You get if right">{unit ? usd(contracts) : "—"}</Line>
        </dl>
        <Button full arrow className="mt-5" onClick={action.onClick} disabled={!action.onClick || busy}>
          {action.label}
        </Button>
        {action.hint && <p className="mt-2.5 text-[13px] leading-snug text-fg-2">{action.hint}</p>}
        {note && (
          <div className="enter mt-4 flex items-center gap-4 border-t border-rule pt-3">
            <Status tone={note.tone}>{note.tone === "ok" ? "Done" : "Not sent"}</Status>
            <span className="min-w-0 flex-1 text-[14px] leading-snug text-fg">{note.text}</span>
          </div>
        )}
      </section>
    </div>
  );
}

function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-3">
      <dt className="text-[14px] text-fg-2">{k}</dt>
      <dd className="tabular text-[17px] font-medium tracking-[-0.02em] text-fg">{children}</dd>
    </div>
  );
}
