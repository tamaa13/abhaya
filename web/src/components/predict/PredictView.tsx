"use client";
import { useMemo, useState, useRef } from "react";
import { Button, Label, Rule, Segmented, Status } from "@/components/ui";
import { client, outcomeDeposit, settleState, summarize, useAccount, useVenue } from "@/lib/client";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { clock, left, price as fmtPrice, usd } from "@/lib/format";
import { requestSignIn, useSession } from "@/lib/session";
import { take, type Level, type OutcomeMarket } from "@/lib/venue/sim";

type Pick = { id: string; pick: "yes" | "no" };

const cents = (v: number) => `${Math.round(v * 100)}¢`;

/** how many contracts `budget` buys walking the levels, and what they cost */
function afford(levels: readonly Level[], budget: number): { contracts: number; cost: number; limit: number | null } {
  let contracts = 0;
  let cost = 0;
  let limit: number | null = null;
  for (const l of levels) {
    const n = Math.min(l.size, Math.floor((budget - cost) / l.price + 1e-9));
    if (n <= 0) break;
    contracts += n;
    cost += n * l.price;
    limit = l.price;
  }
  return { contracts, cost, limit };
}

export function PredictView() {
  const venue = useVenue();
  const session = useSession();
  const account = useAccount();
  const [asset, setAsset] = useState<Asset>("SOL");
  const [sel, setSel] = useState<Pick | null>(null);
  const [amount, setAmount] = useState("20");
  const [busy, setBusy] = useState(false);
  // set at the click itself, before React re-renders the disabled button: a double click cannot send twice
  const sending = useRef(false);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const px = venue.price[asset] ?? 0;
  // the hourly set open now: the nearest hour that is still more than five minutes away
  const rows = useMemo(() => {
    const hourly = venue.markets[asset].filter((m) => m.series === "predict-hourly" && m.expiry - venue.now > 300);
    const expiry = hourly.length ? Math.min(...hourly.map((m) => m.expiry)) : 0;
    return hourly
      .filter((m) => m.expiry === expiry)
      .sort((a, b) => b.strike - a.strike)
      .map((m) => {
        const book = venue.book(m);
        // buying No at q is selling Yes at 1 − q: the No side is the Yes bids, seen from the other end
        const no = book.bids.map((l) => ({ price: 1 - l.price, size: l.size }));
        return { market: m, yes: book.asks, no };
      });
  }, [venue, asset]);
  const expiry = rows[0]?.market.expiry ?? 0;

  const chosen = sel ? rows.find((r) => r.market.id === sel.id) : undefined;
  const levels = chosen && sel ? chosen[sel.pick] : [];
  const budget = Math.max(0, Number(amount) || 0);
  const buy = afford(levels, budget);
  const s = summarize(account, venue);
  // (paid in cash: contracts already held do not count towards it, see outcomeDeposit)
  const deposit = buy.limit !== null && buy.contracts > 0 ? outcomeDeposit(s.withdrawable, buy.contracts, buy.limit) : 0;
  const mine = account.legs.filter((l) => l.market.series === "predict-hourly");

  const submit = async (m: OutcomeMarket) => {
    if (!sel || buy.contracts < 1 || buy.limit === null || sending.current) return;
    sending.current = true;
    setBusy(true);
    setNote(null);
    try {
      const r = await client.buyOutcome({ market: m, pick: sel.pick, contracts: buy.contracts, limit: buy.limit, deposit });
      setNote({ tone: "ok", text: `${r.text}. It settles at ${clock(m.expiry * 1000)}.` });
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

  let action: { label: string; onClick?: () => void; hint?: string };
  if (session.status !== "in") action = { label: "Sign in to predict", onClick: requestSignIn, hint: "It takes an email, nothing else." };
  else if (!sel || !chosen) action = { label: "Pick Yes or No on a line", hint: "Each line is one question. Tap its Yes or No price." };
  else if (!levels.length) action = { label: "No offer on that side right now", hint: "The market maker is not quoting this side. Try the other, or another line." };
  else if (buy.contracts < 1) action = { label: "Enter an amount", hint: `One contract costs ${cents(levels[0].price)}.` };
  else if (account.wallet < deposit - 1e-6) action = { label: busy ? "Sending test USDC…" : "Get test USDC", onClick: busy ? undefined : drip, hint: `This costs ${usd(buy.cost, true)}. Your wallet holds ${usd(account.wallet, true)}.` };
  else action = { label: busy ? "Buying…" : `Buy ${sel.pick === "yes" ? "Yes" : "No"} for ${usd(buy.cost, true)}`, onClick: busy ? undefined : () => submit(chosen.market) };

  return (
    <div className="wrap grid gap-x-[clamp(32px,4.5vw,72px)] gap-y-10 pb-24 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] lg:pt-10">
      <section className="min-w-0">
        <Label>
          Closes at {expiry ? clock(expiry * 1000) : "—"} · {expiry ? left((expiry - venue.now) * 1000) : "—"} left
        </Label>
        <h1 className="mt-4 max-w-[14ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">
          Where will {asset} be at {expiry ? clock(expiry * 1000) : "the hour"}?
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
          {rows.length === 0 && <p className="border-b border-rule py-5 text-[15px] text-fg-2">{px ? "The next hourly set is being listed." : "Reading the price…"}</p>}
          {rows.map((r) => (
            <div key={r.market.id} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-3 border-b border-rule py-2 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
              <span className="text-[17px] font-medium tracking-[-0.02em] text-fg">
                Above <span className="tabular">{fmtPrice(asset, r.market.strike)}</span>?
              </span>
              {(["yes", "no"] as const).map((p) => {
                const on = sel?.id === r.market.id && sel.pick === p;
                const top = r[p][0];
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={on}
                    disabled={!top}
                    onClick={() => setSel({ id: r.market.id, pick: p })}
                    className={cx("tabular h-11 border px-3 text-left text-[16px] font-medium transition-colors duration-200 ease-out disabled:cursor-not-allowed", on ? "border-fg bg-fg text-bg" : top ? "border-rule text-fg hover:border-fg" : "border-rule text-fg-3")}
                  >
                    {top ? cents(top.price) : "—"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mt-3 font-mono text-[11px] leading-relaxed text-fg-3">Prices are the best offer on the book. A dash means the market maker is not quoting that side.</p>

        <h2 className="mt-16 text-title font-medium text-fg">Your open predictions</h2>
        <Rule strong className="mt-4" />
        {mine.length === 0 ? (
          <p className="border-b border-rule py-5 text-[15px] leading-snug text-fg-2">None yet. Pick Yes or No on a line above; results land in Portfolio history when the hour closes.</p>
        ) : (
          <ul>
            {mine.map((l) => {
              const n = Math.abs(l.qty);
              const st = settleState(l, venue.now, (x) => fmtPrice(l.market.asset, x), (x) => usd(x));
              return (
                <li key={l.market.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-b border-rule py-3.5">
                  <span className="text-[15px] text-fg">
                    {l.qty > 0 ? "Yes" : "No"}: {l.market.asset} above <span className="tabular">{fmtPrice(l.market.asset, l.market.strike)}</span> at {clock(l.market.expiry * 1000)}
                    <span className="text-fg-2">
                      {" "}
                      · {n} contracts · paid {usd(l.cost, true)} · pays {usd(n)}
                    </span>
                    {st.state !== "open" && <span className="mt-1 block text-[13px] text-fg">{st.text}</span>}
                  </span>
                  <span className="tabular font-mono text-[12px] text-fg-2">{st.state === "open" ? left((l.market.expiry - venue.now) * 1000) : st.state === "settling" ? "Settling…" : "Settled"}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Order" className="min-w-0 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:self-start">
        <Label>Your pick</Label>
        <p className={cx("mt-3 min-h-[3.2em] text-[22px] font-medium leading-[1.15] tracking-[-0.025em]", sel && chosen ? "text-fg" : "text-fg-3")}>
          {sel && chosen ? (
            <>
              {sel.pick === "yes" ? "Yes" : "No"}, {asset} will {sel.pick === "yes" ? "" : "not "}be above {fmtPrice(asset, chosen.market.strike)} at {clock(expiry * 1000)}.
            </>
          ) : (
            "Nothing picked yet."
          )}
        </p>
        <div className="mt-6">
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
          <Line k="Price per contract">{buy.contracts ? cents(buy.cost / buy.contracts) : levels[0] ? cents(levels[0].price) : "—"}</Line>
          <Line k="Contracts">{levels.length ? buy.contracts : "—"}</Line>
          <Line k="You pay">{buy.contracts ? usd(buy.cost, true) : "—"}</Line>
          <Line k="You get if right">{buy.contracts ? usd(buy.contracts) : "—"}</Line>
        </dl>
        {levels.length > 0 && take(levels, Infinity).filled <= buy.contracts && buy.contracts > 0 && <p className="mt-2 text-[12px] leading-snug text-fg-2">That is everything on offer on this side right now.</p>}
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
