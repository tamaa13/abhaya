// Pro mode on devnet: what the Simple client does not carry. The account's resting orders WITH their ids (to cancel
// one), the perp market's recent fills and funding (from its transactions' events), and the writes Pro adds:
// resting limit / post-only orders, orders with expires_at (program v0.5), cancel one / all, reduce-only, and a
// protected order with a chosen auto-renew cap. Built on web's own chain helpers (lib/chain: the IDL, the tx
// builders, the relay sender, the session's signer); nothing here signs except the user's signer, and every write
// goes through the same relay with the relay as fee payer.

import { BN } from "@anchor-lang/core";
import { Connection, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { configPda, ORDER_SIDE, ORDER_TYPE, OUTCOME_MAX_TICKS, OUTCOME_TICK, userPda } from "@/lib/chain/program";
import { assetRisk, chainMarket, liveMarket, owed, programFor, type AssetRisk, type ChainMarket, type ChainOrder } from "@/lib/chain/read";
import { ExpiredError, RefusedError, relayDeps, sendThroughRelay } from "@/lib/chain/send";
import { assemble, deposit as depositIx, initUser, makersFor, marginAccounts, placeOrder, placeProtected, setAutoRoll, type Ctx, type OrderArgs } from "@/lib/chain/tx";
import type { OutcomeMarket } from "@/lib/venue/sim";
import type { Asset } from "@/lib/engine/params";
import { getSigner } from "@/lib/session";
import type { ProSide, RawFill } from "./math";
import { pageUse, touch, watchUse, type PageUse } from "@/lib/client/pageUse";
import { chainClient, chainRead } from "@/lib/client/chain";

const ASSETS: Asset[] = ["SOL", "BTC"];
const num = (v: unknown): number => (typeof v === "number" ? v : Number((v as { toString(): string }).toString()));

// ── state ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** one of the account's own resting orders */
export type MyOrder = {
  market: string;
  kind: "perp" | "outcome";
  asset: Asset;
  /** outcome markets: their terms */
  outcome?: OutcomeMarket;
  side: "bid" | "ask";
  price: number;
  size: number;
  orderId: number;
  clientOrderId: string;
  /** unix seconds; 0 = good till cancelled */
  expiresAt: number;
};
export type FundingPoint = { at: number; ratePpm: number; mid: number; oracle: number; sig: string };

export type ProState = {
  ready: boolean;
  owner: string | null;
  orders: MyOrder[];
  fills: Record<Asset, RawFill[]>;
  funding: Record<Asset, FundingPoint[]>;
  /** perp market units, from Config */
  units: Partial<Record<Asset, { tick: number; lotsPerUnit: number; perpMarket: string }>>;
  /** per open perp: funding and socialized loss it owes that the program has not yet taken from collateral (USDC; negative = it is owed) */
  owedNow: Partial<Record<Asset, number>>;
  /** per perp market: how many of its transactions have been read for fills (0 = not yet) */
  scanned: Record<Asset, number>;
  /** per perp market: the last funding rate (ppm per hour) and when it was cranked (unix s) */
  lastFunding: Partial<Record<Asset, { ratePpm: number; at: number }>>;
  error: string | null;
};

let state: ProState = { ready: false, owner: null, orders: [], fills: { SOL: [], BTC: [] }, funding: { SOL: [], BTC: [] }, units: {}, owedNow: {}, lastFunding: {}, scanned: { SOL: 0, BTC: 0 }, error: null };
let version = 0;
const subs = new Set<() => void>();
const set = (patch: Partial<ProState>) => {
  state = { ...state, ...patch };
  version += 1;
  subs.forEach((f) => f());
};

let connection: Connection | null = null;
const conn = () => (connection ??= new Connection(`${window.location.origin}/api/rpc`, "confirmed"));
// Reads right after this page sends a transaction must not be answered from the proxy's short cache (it may answer
// from up to 2.4 s before): they carry `x-abhaya-fresh` for a few seconds after a send, and at send time.
let freshConnection: Connection | null = null;
const freshConn = () => (freshConnection ??= new Connection(`${window.location.origin}/api/rpc`, { commitment: "confirmed", httpHeaders: { "x-abhaya-fresh": "1" } }));
let freshUntil = 0;
const reader = () => (Date.now() < freshUntil ? freshConn() : conn());
let programMemo: ReturnType<typeof programFor> | null = null;
const prog = () => (programMemo ??= programFor(conn()));
let risk: Record<Asset, AssetRisk> | null = null;
let relay: PublicKey | null = null;
/** the markets read on the last poll (raw, with every order), by address */
let markets = new Map<string, ChainMarket>();
/** the signed-in account's legs' markets and perps, from the last poll */
let mine: { legMarkets: PublicKey[]; perps: Asset[]; legAssets: Asset[]; exists: boolean; positions: Partial<Record<Asset, number>>; renewing: { market: PublicKey; asset: Asset }[] } = { legMarkets: [], perps: [], legAssets: [], exists: false, positions: {}, renewing: [] };

async function boot() {
  if (risk && relay) return;
  const p = prog();
  const cfg = await p.account.config.fetch(configPda());
  risk = { SOL: assetRisk(cfg, 0), BTC: assetRisk(cfg, 1) };
  if (!relay) {
    const r = (await (await fetch("/api/relay")).json()) as { feePayer?: string };
    if (r.feePayer) relay = new PublicKey(r.feePayer);
  }
  const units: ProState["units"] = {};
  for (const a of ASSETS) units[a] = { tick: risk[a].tick, lotsPerUnit: risk[a].lotsPerUnit, perpMarket: risk[a].perpMarket.toBase58() };
  set({ units });
}

/** the account's orders on the perps and on the markets of its legs (an outcome order holds a leg slot) */
async function pollOrders() {
  if (!risk) return;
  const signer = getSigner();
  const owner = signer?.address ?? null;
  // Signed out there are no orders of one's own to read, and the market's funding is the venue's (perpStats): Pro
  // reads nothing of its own then (RPC plan, ab-web's measurement, 3 Dec).
  if (!owner) {
    if (!state.ready || state.owner !== null || state.orders.length) set({ ready: true, owner: null, orders: [], owedNow: {}, error: null });
    return;
  }
  const p = prog();
  const user = owner ? userPda(new PublicKey(owner)) : null;
  const keys: PublicKey[] = [risk.SOL.perpMarket, risk.BTC.perpMarket];
  if (user) keys.push(user);
  const infos = await reader().getMultipleAccountsInfo(keys);
  const next = new Map(markets);
  const put = (k: PublicKey, data: Buffer | Uint8Array) => next.set(k.toBase58(), chainMarket(k, p.coder.accounts.decode("market", data as Buffer)));
  if (infos[0]) put(keys[0], infos[0].data);
  if (infos[1]) put(keys[1], infos[1].data);
  const raw: { key: PublicKey; data: Buffer }[] = [];
  if (infos[0]) raw.push({ key: keys[0], data: infos[0].data as Buffer });
  if (infos[1]) raw.push({ key: keys[1], data: infos[1].data as Buffer });
  mine = { legMarkets: [], perps: [], legAssets: [], exists: false, positions: {}, renewing: [] };
  const owedNow: ProState["owedNow"] = {};
  const lastFunding: ProState["lastFunding"] = {};
  for (const [i, a] of ASSETS.entries()) {
    if (!infos[i]) continue;
    const pm = p.coder.accounts.decode("market", infos[i]!.data);
    lastFunding[a] = { ratePpm: num(pm.lastFundingRatePpm), at: num(pm.lastFundingTs) };
  }
  if (user && infos[2]) {
    const u = p.coder.accounts.decode("userAccount", infos[2].data);
    mine.exists = true;
    u.perps.forEach((pp: { baseLots: unknown; fundingSnapshot: unknown }, i: number) => {
      const lots = num(pp.baseLots);
      if (lots === 0) return;
      mine.perps.push(ASSETS[i]);
      mine.positions[ASSETS[i]] = lots;
      const pm = next.get(keys[i].toBase58());
      if (pm) owedNow[ASSETS[i]] = owed(lots, num(pp.fundingSnapshot), num(u.lossSnapLong[i]), num(u.lossSnapShort[i]), pm);
    });
    for (const l of u.legs) {
      const k = l.market.toBase58();
      if (k === "11111111111111111111111111111111") continue;
      mine.legMarkets.push(l.market);
      mine.legAssets.push(ASSETS[num(l.asset)]);
      if (num(l.qty) !== 0 && num(l.rollMaxPremiumE6) > 0) mine.renewing.push({ market: l.market, asset: ASSETS[num(l.asset)] });
    }
    if (mine.legMarkets.length) {
      const legInfos = await reader().getMultipleAccountsInfo(mine.legMarkets);
      legInfos.forEach((info, i) => {
        if (!info) return;
        put(mine.legMarkets[i], info.data);
        raw.push({ key: mine.legMarkets[i], data: info.data as Buffer });
      });
    }
  }
  markets = next;
  const orders: MyOrder[] = [];
  if (user) {
    const me = user.toBase58();
    for (const { key, data } of raw) {
      const m = p.coder.accounts.decode("market", data);
      const cm = next.get(key.toBase58())!;
      const tick = num(m.tickE6) / 1e6;
      const lpu = num(m.lotsPerUnit);
      const take = (side: "bid" | "ask", list: typeof m.bids, count: unknown) => {
        for (const o of list.slice(0, num(count))) {
          if (o.user.toBase58() !== me) continue;
          orders.push({ market: key.toBase58(), kind: cm.kind, asset: cm.asset, outcome: cm.outcome, side, price: num(o.priceTicks) * tick, size: num(o.qtyLots) / lpu, orderId: num(o.orderId), clientOrderId: o.clientOrderId.toString(), expiresAt: num(o.expiresAt) });
        }
      };
      take("bid", m.bids, m.bidCount);
      take("ask", m.asks, m.askCount);
    }
  }
  set({ ready: true, owner, orders, owedNow, lastFunding, error: null });
}

// ── events from the perp markets' transactions: fills and funding ───────────────────────────────────────────────────
type Decoded = { name: string; data: Record<string, unknown> };
function decodeEvent(p: ReturnType<typeof programFor>, b64: string): Decoded | null {
  try {
    return (p.coder.events.decode(b64) as Decoded | null) ?? null;
  } catch {
    return null;
  }
}
const seen = new Set<string>();
/** the asset the page shows: only its perp's transactions are read for fills and funding (every read counts against
 *  the RPC plan the app, the keeper and the market maker share) */
let focus: Asset = "SOL";
export function focusAsset(a: Asset) {
  if (focus === a) return;
  focus = a;
  // (switching the market is using the page: its fills are read now)
  void runEvents();
}
async function pollEvents() {
  if (!risk) return;
  const p = prog();
  for (const a of [focus]) {
    const key = risk[a].perpMarket;
    // the first read goes deeper (most of a perp's transactions are quote updates with no fill); newest first, at
    // most 30 transactions read per pass
    const sigs = await conn().getSignaturesForAddress(key, { limit: state.scanned[a] ? 20 : 50 });
    const fresh = sigs.filter((s) => !s.err && !seen.has(s.signature)).slice(0, 8);
    if (!fresh.length) {
      if (!state.scanned[a]) set({ scanned: { ...state.scanned, [a]: sigs.length } });
      continue;
    }
    const fills = [...state.fills[a]];
    const funding = [...state.funding[a]];
    for (const s of fresh) {
      seen.add(s.signature);
      const tx = await conn().getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      const at = s.blockTime ?? Math.floor(Date.now() / 1000);
      for (const line of tx?.meta?.logMessages ?? []) {
        if (!line.startsWith("Program data: ")) continue;
        const ev = decodeEvent(p, line.slice(14));
        if (!ev) continue;
        const d = ev.data as Record<string, { toBase58?: () => string } & unknown>;
        if (ev.name === "fill" && (d.market as { toBase58(): string }).toBase58() === key.toBase58()) {
          fills.push({ priceTicks: num(d.priceTicks), qtyLots: num(d.qtyLots), takerSide: num(d.takerSide), at, sig: s.signature, maker: (d.maker as { toBase58(): string }).toBase58(), taker: (d.taker as { toBase58(): string }).toBase58() });
        }
        if (ev.name === "fundingUpdated") funding.push({ at: num(d.ts), ratePpm: num(d.ratePpm), mid: num(d.midE6) / 1e6, oracle: num(d.oracleE6) / 1e6, sig: s.signature });
      }
    }
    fills.sort((x, y) => y.at - x.at);
    funding.sort((x, y) => y.at - x.at);
    set({ fills: { ...state.fills, [a]: fills.slice(0, 60) }, funding: { ...state.funding, [a]: funding.slice(0, 48) }, scanned: { ...state.scanned, [a]: state.scanned[a] + fresh.length } });
  }
}

// ── the account's orders, from what the client already reads (no read of Pro's own) ──────────────────────────────────
// Every market the client reads carries its resting orders with their makers (lib/chain/read ChainOrder, with the
// program's order id and the owner's client id): the owner's orders are the ones whose maker is its account. Taken
// again each time the client has read (it paces itself by the page's use). Pro reads the account itself only when it
// builds a transaction (pollOrders, fresh), and once after sending.
function deriveOrders() {
  const r = chainRead();
  if (!r.risk) return;
  const owner = getSigner()?.address ?? r.owner ?? null;
  if (!owner) {
    if (!state.ready || state.owner !== null || state.orders.length) set({ ready: true, owner: null, orders: [], owedNow: {}, error: null });
    return;
  }
  const me = userPda(new PublicKey(owner));
  const orders: MyOrder[] = [];
  for (const [key, m] of r.markets) {
    for (const [side, list] of [["bid", m.bids], ["ask", m.asks]] as const) {
      for (const o of list) {
        if (!o.maker.equals(me)) continue;
        orders.push({ market: key, kind: m.kind, asset: m.asset, outcome: m.outcome, side, price: o.price, size: o.size, orderId: o.orderId, clientOrderId: o.clientOrderId, expiresAt: o.expiresAt });
      }
    }
  }
  set({ ready: true, owner, orders, owedNow: r.user?.owed ?? state.owedNow, error: null });
}

// ── pace (lib/client/pageUse: every read costs the RPC plan the app, the keeper and the market maker share) ─────────
//   the account's orders   none of Pro's own: from the client's reads (deriveOrders)
//   fills and funding      only while the page is used, a minute apart (one read on return, and on a market switch)
const EVENTS_MS = 60_000;
let eventsTimer: ReturnType<typeof setTimeout> | null = null;
let lastEvents = 0;
let unwatch: (() => void) | null = null;
// (two locks: the first fill scan reads up to 8 transactions, and must never hold back the account's own refresh)
let ordersBusy = false;
let eventsBusy = false;
async function runOrders() {
  if (ordersBusy) return;
  ordersBusy = true;
  try {
    await boot();
    await pollOrders();
  } catch (e) {
    set({ error: e instanceof Error ? e.message : "The chain could not be read." });
  } finally {
    ordersBusy = false;
  }
}
async function runEvents() {
  if (eventsBusy || pageUse() === "hidden") return;
  eventsBusy = true;
  try {
    await boot();
    lastEvents = Date.now();
    await pollEvents();
  } catch (e) {
    set({ error: e instanceof Error ? e.message : "The chain could not be read." });
  } finally {
    eventsBusy = false;
  }
}
function scheduleEvents() {
  if (eventsTimer) clearTimeout(eventsTimer);
  eventsTimer = null;
  // (going quiet is not announced: the next turn simply does not come, and watchUse wakes it when the page is used)
  if (pageUse() !== "active" || !subs.size) return;
  // (and asked again when the timer fires: a page that went quiet in the meantime is not read)
  eventsTimer = setTimeout(() => {
    eventsTimer = null;
    if (pageUse() === "active") void runEvents().then(scheduleEvents);
  }, Math.max(1_000, lastEvents + EVENTS_MS - Date.now()));
}
function onUse(now: PageUse, was: PageUse) {
  if (now === "hidden") {
    if (eventsTimer) clearTimeout(eventsTimer);
    eventsTimer = null;
    return;
  }
  if (was === "hidden") {
    // back from the background: one refresh, then the usual pace (the orders come with the client's own refresh)
    void runEvents().then(scheduleEvents);
    return;
  }
  scheduleEvents();
}
let unclient: (() => void) | null = null;

export function subscribePro(f: () => void): () => void {
  subs.add(f);
  if (!unwatch) {
    unwatch = watchUse(onUse);
    unclient = chainClient.subscribe(deriveOrders);
    void boot().then(deriveOrders).catch(() => undefined);
    void runEvents().then(scheduleEvents);
  }
  return () => {
    subs.delete(f);
    if (!subs.size) {
      if (eventsTimer) clearTimeout(eventsTimer);
      eventsTimer = null;
      unwatch?.();
      unwatch = null;
      unclient?.();
      unclient = null;
    }
  };
}
export const proState = () => state;
export const proVersion = () => version;

// ── writes ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const EXPLAIN: Record<string, string> = {
  PostOnlyWouldCross: "Post-only would have traded at once (the book moved), so the program refused it. Nothing changed.",
  BadPrice: "The price is outside the program's band around the oracle (SOL 5%, BTC 2.5%). Nothing changed.",
  InsufficientCollateral: "The margin account's cash does not cover this order. A resting order is backed by cash only, not by protection or open profit.",
  InsufficientMargin: "The margin check did not pass in the block. Lower the size or the leverage, or try again.",
  OrderExpired: "The order reached the network after its expiry, so it was refused. Nothing changed.",
  OrderNotFound: "That order is no longer on the book (it filled, expired or was cancelled).",
  ReduceOnlyViolation: "Reduce-only can only shrink the position.",
  MakerAccountMissing: "The book changed while the order was on its way. Try again.",
  BookFull: "That side of the book is full at better prices. Improve the price.",
  BadOracle: "The oracle price is too old right now. Try again in a minute.",
  SigmaStale: "The volatility the engine prices protection with is stale, so new protected risk is paused.",
  LegSlotsFull: "An account holds at most 8 outcome positions.",
};

