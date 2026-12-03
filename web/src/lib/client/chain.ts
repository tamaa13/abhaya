"use client";
// DEVNET CLIENT: the same interface as the mock (./types.ts), against the Abhaya program on Solana devnet.
//   reads   /api/rpc (a read-only proxy to the server's RPC endpoint): Config, the oracle accounts, every Market,
//           the owner's margin account and USDC token account, decoded by lib/chain/read.ts
//   writes  built by lib/chain/tx.ts with the relay as fee payer, signed by the owner (lib/session), sent through
//           /api/relay. The owner never needs SOL.
// The margin maths the pages show is still the shared engine's preview; the program decides.

import { Connection, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { Program } from "@anchor-lang/core";
import { MARKET_SIZE, PROGRAM_ID, USDC, configPda, usdcAccountOf, userPda, type Abhaya } from "@/lib/chain/program";
import { assetRisk, bookOf, chainAccount, chainMarket, fees as readFees, programFor, readOracle, type AssetRisk, type ChainAccount, type ChainMarket, type OracleRead, liveMarket, perpStats } from "@/lib/chain/read";
import { rollEvents, type Skipped } from "@/lib/chain/events";
import { rollPlan } from "./rollPlan";
import { mayAsk, nextAsk, readAnswer, type SettleAnswer, type SettleHelp } from "./settleHelp";
import { recoverTerms, settleEvents, settledLine, type SettleEvent, type Terms } from "@/lib/chain/settlements";
import { ExpiredError, RefusedError, relayDeps, sendThroughRelay } from "@/lib/chain/send";
import { assemble, deposit, faucet, initUser, marginAccounts, outcomeOrder, perpOrder, placeOrder, placeProtected, setAutoRoll, withdraw, type Ctx } from "@/lib/chain/tx";
import { DEFAULT_MARGIN_PARAMS } from "@/lib/engine/margin";
import { ASSETS, FALLBACK_SIGMA, LIQ_FEE, TAKER_FEE, rollCeiling, type Asset } from "@/lib/engine/params";
import { clock, price as fmtPrice, size as fmtSize, usd, when } from "@/lib/format";
import { feed } from "@/lib/prices/store";
import { getSigner } from "@/lib/session";
import type { Book, OutcomeMarket } from "@/lib/venue/sim";
import { EMPTY_ACCOUNT, type AbhayaClient, type AccountEvent, type AccountState, type EventKind, type OpenOrder, type OutcomeOrder, type Receipt, type Venue } from "./types";
import { rollWindow } from "@/lib/engine/quote";
import { health, protectionOf, skippedLine, summarize, type Health } from "./view";

export const FAUCET_AMOUNT = 1000;
// How often the chain is read. Every read costs the RPC plan this runs on (a program-account scan ten credits, any
// other call one), and one tab used to spend 3,000 an hour whether or not anyone was looking at it (3 Dec 2026):
//   the beat      the venue's four accounts, and the account's own when signed in: every 2.5 s while the page is
//                 being used, every 10 s once nobody has touched it for 45 s, every 30 s after five minutes
//   the books     every outcome market already known, re-read by address (one call, one credit): every 30 s
//   the scan      which markets exist (ten credits): every 5 minutes (10 on a page left alone), when the tab comes
//                 back, and at once when a market the account holds is not among those known
//   the config    the risk parameters: every 10 minutes
//   the history   the account's own transactions, when signed in: every minute
// A tab in the background reads nothing at all, and reads everything once when it is looked at again.
const BEAT_MS = 2_500;
const IDLE_BEAT_MS = 10_000;
const IDLE_AFTER_MS = 45_000;
const LEFT_BEAT_MS = 30_000;
const LEFT_AFTER_MS = 300_000;
const TOCK_MS = 30_000;
const SCAN_EVERY = 10; // tocks
const CONFIG_EVERY = 20;
const HISTORY_EVERY = 2;
const EMPTY_BOOK: Book = { bids: [], asks: [] };

type State = {
  /** the relay's key, once /api/relay has answered */
  relay: PublicKey | null;
  risk: Record<Asset, AssetRisk> | null;
  fees: { taker: number; liquidation: number };
  oracle: Record<Asset, OracleRead | null>;
  /** every market account, by address */
  markets: Map<string, ChainMarket>;
  /** the signed-in owner's margin account (null: not created yet) and wallet USDC */
  owner: string | null;
  user: ChainAccount | null;
  wallet: number;
  events: AccountEvent[];
  /** the last read failed (shown as a status, never thrown) */
  stale: boolean;
  /** the latest skipped renewal per leg (by its market's address), read from the keeper's transactions */
  skips: Record<string, Skipped>;
};

let state: State = { relay: null, risk: null, fees: { taker: TAKER_FEE, liquidation: LIQ_FEE }, oracle: { SOL: null, BTC: null }, markets: new Map(), owner: null, user: null, wallet: 0, events: [], stale: false, skips: {} };
let version = 0;
const subs = new Set<() => void>();
let connection: Connection | null = null;
let program: Program<Abhaya> | null = null;
let timers: ReturnType<typeof setInterval>[] = [];

/** until when (ms) reads ask the proxy for what is true now, not what it read a second ago: just after a send */
let freshUntil = 0;
const conn = () =>
  (connection ??= new Connection(`${window.location.origin}/api/rpc`, {
    commitment: "confirmed",
    fetch: (input, init) => fetch(input, Date.now() < freshUntil ? { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), "x-abhaya-fresh": "1" } } : init),
  }));
