"use client";
import Link from "next/link";
import { useState } from "react";
import { Arrow, Button, Label, Rule, Status, Switch } from "@/components/ui";
import { Odometer } from "@/components/ui/Odometer";
import { close, setAutoRoll, summarize, useAccount } from "@/lib/account/mock";
import type { AccountEvent } from "@/lib/account/types";
import { cx } from "@/lib/cx";
import type { Asset } from "@/lib/engine/params";
import { clock, left, pct, price as fmtPrice, size as fmtSize, usd, usdSigned } from "@/lib/format";
import { useNow } from "@/lib/now";
import { usePrices } from "@/lib/prices/store";
import { requestSignIn, useSession } from "@/lib/session";

const ASSETS: Asset[] = ["SOL", "BTC"];

export function PortfolioView() {
  const session = useSession();
  const account = useAccount();
  const prices = usePrices();
  const now = useNow();
  const px: Partial<Record<Asset, number>> = { SOL: prices.SOL?.price, BTC: prices.BTC?.price };
  const s = summarize(account, px, now);
  const positions = ASSETS.flatMap((a) => (account.positions[a] ? [account.positions[a]!] : []));
  const [closing, setClosing] = useState<Asset | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shut = async (asset: Asset) => {
    setClosing(asset);
    setError(null);
    try {
      await close(asset);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not close.");
    } finally {
      setClosing(null);
    }
  };

  if (session.status === "out")
    return (
      <Empty title="Sign in to see your account" text="Your equity, positions and protection show up here. Signing in takes an email, nothing else.">
        <Button arrow onClick={requestSignIn}>
          Sign in
        </Button>
      </Empty>
    );

  // how close the nearest liquidation is, in one word
  const rooms = positions.flatMap((p) => {
    const liq = s.liquidation[p.asset];
    const cur = px[p.asset];
    return liq !== null && liq !== undefined && cur ? [Math.abs(cur - liq) / cur] : [];
  });
  const nearest = rooms.length ? Math.min(...rooms) : null;
  const state = !positions.length ? { tone: "idle" as const, word: "No position" } : nearest !== null && nearest < 0.02 ? { tone: "bad" as const, word: "Close to liquidation" } : { tone: "ok" as const, word: "Safe" };

  return (
    <div className="wrap pb-24 pt-8 lg:pt-10">
      <div className="flex items-baseline justify-between gap-6">
        <Label>Equity</Label>
        <Status tone={state.tone}>{state.word}</Status>
      </div>
      <h1 className="mt-4 text-[clamp(3.5rem,1.6rem+7.4vw,8rem)] font-bold leading-[0.86] tracking-[-0.055em] text-fg">
        <Odometer value={usd(s.equity, true)} />
      </h1>
      <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 border-t border-rule-strong pt-5 sm:grid-cols-4">
        <Fig k="Margin used">{usd(s.marginUsed, true)}</Fig>
        <Fig k="Free to use">{usd(Math.max(0, s.free), true)}</Fig>
        <Fig k="USDC in account">{usd(account.usdc, true)}</Fig>
        <Fig k="Nearest liquidation">{nearest !== null ? `${pct(nearest)} away` : "—"}</Fig>
      </dl>

      {/* positions */}
      <SectionHead title="Positions" />
      {positions.length === 0 ? (
        <Hint text="No open position. Open a SOL or BTC perp, with or without protection.">
          <Link href="/trade/sol" className="group ulink inline-flex items-center gap-1.5 text-[15px] text-fg">
            Go to Trade <Arrow className="nudge inline-block size-[10px]" />
          </Link>
        </Hint>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-rule">
                {["Market", "Size", "Entry", "Price", "Result", "Liquidation", ""].map((h) => (
                  <th key={h} className="label py-2.5 pr-6 font-normal text-fg-2">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => {
                const cur = px[p.asset];
                const liq = s.liquidation[p.asset];
                const pnl = s.pnl[p.asset] ?? 0;
                const covered = account.protections.some((c) => c.asset === p.asset);
                return (
                  <tr key={p.asset} className="border-b border-rule align-baseline">
                    <td className="py-4 pr-6">
                      <span className="text-[17px] font-medium tracking-[-0.02em] text-fg">
                        {p.asset} {p.side}
                      </span>
                      <span className="mt-1 block text-[13px] text-fg-2">{covered ? "Protected" : "No protection"}</span>
                    </td>
                    <td className="tabular py-4 pr-6 text-[15px] text-fg">
                      {fmtSize(p.asset, p.size)} {p.asset}
                    </td>
                    <td className="tabular py-4 pr-6 text-[15px] text-fg">{fmtPrice(p.asset, p.entry)}</td>
                    <td className="tabular py-4 pr-6 text-[15px] text-fg">{cur ? fmtPrice(p.asset, cur) : "—"}</td>
                    <td className="tabular py-4 pr-6 text-[15px] text-fg">{usdSigned(pnl)}</td>
                    <td className="tabular py-4 pr-6 text-[15px] text-fg">
                      {liq !== null && liq !== undefined ? fmtPrice(p.asset, liq) : "none in range"}
                      {p.bareLiquidation !== null && covered && <span className="mt-1 block text-[13px] text-fg-2">{fmtPrice(p.asset, p.bareLiquidation)} without protection</span>}
                    </td>
                    <td className="py-4 text-right">
                      <Button variant="line" small onClick={() => shut(p.asset)} disabled={closing === p.asset}>
                        {closing === p.asset ? "Closing…" : "Close"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {error && <p className="mt-3 text-[14px] text-fg">{error}</p>}

      {/* protection */}
      <SectionHead title="Protection" />
      {account.protections.length === 0 ? (
        <Hint text={positions.length ? "Your position has no protection. Add it from the Trade ticket: switch Protect on and open more of the same position." : "Nothing protected yet. Protection is added on the Trade ticket, in the same signature as the position."} />
      ) : (
        <ul>
          {account.protections.map((c) => {
            const ms = c.expiry - now;
            const soon = ms < Math.max(60_000, c.term * 0.1);
            return (
              <li key={c.id} className="grid items-center gap-x-8 gap-y-3 border-b border-rule py-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <span className="text-[17px] font-medium tracking-[-0.02em] text-fg">
                    Pays {usd(c.contracts)} if {c.asset} is {c.kind} {fmtPrice(c.asset, c.strike)}
                  </span>
                  <span className="mt-1 block text-[13px] text-fg-2">
                    Checked at {clock(c.expiry)} · cost {usd(c.cost, true)}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <Status tone={soon ? "bad" : "ok"}>{soon ? "Ending soon" : "Active"}</Status>
                  <span className="tabular text-[15px] text-fg">{now ? left(ms) : "—"} left</span>
                </div>
                <label className="flex items-center gap-3 sm:justify-end">
                  <span className={cx("text-[14px]", c.autoRoll ? "text-fg" : "text-fg-2")}>{c.autoRoll ? "Renews by itself" : "Ends, no renewal"}</span>
                  <Switch label="Renew automatically" checked={c.autoRoll} onChange={(v) => setAutoRoll(c.id, v)} />
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {/* history */}
      <SectionHead title="History" />
      {account.events.length === 0 ? (
        <Hint text="Nothing has happened yet. Use Faucet at the top right to get test USDC, then open a position." />
      ) : (
        <ol>
          {account.events.slice(0, 40).map((e) => (
            <EventRow key={e.id} e={e} />
          ))}
        </ol>
      )}
    </div>
  );
}

function EventRow({ e }: { e: AccountEvent }) {
  const key = e.kind === "saved" || e.kind === "liquidated" || e.kind === "paid";
  return (
    <li className="enter grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-4 border-b border-rule py-3 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
      <span className="tabular font-mono text-[12px] text-fg-2">{clock(e.at)}</span>
      <span className={cx("text-[15px] leading-snug", key ? "font-medium text-fg" : "text-fg-2")}>{e.text}</span>
      {e.sig && <span className="font-mono text-[11px] text-fg-3 max-sm:col-start-2">{e.sig.slice(0, 13)}…</span>}
    </li>
  );
}

function Fig({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="label text-fg-2">{k}</dt>
      <dd className="tabular text-[clamp(1.25rem,0.9rem+1.1vw,1.75rem)] font-medium leading-none tracking-[-0.03em] text-fg">{children}</dd>
    </div>
  );
}

function SectionHead({ title }: { title: string }) {
  return (
    <>
      <h2 className="mt-16 text-title font-medium text-fg">{title}</h2>
      <Rule strong className="mt-4" />
    </>
  );
}

function Hint({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-b border-rule py-5">
      <p className="max-w-[62ch] text-[15px] leading-snug text-fg-2">{text}</p>
      {children}
    </div>
  );
}

function Empty({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="wrap pb-24 pt-16">
      <h1 className="max-w-[16ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">{title}</h1>
      <p className="mt-5 max-w-[52ch] text-lede text-fg-2">{text}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}