/** what an order did, read from its own transaction's events: lots it filled and lots it left resting, for this account, and the USD value of what filled */
export type Outcome = { sig: string; filledLots: number; restedLots: number; value: number };
async function outcomeOf(sig: string, market: PublicKey, user: PublicKey, tickUsd: number, lotsPerUnit: number): Promise<Outcome> {
  const out: Outcome = { sig, filledLots: 0, restedLots: 0, value: 0 };
  const tx = await freshConn().getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  for (const line of tx?.meta?.logMessages ?? []) {
    if (!line.startsWith("Program data: ")) continue;
    const ev = decodeEvent(prog(), line.slice(14));
    if (!ev) continue;
    const d = ev.data as Record<string, { toBase58(): string } & unknown>;
    if ((d.market as { toBase58(): string })?.toBase58?.() !== market.toBase58()) continue;
    if (ev.name === "fill" && (d.taker as { toBase58(): string }).toBase58() === user.toBase58()) {
      out.filledLots += num(d.qtyLots);
      out.value += (num(d.qtyLots) / lotsPerUnit) * num(d.priceTicks) * tickUsd;
    }
    if (ev.name === "orderPlaced" && (d.user as { toBase58(): string }).toBase58() === user.toBase58()) out.restedLots += num(d.qtyLots);
  }
  return out;
}