const prog = () => (program ??= programFor(conn()));
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  version += 1;
  subs.forEach((f) => f());
}

// ── events: this browser's own log per owner (the chain keeps events in transaction logs, not in an account) ────────
const eventsKey = (owner: string) => `abhaya-devnet-events-${owner}`;
const rid = () => Math.random().toString(36).slice(2, 10);
function loadEvents(owner: string): AccountEvent[] {
  try {
    return JSON.parse(localStorage.getItem(eventsKey(owner)) ?? "[]") as AccountEvent[];
  } catch {
    return [];
  }
}
/** one line of history. `at`: when it happened, if that is not now (read back from the chain); a line for a
 *  transaction and kind that is already there is not added twice. */
function note(kind: EventKind, text: string, sig?: string, at: number = Date.now()) {
  if (!state.owner) return;
  if (sig && state.events.some((e) => e.sig === sig && e.kind === kind && e.text === text)) return;
  const events = [{ id: rid(), at, kind, text, sig }, ...state.events].sort((a, b) => b.at - a.at).slice(0, 200);
  try {
    localStorage.setItem(eventsKey(state.owner), JSON.stringify(events));
  } catch {}
  set({ events });
}

// ── what this browser remembers besides the history ─────────────────────────────────────────────────────────────────
// The contracts it has seen the account hold (so a settlement read back later can say what was held), and which of the
// account's transactions it has already read for settlements. Both are conveniences: without them the history is still
// rebuilt from the chain, with the market's terms found again from its address.
type KnownLeg = Terms & { qty: number };
const legsKey = (owner: string) => `abhaya-devnet-legs-${owner}`;
const readKey = (owner: string) => `abhaya-devnet-read-${owner}`;
const load = <T,>(key: string, empty: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? empty;
  } catch {
    return empty;
  }
};
const save = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};
let legsMemo = "";
function rememberLegs(owner: string, legs: ChainAccount["legs"]) {
  const sig = legs.map((l) => `${l.market.id}:${l.qty}`).join("|");
  if (sig === legsMemo) return;
  legsMemo = sig;
  const known = load<Record<string, KnownLeg>>(legsKey(owner), {});
  for (const l of legs) known[l.market.id] = { asset: l.market.asset, side: l.market.side, strike: l.market.strike, expiry: l.market.expiry, qty: l.qty };
  // (the 80 that end last are kept)
  const kept = Object.entries(known)
    .sort((a, b) => b[1].expiry - a[1].expiry)
    .slice(0, 80);
  save(legsKey(owner), Object.fromEntries(kept));
}

// ── reads ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** the risk parameters and the relay's key (rarely change) */
async function readConfig() {
  const p = prog();
  if (!state.relay) {
    const r = (await (await fetch("/api/relay")).json()) as { feePayer?: string };
    if (r.feePayer) state = { ...state, relay: new PublicKey(r.feePayer) };
  }
  const cfg = await p.account.config.fetch(configPda());
  set({ risk: { SOL: assetRisk(cfg, 0), BTC: assetRisk(cfg, 1) }, fees: readFees(cfg) });
}
/** which markets exist: the scan of the program's Market accounts (the dear call: see the timings above) */
async function scan() {
  const p = prog();
  const all = await conn().getProgramAccounts(PROGRAM_ID, { filters: [{ dataSize: MARKET_SIZE }] });
  const markets = new Map<string, ChainMarket>();
  for (const a of all) markets.set(a.pubkey.toBase58(), chainMarket(a.pubkey, p.coder.accounts.decode("market", a.account.data)));
  set({ markets, stale: false });
}
/** the outcome markets already known, read again by address: their books and their settlements, for one credit a
 *  hundred. One that is no longer there has been closed. */
async function books() {
  const p = prog();
  const known = [...state.markets.values()].filter((m) => m.kind === "outcome").map((m) => m.address);
  if (!known.length) return;
  const markets = new Map(state.markets);
  for (let i = 0; i < known.length; i += 100) {
    const part = known.slice(i, i + 100);
    const infos = await conn().getMultipleAccountsInfo(part);
    infos.forEach((info, k) => {
      const id = part[k].toBase58();
      if (info) markets.set(id, chainMarket(part[k], p.coder.accounts.decode("market", info.data)));
      else markets.delete(id);
    });
  }
  set({ markets, stale: false });
}
let tocks = 0;
/** everything that is not the beat, each part when it is due. `all`: every part now (the first read, and a tab that
 *  has come back). */
async function slow(all = false) {
  const n = tocks;
  tocks += 1;
  try {
    if (all || !state.risk || n % CONFIG_EVERY === 0) await readConfig();
    // (a market the account holds that is not among those known: the list is out of date)
    const missing = (state.user?.legs ?? []).some((l) => !state.markets.has(l.market.id));
    if (all || !state.markets.size || missing || n % (left() ? SCAN_EVERY * 2 : SCAN_EVERY) === 0) await scan();
    else await books();
  } catch {
    set({ stale: true });
  }
  if (all || n % HISTORY_EVERY === 0) {
    void watchRenewals();
    void watchSettlements();
  }
}

