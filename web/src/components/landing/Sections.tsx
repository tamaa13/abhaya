import Link from "next/link";
import { Arrow, Label, Rule } from "@/components/ui";
import { SIGMA_NOTE, SOURCE, type Fate, type Night } from "@/lib/evidence/oct10";
import { cents, lev, pct, price, size, usd } from "@/lib/format";

const utc = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const utcDay = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** a model value can be a fraction of a cent */
const fairPrice = (v: number) => (v < 0.01 ? "$" + v.toFixed(4) : cents(v));

/**
 * Everything under the hero: the problem in numbers, the product in two ideas, the same order priced twice (with the
 * protection spelled out so the cost can be checked), and the close. Every figure about 10 Oct 2025 is computed by
 * lib/evidence/oct10 from real prices and the shared margin engine; the copy follows whatever that returns.
 */
export function Sections({ n }: { n: Night }) {
  const q = n.quote;
  const p = n.protection;
  const a = n.asset;
  const liqAt = n.bare.liquidated ? utc(n.bars[n.bare.liquidated.i].t) : null;
  const lowAt = utc(n.bars[n.low.i].t);
  const drop = (n.low.price - n.price) / n.price;
  const back = minutesBack(n);
  const hours = Math.round(p.left / 3600);
  const fate = (f: Fate) => (f.liquidated ? `Liquidated ${utc(n.bars[f.liquidated.i].t)} UTC` : "Open");
  const expiry = `${utc(p.market.expiry * 1000)} UTC, ${utcDay(p.market.expiry * 1000)}`;
  const contract = `${a} ${p.market.side} ${price(a, p.market.strike)}`;
  const chance = p.fair < 0.0001 ? "under 0.01%" : pct(p.fair, p.fair < 0.01 ? 2 : 1);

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
            <Fact k={`${a}, 20:00 to ${lowAt} UTC`} v={pct(drop)}>
              From {price(a, n.price)} to {price(a, n.low.price)}, then most of the way back within the hour.
            </Fact>
            <Fact k={`A ${lev(n.leverage)} long opened at 20:00`} v={liqAt ? `Gone at ${liqAt}` : "Still open"}>
              {n.bare.liquidated ? (
                <>
                  Liquidated at {price(a, q.without.liquidation!)}.{back !== null ? ` The price was back above that level ${back} minutes later. The position was not.` : ""}
                </>
              ) : (
                <>Its liquidation price was {price(a, q.without.liquidation!)}.</>
              )}
            </Fact>
            <Fact k="The same long, with protection" v={n.covered.liquidated ? `Gone at ${utc(n.bars[n.covered.liquidated.i].t)}` : "Still open"}>
              Its liquidation price was {p.liquidation !== null ? price(a, p.liquidation) : "out of range"}. The low was {price(a, n.low.price)}.
              {n.covered.liquidated && n.bare.liquidated ? ` Protection bought ${Math.round((n.bars[n.covered.liquidated.i].t - n.bars[n.bare.liquidated.i].t) / 60000)} more minutes, not the night.` : ""}
            </Fact>
          </dl>
        </div>
        <p className="mt-10 max-w-[90ch] font-mono text-[11px] leading-relaxed text-fg-3">
          $19B: &ldquo;more than $19 billion&rdquo; of liquidations across crypto derivatives in 24 hours, CoinGlass&rsquo;s figure ($19.13 billion; it called it &ldquo;the largest liquidation event in crypto history&rdquo;), as reported by{" "}
          <a className="ulink text-fg-2 hover:text-fg" href="https://decrypt.co/343941/bitcoin-ethereum-dogecoin-down-record-19-billion-crypto-liquidations" target="_blank" rel="noreferrer">
            Decrypt, 11 Oct 2025
          </a>
          . Prices: {SOURCE}. Liquidation levels: this app&rsquo;s margin engine preview, not on-chain transactions.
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
              {lev(n.leverage)} {a} long, {size(a, q.size)} {a} ({usd(q.notional, true)}), 10 Oct 2025 20:00 UTC
            </Label>
            <Label>Without</Label>
            <Label className="text-fg">With protection</Label>
          </div>
          <Line k="Minimum margin" a={usd(q.without.margin, true)} b={usd(p.margin, true)} />
          <Line k="Liquidation price" a={price(a, q.without.liquidation!)} b={p.liquidation !== null ? price(a, p.liquidation) : "none"} />
          <Line k="Room before liquidation" a={pct(q.without.room!)} b={p.room !== null ? pct(p.room) : "—"} />
          <Line k={`Protection, for ${hours} hours`} a="—" b={`${usd(p.cost, true)} (${pct(p.cost / q.notional, 2)})`} />
          <Line k="After that night" a={fate(n.bare)} b={fate(n.covered)} />
        </div>

        {/* what the protection was, so the cost can be checked */}
        <div className="mt-12 grid gap-x-[clamp(32px,6vw,96px)] gap-y-8 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)]">
          <div>
            <h3 className="text-title font-medium text-fg">What that {usd(p.cost, true)} bought</h3>
            <p className="mt-3 max-w-[36ch] text-[14px] leading-snug text-fg-2">
              The ticket picks the cheapest listed strike that moves liquidation {pct(q.targetRoom, 0)} further away, and buys the fewest contracts that do it.
              {n.overCap ? " At that evening's quote this one costs more than the 1% a day the ticket pre-selects, so it would have been picked by hand." : ""}
            </p>
          </div>
          <dl className="border-t border-rule">
            <Audit k="Contract">
              “{contract} at {expiry}”. Each pays $1 if {a} is {p.market.side} {price(a, p.market.strike)} then, nothing otherwise.
            </Audit>
            <Audit k="How many">
              {p.contracts}, so it pays {usd(p.contracts)} at most. {p.sizedBy === "room" ? `The fewest that move liquidation ${pct(q.targetRoom, 0)} further away.` : p.sizedBy === "margin" ? "The fewest that make the order admissible." : "The most the ticket buys at one strike."}
            </Audit>
            <Audit k="Price paid">
              {usd(p.cost, true)} in all: {p.fills.map((f) => `${f.size} at ${cents(f.price)}`).join(", ")}. That is the market maker&rsquo;s offer at that price, from its own quote rule.
            </Audit>
            <Audit k="Model value">
              {fairPrice(p.fair)} each. At {pct(n.sigma, 1)} volatility (30-day realized, up to the event) the model gave “{contract} in {hours} hours” a chance of {chance}.
              {p.fair < p.avgPrice / 2 ? " Most of what was paid is the market maker's minimum quote and spread, not that chance." : ""}
            </Audit>
          </dl>
        </div>

        {n.alternatives.length > 1 && (
          <div className="mt-12 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <caption className="label pb-3 text-left text-fg-2">Every strike listed that evening, priced by the same rule</caption>
              <thead>
                <tr className="border-y border-rule">
                  {["Strike", "Contracts", "Cost", "Minimum margin", "Liquidation", "After that night"].map((h) => (
                    <th key={h} className="label py-2.5 pr-6 font-normal text-fg-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {n.alternatives.map(({ protection: o, fate: f }) => (
                  <tr key={o.market.id} className="border-b border-rule">
                    <td className="tabular py-3 pr-6 text-[15px] text-fg">
                      {o.market.side} {price(a, o.market.strike)}
                      {o === p && <span className="ml-2 text-[13px] text-fg-2">picked: cheapest</span>}
                    </td>
                    <td className="tabular py-3 pr-6 text-[15px] text-fg">{o.contracts}</td>
                    <td className="tabular py-3 pr-6 text-[15px] text-fg">{usd(o.cost, true)}</td>
                    <td className="tabular py-3 pr-6 text-[15px] text-fg">{usd(o.margin, true)}</td>
                    <td className="tabular py-3 pr-6 text-[15px] text-fg">{o.liquidation !== null ? price(a, o.liquidation) : "none"}</td>
                    <td className="py-3 pr-6 text-[15px] text-fg">{fate(f)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-6 max-w-[78ch] text-[14px] leading-snug text-fg-2">
          Protection moves liquidation away. It does not remove it: a deeper or longer fall can still reach the lower line, and the protection has a cost every time it is renewed.
        </p>
        <p className="mt-4 max-w-[90ch] font-mono text-[11px] leading-relaxed text-fg-3">
          These figures are the margin engine&rsquo;s preview of that evening, not on-chain transactions. Strikes: the keeper&rsquo;s listing rule at that price. Prices paid: the market maker&rsquo;s quote rule. Volatility: {SIGMA_NOTE}.
        </p>
      </section>

      {/* the close: the one action again, and what this is */}
      <section data-ground="night" className="grain relative">
        <div className="wrap section-y">
          <h2 className="max-w-[12ch] text-head font-bold leading-[0.95] tracking-[-0.045em] text-fg">Try it with test money.</h2>
          <p className="mt-6 max-w-[44ch] text-[15px] leading-snug text-fg-2">Sign in with an email, take test USDC from the faucet, and open a protected position. It runs on Solana devnet.</p>
          <Link href="/trade/sol" className="group mt-8 inline-flex h-13 items-center gap-10 bg-fg px-5 text-[15px] font-medium text-bg transition-colors duration-200 ease-out hover:bg-fg/85">
            Open the app <Arrow className="nudge inline-block size-[11px]" />
          </Link>
        </div>
        <footer className="wrap border-t border-rule py-6">
          <span className="text-[14px] text-fg-2">Abhaya runs on Solana devnet with test USDC. Nothing here is real money.</span>
        </footer>
      </section>
    </div>
  );
}

/** minutes from the bare liquidation until the price closed back above that level (after the night's low) */
function minutesBack(n: Night): number | null {
  const liq = n.bare.liquidated;
  const level = n.quote.without.liquidation;
  if (!liq || level === null) return null;
  for (let i = Math.max(liq.i + 1, n.low.i + 1); i < n.bars.length; i += 1) if (n.bars[i].close > level) return Math.round((n.bars[i].t - n.bars[liq.i].t) / 60000);
  return null;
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

function Audit({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-1 border-b border-rule py-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="label pt-0.5 text-fg-2">{k}</dt>
      <dd className="max-w-[68ch] text-[15px] leading-snug text-fg">{children}</dd>
    </div>
  );
}