async function send(label: string, build: (c: Ctx) => Promise<TransactionInstruction[]>): Promise<string> {
  await boot();
  const signer = getSigner();
  if (!signer) throw new Error("Sign in first.");
  if (!relay) throw new Error("The relay has not answered yet. Try again in a moment.");
  const c: Ctx = { program: prog(), owner: new PublicKey(signer.address), relay };
  const { blockhash, lastValidBlockHeight } = await conn().getLatestBlockhash();
  const tx = assemble(await build(c), relay, blockhash);
  const signed = await signer.sign(tx.serialize({ requireAllSignatures: false, verifySignatures: false }));
  try {
    return await sendThroughRelay(signed, lastValidBlockHeight, relayDeps(conn()));
  } catch (e) {
    if (e instanceof RefusedError) throw new Error(e.program ? (EXPLAIN[e.program.name] ?? `${label} was refused: ${e.program.message}.`) : e.message);
    if (e instanceof ExpiredError) throw new Error(`${label} was not taken by the network in time. Nothing changed.`);
    throw e;
  } finally {
    // (a transaction was just sent: the page is in use, and what is read next must be fresh)
    freshUntil = Date.now() + 5_000;
    touch();
    void runOrders();
  }
}

/** the accounts a margin check reads: the account's legs' markets, its perps' markets, their oracles, plus extras */
function marginFor(extraMarkets: PublicKey[], extraAssets: Asset[], makers: PublicKey[]) {
  const r = risk!;
  const assets = new Set<Asset>([...extraAssets, ...mine.perps, ...mine.legAssets]);
  const ms: PublicKey[] = [...extraMarkets, ...mine.perps.map((a) => r[a].perpMarket), ...mine.legMarkets];
  return marginAccounts(ms, [...assets].map((a) => r[a].oracle), makers);
}