// ── settlements: what became of the contracts the account held, read from the chain's history ───────────────────────
// A market settles and the keeper pays the account out and closes the market, whether or not this browser is open.
// The program says it in events (lib/chain/settlements.ts): Claimed is in a transaction that touches the account, so
// the account's own history has it; Settled is in the market's. One line of history per claim, with its transaction.
let readingSettlements = false;
async function settledOf(market: string): Promise<Extract<SettleEvent, { kind: "settled" }> | null> {
  // (the market's last transactions: its settlement is a few before its claims and its closing)
  const sigs = await conn().getSignaturesForAddress(new PublicKey(market), { limit: 25 });
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await conn().getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    for (const e of settleEvents(tx?.meta?.logMessages)) if (e.kind === "settled" && e.market === market) return e;
  }
  return null;
}
async function watchSettlements() {
  const owner = state.owner;
  if (!owner || readingSettlements) return;
  readingSettlements = true;
  try {
    const account = userPda(new PublicKey(owner)).toBase58();
    const sigs = await conn().getSignaturesForAddress(new PublicKey(account), { limit: 30 });
    const read = new Set(load<string[]>(readKey(owner), []));
    // oldest first, a few each round (a browser that has never read this account's history catches up over a minute)
    const fresh = sigs.filter((s) => !s.err && !read.has(s.signature)).reverse().slice(0, 8);
    for (const s of fresh) {
      const tx = await conn().getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx) continue; // (not served yet: it is read next round)
      if (state.owner !== owner) return;
      const events = settleEvents(tx.meta?.logMessages);
      for (const e of events) {
        if (e.kind !== "claimed" || e.user !== account) continue;
        const known = load<Record<string, KnownLeg>>(legsKey(owner), {})[e.market];
        const live = state.markets.get(e.market);
        // the settlement: in the same transaction, on the market account while it exists, else in the market's history
        let st = events.find((x): x is Extract<SettleEvent, { kind: "settled" }> => x.kind === "settled" && x.market === e.market) ?? null;
        if (!st && live?.outcome && live.settle) st = { kind: "settled", market: e.market, price: live.settle.price, publishTime: live.settle.publishTime, expiry: live.outcome.expiry, yes: false, late: live.settle.late };
        if (!st) st = await settledOf(e.market);
        const terms: Terms | null = known
          ? { asset: known.asset, side: known.side, strike: known.strike, expiry: known.expiry }
          : live?.outcome
            ? { asset: live.outcome.asset, side: live.outcome.side, strike: live.outcome.strike, expiry: live.outcome.expiry }
            : st
              ? await recoverTerms(e.market, st.expiry, st.price)
              : null;
        if (state.owner !== owner) return;
        const line = settledLine({ terms, settle: st ? { price: st.price, lag: st.publishTime - st.expiry, late: st.late } : null, held: known?.qty ?? null, payout: e.payout }, { price: fmtPrice, usd: (v) => usd(v, true), when: (ms) => when(ms) });
        note(e.payout > 0 ? "paid" : "expired", line, s.signature, (s.blockTime ?? Math.floor(Date.now() / 1000)) * 1000);
      }
      read.add(s.signature);
      save(readKey(owner), [...read].slice(-300));
    }
  } catch {
    /* the RPC did not answer: next round */
  } finally {
    readingSettlements = false;
  }
}

// ── renewals: what the keeper did with the legs that asked to be renewed ────────────────────────────────────────────
// The program says it in events (ProtectionRolled, RollSkipped), which live in the keeper's transaction logs. They are
// read only while it matters: a leg with auto-renew on is inside its renewal window (or one that was has just gone).
const seenRenewals = new Set<string>();
let watching = new Set<string>();
async function watchRenewals() {
  const owner = state.owner;
  const u = state.user;
  if (!owner || !u) return;
  const now = Math.floor(Date.now() / 1000);
  const near = u.legs.filter((l) => (l.roll ?? 0) > 0 && l.market.expiry > now && l.market.expiry - now < rollWindow(l.market.series) + 600).map((l) => l.market.id);
  const gone = [...watching].some((id) => !u.legs.some((l) => l.market.id === id));
  if (!near.length && !gone) return;
  watching = new Set(near);
  try {
    const account = userPda(new PublicKey(owner));
    const sigs = await conn().getSignaturesForAddress(account, { limit: 12 });
    const skips = { ...state.skips };
    let changed = false;
    for (const s of sigs.reverse()) {
      if (s.err || seenRenewals.has(s.signature)) continue;
      seenRenewals.add(s.signature);
      const tx = await conn().getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      for (const e of rollEvents(tx?.meta?.logMessages)) {
        if (e.user !== account.toBase58()) continue;
        changed = true;
        if (e.kind === "rolled") {
          delete skips[e.oldMarket];
          const next = state.markets.get(e.newMarket)?.outcome;
          note("rolled", `Protection renewed${next ? ` until ${when(next.expiry * 1000)} at ${fmtPrice(next.asset, next.strike)}` : ""}. Cost ${usd(e.premium, true)}.`, s.signature);
        } else {
          // one line in the history per leg and reason, however many times the keeper retries; the row shows the latest
          const before = skips[e.oldMarket];
          skips[e.oldMarket] = { reason: e.reason, est: e.est, cap: e.cap, at: (s.blockTime ?? now) * 1000 };
          if (!before || before.reason !== e.reason) {
            const m = state.markets.get(e.oldMarket)?.outcome;
            note("skipped", skippedLine(skips[e.oldMarket], m?.expiry ?? now, now, (x) => usd(x, true), clock), s.signature);
          }
        }
      }
    }
    if (changed) set({ skips });
  } catch {
    // (a busy RPC: the next slow read tries again)
  }
}

async function fast() {
  const risk = state.risk;
  if (!risk) return;
  try {
    const p = prog();
    const owner = state.owner ? new PublicKey(state.owner) : null;
    // Two reads. The venue's four accounts are the same call from every visitor, so the proxy answers most of them
    // from memory; the account's own (with the books its positions depend on: its legs' markets) is asked only when
    // someone is signed in.
    const venueKeys: PublicKey[] = [risk.SOL.oracle, risk.BTC.oracle, risk.SOL.perpMarket, risk.BTC.perpMarket];
    const mineKeys: PublicKey[] = owner ? [userPda(owner), usdcAccountOf(owner), ...(state.user?.legMarkets ?? [])] : [];
    const [venue, mine] = await Promise.all([conn().getMultipleAccountsInfo(venueKeys), mineKeys.length ? conn().getMultipleAccountsInfo(mineKeys) : Promise.resolve([])]);
    const oracle = { SOL: venue[0] ? readOracle(venue[0].data) : null, BTC: venue[1] ? readOracle(venue[1].data) : null };
    const markets = new Map(state.markets);
    const market = (key: PublicKey, info: (typeof venue)[number]) => {
      if (info) markets.set(key.toBase58(), chainMarket(key, p.coder.accounts.decode("market", info.data)));
    };
    market(venueKeys[2], venue[2]);
    market(venueKeys[3], venue[3]);
    for (let i = 2; i < mineKeys.length; i += 1) market(mineKeys[i], mine[i]);
    let user: ChainAccount | null = null;
    let wallet = 0;
    if (owner) {
      if (mine[0]) user = chainAccount(p.coder.accounts.decode("userAccount", mine[0].data), risk, markets);
      // an SPL token account holds its amount as a u64 at offset 64
      if (mine[1] && mine[1].data.length >= 72) wallet = Number(new DataView(mine[1].data.buffer, mine[1].data.byteOffset).getBigUint64(64, true)) / USDC;
    }
    const before = state.user;
    // (the chart follows the oracle the program reads, whether or not the outside price source answers)
    for (const a of ASSETS) if (oracle[a] && oracle[a]!.publishTime !== state.oracle[a]?.publishTime) feed(a, oracle[a]!.price);
    if (owner && state.owner && owner.toBase58() === state.owner) readFor = state.owner;
    set({ oracle, markets, user, wallet, stale: false });
    noteSettleable(markets, oracle);
    if (state.owner && user) rememberLegs(state.owner, user.legs);
    if (before && user) diff(before, user);
    helpSettle();
  } catch {
    set({ stale: true });
  }
}

/** a market as it can be traded right now: resting orders whose time has run out are not in its book (program v0.5) */
function marketNow(id: string): ChainMarket | undefined {
  const m = state.markets.get(id);
  return m ? liveMarket(m, Math.floor(Date.now() / 1000)) : undefined;
}

/** what the accounts say about upkeep right now (view.ts health) */
export function chainHealth(nowSec: number): Health {
  const perps = [];
  const outcomes = [];
  for (const raw of state.markets.values()) {
    // (quotes whose time has run out do not count: a book of expired quotes is a paused book)
    const m = liveMarket(raw, nowSec);
    if (m.kind === "perp") perps.push({ asset: m.asset, bids: m.bids.length, asks: m.asks.length, lastFundingTs: m.lastFundingTs });
    else if (m.outcome) outcomes.push({ expiry: m.outcome.expiry, active: m.status === "active", settleableSince: settleable.get(m.address.toBase58()) ?? null });
  }
  return health(perps, outcomes, nowSec);
}
/** per outcome market: the oracle publish time (unix s) at which this browser first saw a price at or past the
 *  market's time, which is the earliest it knows the market could have been settled (view.ts health) */
const settleable = new Map<string, number>();
function noteSettleable(markets: Map<string, ChainMarket>, oracle: Partial<Record<Asset, OracleRead | null>>) {
  for (const [id, m] of markets) {
    if (!m.outcome) continue;
    if (m.status !== "active") {
      settleable.delete(id);
      continue;
    }
    const p = oracle[m.outcome.asset]?.publishTime;
    if (p != null && p >= m.outcome.expiry && !settleable.has(id)) settleable.set(id, p);
  }
  if (settleable.size > 400) for (const id of settleable.keys()) if (!markets.has(id)) settleable.delete(id);
}