const rid = () => new BN(Math.floor(Math.random() * 2 ** 31));
const e6 = (usdc: number) => new BN(Math.round(usdc * 1e6));
/** a market read fresh at send time (its book decides which makers the order must pass), live orders only */
async function marketFresh(k: string): Promise<ChainMarket | undefined> {
  const key = new PublicKey(k);
  // (read at send time: always fresh)
  const info = await freshConn().getAccountInfo(key, "confirmed");
  if (!info) return undefined;
  const m = chainMarket(key, prog().coder.accounts.decode("market", info.data));
  markets.set(k, m);
  return liveMarket(m, Math.floor(Date.now() / 1000));
}

function perpArgs(m: ChainMarket, side: ProSide, size: number, price: number, orderType: number, reduceOnly: boolean): { args: OrderArgs; makers: PublicKey[] } {
  const buy = side === "long";
  const lots = Math.floor(size * m.lotsPerUnit + 1e-9);
  const ticks = buy ? Math.floor(price / m.tick + 1e-9) : Math.ceil(price / m.tick - 1e-9);
  // an immediate order's limit is the worst price it may take: buys round up, sells down
  const t = orderType === ORDER_TYPE.ioc ? (buy ? Math.ceil(price / m.tick - 1e-9) : Math.floor(price / m.tick + 1e-9)) : ticks;
  const crosses = (x: number) => (buy ? x <= t : x >= t);
  const makers = orderType === ORDER_TYPE.postOnly ? [] : makersFor(buy ? m.asks : m.bids, lots, crosses);
  return { args: { side: buy ? ORDER_SIDE.bid : ORDER_SIDE.ask, priceTicks: new BN(t), qtyLots: new BN(lots), orderType, clientOrderId: rid(), reduceOnly }, makers };
}

function outcomeArgs(m: ChainMarket, contracts: number, limit: number): { args: OrderArgs; makers: PublicKey[] } {
  const lots = Math.round(contracts);
  const t = Math.min(OUTCOME_MAX_TICKS, Math.max(1, Math.ceil(limit / OUTCOME_TICK - 1e-9)));
  return { args: { side: ORDER_SIDE.bid, priceTicks: new BN(t), qtyLots: new BN(lots), orderType: ORDER_TYPE.ioc, clientOrderId: rid(), reduceOnly: false }, makers: makersFor(m.asks, lots, (x: number) => x <= t) };
}

const withExpiry = (c: Ctx, market: PublicKey, orders: OrderArgs[], expiresAt: number, margin: ReturnType<typeof marginAccounts>) =>
  c.program.methods
    .placeOrdersWithExpiry(orders, new BN(expiresAt))
    .accountsPartial({ owner: c.owner, config: configPda(), user: userPda(c.owner), market })
    .remainingAccounts(margin)
    .instruction();

export type LimitOrder = { asset: Asset; side: ProSide; size: number; price: number; postOnly: boolean; expiresAt?: number; deposit: number };

/** a resting limit (or post-only) perp order; with expiresAt it is sent as place_orders_with_expiry */
export async function placeLimit(o: LimitOrder): Promise<Outcome> {
  await boot();
  // the account as it is now, for the signer sending (does it exist yet; which markets its margin check reads)
  freshUntil = Date.now() + 5_000; // (the account as it is now, for the transaction being built)
  await pollOrders();
  const m = await marketFresh(risk![o.asset].perpMarket.toBase58());
  if (!m) throw new Error("The perp market could not be read. Try again.");
  const { args, makers } = perpArgs(m, o.side, o.size, o.price, o.postOnly ? ORDER_TYPE.postOnly : ORDER_TYPE.limit, false);
  if (args.qtyLots.isZero()) throw new Error("The size is below one lot.");
  const sig = await send("The order", async (c) => {
    const ixs: TransactionInstruction[] = [];
    if (!mine.exists) ixs.push(await initUser(c));
    if (o.deposit > 0) ixs.push(await depositIx(c, o.deposit));
    const margin = marginFor([m.address], [o.asset], makers);
    ixs.push(o.expiresAt ? await withExpiry(c, m.address, [args], o.expiresAt, margin) : await placeOrder(c, m.address, args, margin));
    return ixs;
  });
  return outcomeOf(sig, m.address, userPda(new PublicKey(getSigner()!.address)), m.tick, m.lotsPerUnit);
}