// ── settling without the keeper ─────────────────────────────────────────────────────────────────────────────────────
// Settling a market and paying out a position are permissionless. The keeper normally does both within seconds. If it
// has not, the app asks its own server to (/api/settle: the relay pays): for a market this account holds, 20 s after
// its time, and the payout 20 s after it is settled; and for one market it is merely looking at, 45 s after its time.
// How often is in ./settleHelp.ts: a market the account holds is asked again more and more slowly when it is refused;
// one it does not hold is asked once, and only while its time has just passed. The server keeps its own short memory.
const settleAsked = new Map<string, SettleHelp>();
const settledSeen = new Map<string, number>();
function helpSettle() {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const ask = (market: string, user: string | null): boolean => {
    const prev = settleAsked.get(market);
    if (!mayAsk(prev, now)) return false;
    // (not again while this one is on its way)
    settleAsked.set(market, { until: now + 30_000, fails: prev?.fails ?? 0 });
    const heard = (answer: SettleAnswer) => settleAsked.set(market, nextAsk(prev, answer, !!user, Date.now()));
    void fetch("/api/settle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(user ? { market, user } : { market }) })
      .then(async (r) => {
        const answer = readAnswer(r.ok, r.ok ? ((await r.json().catch(() => null)) as { done?: unknown; why?: unknown } | null) : null);
        heard(answer);
        if (answer === "done") return fast();
      })
      .catch(() => heard("failed"));
    return true;
  };
  const account = state.owner ? userPda(new PublicKey(state.owner)).toBase58() : null;
  for (const l of state.user?.legs ?? []) {
    const m = state.markets.get(l.market.id);
    if (!m?.outcome) continue;
    if (m.status === "settled") {
      const seen = settledSeen.get(l.market.id) ?? now;
      settledSeen.set(l.market.id, seen);
      if (now - seen >= 20_000) ask(l.market.id, account);
    } else if (m.status === "active" && nowSec >= m.outcome.expiry + 20) ask(l.market.id, account);
  }
  // a market nobody here holds: one request, and only in the quarter of an hour after its time (older ones are the
  // keeper's to sweep; this browser is not a keeper)
  for (const m of state.markets.values()) if (m.outcome && m.status === "active" && nowSec >= m.outcome.expiry + 45 && nowSec < m.outcome.expiry + 900 && ask(m.address.toBase58(), null)) break;
}

/** what changed in the account without this browser doing it: the keeper liquidated a perp. (A settled contract's
 *  payout is read back from the chain with its transaction, by watchSettlements; a leg that went from the account
 *  past its time asks for that reading at once.) */
function diff(before: ChainAccount, after: ChainAccount) {
  const now = Math.floor(Date.now() / 1000);
  if (before.legs.some((l) => l.market.expiry <= now && !after.legs.some((x) => x.market.id === l.market.id))) void watchSettlements();
  for (const a of ASSETS) if (before.perps[a] && !after.perps[a] && !closing.has(a)) note("liquidated", `${a} ${before.perps[a]!.size > 0 ? "long" : "short"} was liquidated.`);
}
const closing = new Set<Asset>();

// ── the venue and the account, in the shapes the pages read ─────────────────────────────────────────────────────────
let venueMemo: { key: string; v: Venue } | null = null;
export function chainVenue(now: number): Venue {
  const key = `${version}:${now}`;
  if (venueMemo?.key === key) return venueMemo.v;
  const risk = state.risk;
  const markets = { SOL: [], BTC: [] } as Record<Asset, OutcomeMarket[]>;
  for (const m of state.markets.values()) if (m.outcome && m.status === "active" && m.outcome.expiry > now) markets[m.asset].push(m.outcome);
  for (const a of ASSETS) markets[a].sort((x, y) => x.expiry - y.expiry || x.strike - y.strike);
  const fresh = (a: Asset) => {
    const o = state.oracle[a];
    return o && risk && now - o.publishTime <= Math.max(risk[a].maxOracleAge, 60) * 3 ? o.price : null;
  };
  const v: Venue = {
    source: "devnet",
    now,
    price: { SOL: fresh("SOL"), BTC: fresh("BTC") },
    sigma: risk ? { SOL: risk.SOL.sigma, BTC: risk.BTC.sigma } : FALLBACK_SIGMA,
    params: risk ? { SOL: risk.SOL.params, BTC: risk.BTC.params } : DEFAULT_MARGIN_PARAMS,
    fees: state.fees,
    markets,
    book: (m) => {
      const cm = state.markets.get(m.id);
      return cm ? bookOf(liveMarket(cm, now)) : EMPTY_BOOK;
    },
    perpBook: (asset) => {
      const cm = risk ? state.markets.get(risk[asset].perpMarket.toBase58()) : undefined;
      return cm ? bookOf(liveMarket(cm, now)) : EMPTY_BOOK;
    },
    perpStats: (asset) => {
      const cm = risk ? state.markets.get(risk[asset].perpMarket.toBase58()) : undefined;
      return cm && risk ? perpStats(cm, risk[asset].fundingCap) : null;
    },
  };
  venueMemo = { key, v };
  return v;
}

/** the owner whose account has been read at least once (until then its figures are unknown, not zero) */
let readFor: string | null = null;
let accountMemo: { version: number; a: AccountState } | null = null;
function account(): AccountState {
  if (accountMemo?.version === version) return accountMemo.a;
  let a: AccountState = EMPTY_ACCOUNT;
  if (state.owner) {
    const u = state.user;
    const legs = (u?.legs ?? []).map((l) => {
      const st = state.markets.get(l.market.id)?.settle;
      const sk = state.skips[l.market.id];
      return st || sk ? { ...l, ...(sk ? { skipped: sk } : {}), ...(st ? { settled: { price: st.price, lag: st.publishTime - l.market.expiry, late: st.late } } : {}) } : l;
    });
    a = { wallet: state.wallet, collateral: u?.collateral ?? 0, perps: u?.perps ?? {}, legs, events: state.events, ...(u && u.debt > 0 ? { debt: u.debt } : {}), ...(readFor !== state.owner ? { loading: true } : {}) };
    // where each perp would be liquidated with none of its legs: what "protection saved it" is judged against
    if (u && Object.keys(u.perps).length) {
      const v = chainVenue(Math.floor(Date.now() / 1000));
      const perps = { ...a.perps };
      for (const asset of ASSETS) if (perps[asset]) perps[asset] = { ...perps[asset]!, bareLiquidation: summarize({ ...a, legs: a.legs.filter((l) => l.market.asset !== asset) }, v).liquidation[asset] ?? null };
      a = { ...a, perps };
    }
  }
  accountMemo = { version, a };
  return a;
}

// ── writes ──────────────────────────────────────────────────────────────────────────────────────────────────────────
function ctx(): { c: Ctx; risk: Record<Asset, AssetRisk> } {
  const signer = getSigner();
  if (!signer) throw new Error("Sign in first.");
  if (!state.relay || !state.risk) throw new Error("Still connecting to devnet. Try again in a moment.");
  return { c: { program: prog(), owner: new PublicKey(signer.address), relay: state.relay }, risk: state.risk };
}

/** plain words for the program's errors a user can run into (by name, from the IDL) */
const EXPLAIN: Record<string, string> = {
  InsufficientMargin: "The margin check did not pass in the block: the price moved against the order. Lower the leverage a little, or try again.",
  InsufficientCollateral: "The margin account's cash does not cover this order (contracts it holds do not count as cash). Deposit from your wallet in Portfolio, then try again.",
  SigmaStale: "The volatility the engine prices protection with has not been refreshed for six hours, so new protected risk is paused. Try again shortly.",
  MakerAccountMissing: "The book changed while the order was on its way. Try again.",
  BadOracle: "The oracle price is too old right now. Try again in a minute.",
  OrderExpired: "The order's time ran out before it reached the network. Nothing changed; try again.",
  BadPrice: "The order's price was too far from the oracle price (the program allows 5% on SOL and 2.5% on BTC). The book moved; try again.",
  MarketExpired: "That market has just closed. Pick the next one.",
  MarketNotActive: "That market is not open for trading right now.",
  LegSlotsFull: "An account holds at most 8 outcome positions. Wait for one to settle.",
  FaucetLimit: "The faucet gives at most 10,000 test USDC at a time.",
};

/** Build once, sign once, then post those same bytes until the network has an answer (lib/chain/send.ts). */
async function send(label: string, build: (c: Ctx) => Promise<TransactionInstruction[]>): Promise<string> {
  const { c } = ctx();
  const signer = getSigner()!;
  const { blockhash, lastValidBlockHeight } = await conn().getLatestBlockhash();
  const tx = assemble(await build(c), c.relay, blockhash);
  const signed = await signer.sign(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
  let signature: string;
  try {
    signature = await sendThroughRelay(signed, lastValidBlockHeight, relayDeps(conn()));
  } catch (e) {
    if (e instanceof RefusedError) throw new Error(e.program ? (EXPLAIN[e.program.name] ?? `${label} was refused: ${e.program.message}.`) : e.message);
    if (e instanceof ExpiredError) throw new Error(`${label} was not taken by the network in time. Nothing changed; try again.`);
    throw e;
  } finally {
    // whatever happened, show the account as it is now (asked of the endpoint itself, not of the proxy's memory)
    freshUntil = Date.now() + 5_000;
    touched();
    void fast();
  }
  await fast();
  return signature;
}

/** a margin check reads every leg's market, every perp market with a position, and their oracles */
function marginFor(risk: Record<Asset, AssetRisk>, extraMarkets: PublicKey[], extraAssets: Asset[], makers: PublicKey[]) {
  const u = state.user;
  const assets = new Set<Asset>(extraAssets);
  const markets: PublicKey[] = [...extraMarkets];
  for (const a of ASSETS) {
    if (u?.perps[a]) {
      assets.add(a);
      markets.push(risk[a].perpMarket);
    }
  }
  for (const l of u?.legs ?? []) assets.add(l.market.asset);
  markets.push(...(u?.legMarkets ?? []));
  return marginAccounts(markets, [...assets].map((a) => risk[a].oracle), makers);
}

const cents = (x: number) => Math.ceil(x * 100 - 1e-9) / 100;

async function doFaucet(): Promise<Receipt> {
  const sig = await send("The faucet", async (c) => (state.user ? [await faucet(c, FAUCET_AMOUNT)] : [await initUser(c), await faucet(c, FAUCET_AMOUNT)]));
  note("faucet", `Received ${usd(FAUCET_AMOUNT)} test USDC from the faucet.`, sig);
  return { sig, text: `${usd(FAUCET_AMOUNT)} test USDC added to your wallet` };
}

async function open(o: OpenOrder): Promise<Receipt> {
  const { risk } = ctx();
  const perp = marketNow(risk[o.asset].perpMarket.toBase58());
  if (!perp) throw new Error("The perp market is not loaded yet. Try again in a moment.");
  const po = perpOrder(perp, o.side === "long", o.size, o.limit);
  const protect = o.protect && o.protect.contracts > 0 ? o.protect : null;
  const om = protect ? marketNow(protect.market.id) : undefined;
  if (protect && !om) throw new Error("That protection market is not listed any more. Pick another.");
  const oo = protect && om ? outcomeOrder(om, "yes", protect.contracts, protect.limit) : null;
  // Whether this order sets the leg's auto-renew (rollPlan below): a new leg is opted in; so is one left over from a
  // position that was closed, which a new position now takes up again; one that already renews has its ceiling
  // raised to cover the larger leg; one its owner switched off while the position was open stays off.
  const heldLeg = protect ? state.user?.legs.find((l) => l.market.id === protect.market.id) : undefined;
  const roll = protect ? rollPlan({ held: heldLeg ? { cost: heldLeg.cost, roll: heldLeg.roll ?? 0 } : null, hadPosition: !!state.user?.perps[o.asset], adding: protect.contracts * protect.limit }) : null;
  const sig = await send("The order", async (c) => {
    const ixs: TransactionInstruction[] = [];
    if (!state.user) ixs.push(await initUser(c));
    if (o.deposit > 0) ixs.push(await deposit(c, cents(o.deposit)));
    const margin = marginFor(risk, om ? [perp.address, om.address] : [perp.address], [o.asset], [...po.makers, ...(oo?.makers ?? [])]);
    ixs.push(oo && om ? await placeProtected(c, perp.address, om.address, po.args, oo.args, margin) : await placeOrder(c, perp.address, po.args, margin));
    // protection renews by itself from the start, within a ceiling on what one renewal may cost
    if (roll !== null && om) ixs.push(await setAutoRoll(c, om.address, roll));
    return ixs;
  });
  const what = `${o.side === "long" ? "Long" : "Short"} ${fmtSize(o.asset, o.size)} ${o.asset}`;
  note("open", protect ? `${what}, opened with protection in one transaction.` : `${what} opened.`, sig);
  if (protect) note("protect", `Protection on: ${protect.contracts} contracts that pay ${usd(protect.contracts)} if ${protect.market.asset} is ${protect.market.side} ${fmtPrice(protect.market.asset, protect.market.strike)} at ${when(protect.market.expiry * 1000)}.`, sig);
  return { sig, text: protect ? "Position and protection opened" : "Position opened" };
}

async function close(asset: Asset): Promise<Receipt> {
  const { risk } = ctx();
  const p = state.user?.perps[asset];
  const perp = marketNow(risk[asset].perpMarket.toBase58());
  if (!p || !perp) throw new Error("Nothing to close.");
  const long = p.size > 0;
  // a reduce-only immediate order across the whole resting side: it closes what the book can take
  const far = long ? (perp.bids[perp.bids.length - 1]?.price ?? 0) : (perp.asks[perp.asks.length - 1]?.price ?? Number.MAX_SAFE_INTEGER / 1e6);
  if (long ? !perp.bids.length : !perp.asks.length) throw new Error("There is no order on the other side of the book right now. Try again in a moment.");
  const po = perpOrder(perp, !long, Math.abs(p.size), far, true);
  const covering = protectionOf(account(), asset);
  closing.add(asset);
  let sig: string;
  try {
    sig = await send("The close", async (c) => {
      const ixs: TransactionInstruction[] = [];
      const sells = covering.flatMap((l) => {
        const m = marketNow(l.market.id);
        // selling YES is an ask at the lowest tick: it takes whatever bids are there, and the rest stays until it settles
        if (!m || !m.bids.length) return [];
        const args = outcomeOrder(m, "no", l.qty, 0.99);
        return [{ m, args }];
      });
      const makers = [...po.makers, ...sells.flatMap((s) => s.args.makers)];
      const margin = marginFor(risk, [perp.address], [asset], makers);
      // nothing is left to protect, so its protection stops renewing: whatever the book does not take back is kept
      // until it settles and pays if the price ends there, but the keeper will not buy the next one. (Set before the
      // sales, while the legs are certainly still there.)
      for (const l of covering) {
        const m = l.roll ? marketNow(l.market.id) : undefined;
        if (m) ixs.push(await setAutoRoll(c, m.address, 0));
      }
      ixs.push(await placeOrder(c, perp.address, po.args, margin));
      for (const s of sells) ixs.push(await placeOrder(c, s.m.address, s.args.args, margin));
      return ixs;
    });
  } finally {
    closing.delete(asset);
  }
  note("close", `${asset} ${long ? "long" : "short"} closed.`, sig);
  // what is then free goes back to the wallet, as its own transaction (the amount is only known once the close has landed)
  const free = summarize(account(), chainVenue(Math.floor(Date.now() / 1000))).withdrawable;
  if (free > 0.02) {
    try {
      await doWithdraw(Math.floor((free - 0.01) * 100) / 100);
    } catch {
      /* it stays in the account, and Portfolio offers to withdraw it */
    }
  }
  return { sig, text: "Position closed" };
}

async function buyOutcome(o: OutcomeOrder): Promise<Receipt> {
  const { risk } = ctx();
  const m = marketNow(o.market.id);
  if (!m) throw new Error("That market is not listed any more.");
  const order = outcomeOrder(m, o.pick, o.contracts, o.limit);
  const sig = await send("The order", async (c) => {
    const ixs: TransactionInstruction[] = [];
    if (!state.user) ixs.push(await initUser(c));
    if (o.deposit > 0) ixs.push(await deposit(c, cents(o.deposit)));
    ixs.push(await placeOrder(c, m.address, order.args, marginFor(risk, [m.address], [o.market.asset], order.makers)));
    return ixs;
  });
  note("predict", `Bought ${o.contracts} ${o.pick === "yes" ? "Yes" : "No"} on ${o.market.asset} ${o.market.side} ${fmtPrice(o.market.asset, o.market.strike)} at ${when(o.market.expiry * 1000)}.`, sig);
  return { sig, text: "Order filled" };
}

async function doDeposit(amount: number): Promise<Receipt> {
  const d = Math.floor(Math.min(amount, state.wallet) * 100) / 100;
  if (!(d > 0)) throw new Error("Your wallet holds no test USDC. Use the faucet first.");
  const sig = await send("The deposit", async (c) => (state.user ? [await deposit(c, d)] : [await initUser(c), await deposit(c, d)]));
  note("deposit", `${usd(d, true)} moved into your margin account.`, sig);
  return { sig, text: `${usd(d, true)} in your margin account` };
}

async function doWithdraw(amount: number): Promise<Receipt> {
  const { risk } = ctx();
  const sig = await send("The withdrawal", async (c) => [await withdraw(c, amount, marginFor(risk, [], [], []))]);
  note("withdraw", `${usd(amount, true)} returned to your wallet.`, sig);
  return { sig, text: `${usd(amount, true)} back in your wallet` };
}

async function doSetAutoRoll(marketId: string, maxPremium: number): Promise<Receipt> {
  const market = state.markets.get(marketId)?.address ?? new PublicKey(marketId);
  const sig = await send("The change", async (c) => [await setAutoRoll(c, market, Math.max(0, maxPremium))]);
  return { sig, text: maxPremium > 0 ? "Protection will renew by itself" : "Protection will not renew" };
}

// ── lifecycle ───────────────────────────────────────────────────────────────────────────────────────────────────────
function followSession() {
  const s = getSigner();
  const owner = s?.address ?? null;
  if (owner === state.owner) return;
  set({ owner, user: null, wallet: 0, events: owner ? loadEvents(owner) : [] });
  void fast();
}

// The page is read while someone can see it. `touched`: when it was last used (a pointer, a key, a scroll, a send).
let lastTouch = Date.now();
let beat: ReturnType<typeof setTimeout> | null = null;
let lastBeat = 0;
const hidden = () => typeof document !== "undefined" && document.hidden;
const idle = () => Date.now() - lastTouch > IDLE_AFTER_MS;
/** nobody has touched the page for five minutes */
const left = () => Date.now() - lastTouch > LEFT_AFTER_MS;
function nextBeat() {
  if (beat) clearTimeout(beat);
  beat = null;
  if (!subs.size || hidden()) return;
  beat = setTimeout(
    () => {
      lastBeat = Date.now();
      void fast().finally(nextBeat);
    },
    left() ? LEFT_BEAT_MS : idle() ? IDLE_BEAT_MS : BEAT_MS,
  );
}
function touched() {
  const was = idle();
  lastTouch = Date.now();
  // (back from a quiet spell: do not wait out the slow beat that was set before)
  if (was && subs.size && !hidden() && Date.now() - lastBeat > BEAT_MS) {
    lastBeat = Date.now();
    void fast().finally(nextBeat);
  }
}
function run() {
  followSession();
  void slow(true).then(fast).finally(nextBeat);
  timers = [setInterval(() => void slow(), TOCK_MS), setInterval(followSession, 500)];
}
function rest() {
  timers.forEach(clearInterval);
  timers = [];
  if (beat) clearTimeout(beat);
  beat = null;
}
const TOUCHES = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;
const onVisible = () => {
  if (!subs.size) return;
  if (hidden()) rest();
  else if (!timers.length) {
    lastTouch = Date.now();
    run();
  }
};
function subscribe(f: () => void) {
  subs.add(f);
  if (subs.size === 1) {
    document.addEventListener("visibilitychange", onVisible);
    for (const t of TOUCHES) window.addEventListener(t, touched, { passive: true, capture: true });
    if (!hidden()) run();
  }
  return () => {
    subs.delete(f);
    if (!subs.size) {
      rest();
      document.removeEventListener("visibilitychange", onVisible);
      for (const t of TOUCHES) window.removeEventListener(t, touched, { capture: true });
    }
  };
}

export const chainStatus = () => ({ stale: state.stale, ready: !!state.risk, version });

export const chainClient: AbhayaClient = {
  source: "devnet",
  subscribe,
  account,
  faucet: doFaucet,
  open,
  close,
  buyOutcome,
  deposit: doDeposit,
  withdraw: doWithdraw,
  setAutoRoll: doSetAutoRoll,
};