export type MarketOrder = {
  asset: Asset;
  side: ProSide;
  size: number;
  /** the worst price the perp may fill at */
  limit: number;
  reduceOnly: boolean;
  deposit: number;
  protect: { market: OutcomeMarket; contracts: number; limit: number } | null;
  /** auto-renew cap for the protection bought (0 = off). Set only for a leg the account does not hold yet. */
  /** the auto-renew ceiling to set on the protection bought, in USDC (null: no instruction; the ticket decides, by
   *  web's rollPlan unless the reader typed a ceiling) */
  autoRoll: number | null;
  expiresAt?: number;
};

/**
 * An immediate perp order. With protection and no expiry: place_protected (one instruction, one margin check), as the
 * Simple ticket sends. With an expiry: the protection, then the perp, each as place_orders_with_expiry in the same
 * transaction: one signature, all or nothing, and the perp's margin check counts the protection just bought.
 */
export async function placeMarket(o: MarketOrder): Promise<Outcome> {
  await boot();
  freshUntil = Date.now() + 5_000; // (the account as it is now, for the transaction being built)
  await pollOrders();
  const perp = await marketFresh(risk![o.asset].perpMarket.toBase58());
  if (!perp) throw new Error("The perp market could not be read. Try again.");
  const po = perpArgs(perp, o.side, o.size, o.limit, ORDER_TYPE.ioc, o.reduceOnly);
  if (po.args.qtyLots.isZero()) throw new Error("The size is below one lot.");
  const protect = !o.reduceOnly && o.protect && o.protect.contracts > 0 ? o.protect : null;
  const om = protect ? await marketFresh(protect.market.id) : undefined;
  if (protect && (!om || om.status !== "active")) throw new Error("That protection market is not open any more. Pick another strike.");
  const oo = protect && om ? outcomeArgs(om, protect.contracts, protect.limit) : null;
  const sig = await send("The order", async (c) => {
    const ixs: TransactionInstruction[] = [];
    if (!mine.exists) ixs.push(await initUser(c));
    if (o.deposit > 0) ixs.push(await depositIx(c, o.deposit));
    const margin = marginFor(om ? [perp.address, om.address] : [perp.address], [o.asset], [...po.makers, ...(oo?.makers ?? [])]);
    if (oo && om) {
      if (o.expiresAt) {
        ixs.push(await withExpiry(c, om.address, [oo.args], o.expiresAt, margin));
        ixs.push(await withExpiry(c, perp.address, [po.args], o.expiresAt, margin));
      } else ixs.push(await placeProtected(c, perp.address, om.address, po.args, oo.args, margin));
      if (o.autoRoll !== null) ixs.push(await setAutoRoll(c, om.address, o.autoRoll));
    } else ixs.push(o.expiresAt ? await withExpiry(c, perp.address, [po.args], o.expiresAt, margin) : await placeOrder(c, perp.address, po.args, margin));
    // A reduce-only order that closes the whole position also switches off the auto-renew of that asset's protection,
    // in the same transaction, as web's Close does (E2E run 1, B1): nothing is left for it to protect.
    const lots = Math.abs(mine.positions[o.asset] ?? 0);
    if (o.reduceOnly && lots > 0 && po.args.qtyLots.toNumber() >= lots) {
      for (const r of mine.renewing.filter((x) => x.asset === o.asset).slice(0, 4)) ixs.push(await setAutoRoll(c, r.market, 0));
    }
    return ixs;
  });
  return outcomeOf(sig, perp.address, userPda(new PublicKey(getSigner()!.address)), perp.tick, perp.lotsPerUnit);
}

export async function cancelOrder(o: MyOrder): Promise<string> {
  return send("The cancel", async (c) => [await c.program.methods.cancelOrder(new BN(o.orderId), new BN(0)).accountsPartial({ owner: c.owner, user: userPda(c.owner), market: new PublicKey(o.market) }).instruction()]);
}

export async function cancelAll(market: string): Promise<string> {
  return send("The cancel", async (c) => [await c.program.methods.cancelAll().accountsPartial({ owner: c.owner, user: userPda(c.owner), market: new PublicKey(market) }).instruction()]);
}

export { e6 as toE6 };
export type { ChainOrder };
