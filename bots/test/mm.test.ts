import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yesFairValue } from '@abhaya/shared';
import { DEFAULT_OUTCOME_QUOTES, DEFAULT_PERP_QUOTES, ceilTo, floorTo, outcomeQuotes, perpQuotes, sameQuotes } from '../src/mm/quotes.ts';
import type { OutcomeMarket } from '../src/chain/engine.ts';

test('tick rounding never crosses and has no float noise', () => {
  assert.equal(floorTo(0.29999999999999993, 0.01), 0.3);
  assert.equal(floorTo(0.305, 0.01), 0.3);
  assert.equal(ceilTo(0.301, 0.01), 0.31);
  assert.equal(ceilTo(72.3, 0.001), 72.3);
});

test('perp quotes straddle the oracle, ladder outward, respect tick', () => {
  const q = perpQuotes(72.31, 0.02, 0, DEFAULT_PERP_QUOTES.SOL);
  const bids = q.filter((o) => o.side === 'bid').map((o) => o.price);
  const asks = q.filter((o) => o.side === 'ask').map((o) => o.price);
  assert.equal(bids.length, DEFAULT_PERP_QUOTES.SOL.sizes.length);
  assert.equal(asks.length, DEFAULT_PERP_QUOTES.SOL.sizes.length);
  assert.ok(Math.max(...bids) < 72.31 && Math.min(...asks) > 72.31);
  assert.ok(bids[0]! > bids[1]! && asks[0]! < asks[1]!);
  for (const p of [...bids, ...asks]) assert.equal(Number((p / 0.001).toFixed(6)) % 1, 0);
});

test('perp inventory skews quotes and switches off the growing side at the limit', () => {
  const cfg = DEFAULT_PERP_QUOTES.SOL;
  const flat = perpQuotes(72.31, 0.02, 0, cfg);
  const long = perpQuotes(72.31, 0.02, cfg.maxInventory / 2, cfg);
  assert.ok(long.find((o) => o.side === 'ask')!.price < flat.find((o) => o.side === 'ask')!.price, 'long → cheaper asks');
  assert.ok(long.find((o) => o.side === 'bid')!.size < cfg.sizes[0]!);
  const maxed = perpQuotes(72.31, 0.02, cfg.maxInventory, cfg);
  assert.ok(maxed.every((o) => o.side === 'ask'));
  const short = perpQuotes(72.31, 0.02, -cfg.maxInventory * 2, cfg);
  assert.ok(short.every((o) => o.side === 'bid'));
});

test('depth: one ~$10k order per side fits inside the perp ladder; 800 contracts per side on outcome books', () => {
  for (const [asset, px, conf] of [['SOL', 72.31, 0.026], ['BTC', 59750, 44.65]] as const) {
    const q = perpQuotes(px, conf, 0, DEFAULT_PERP_QUOTES[asset]);
    assert.ok(q.length <= 8, 'fits one place_orders (≤ 8 orders)');
    for (const side of ['bid', 'ask'] as const) {
      const lv = q.filter((o) => o.side === side);
      const notional = lv.reduce((s, o) => s + o.size * o.price, 0);
      const worstBps = Math.max(...lv.map((o) => Math.abs(o.price / px - 1) * 1e4));
      assert.ok(notional >= 10_000, `${asset} ${side} depth ${notional.toFixed(0)}`);
      assert.ok(worstBps <= 30, `${asset} ${side} worst level ${worstBps.toFixed(1)} bps`);
    }
  }
  const o = outcomeQuotes({ spot: 72.31, conf: 0.026, strike: 70, side: 'below', sigma: 0.74, tauSeconds: 86400, inventory: 0 }, DEFAULT_OUTCOME_QUOTES);
  assert.ok(o.orders.length <= 8);
  assert.equal(o.orders.filter((x) => x.side === 'ask').reduce((s, x) => s + x.size, 0), 800);
});

test('outcome rule: ask = max(v + edge, v(1+k)) with a 1-tick floor; bid mirrors on the NO side', async () => {
  const { outcomeEdge } = await import('../src/mm/quotes.ts');
  const cfg = DEFAULT_OUTCOME_QUOTES;
  // Deep OTM: model ~0.0004 → ask at the 1-tick floor ($0.01), never cents above it; no bid.
  const otm = outcomeQuotes({ spot: 72.31, conf: 0.026, strike: 64, side: 'below', sigma: 0.737, tauSeconds: 86400, inventory: 0 }, cfg);
  assert.ok(otm.fair < 0.005, `${otm.fair}`);
  assert.equal(Math.min(...otm.orders.filter((o) => o.side === 'ask').map((o) => o.price)), 0.01);
  assert.equal(otm.orders.filter((o) => o.side === 'bid').length, 0);
  // Mid-value contracts: best ask is the rule rounded up to the tick, best bid rounded down.
  for (const [strike, tau] of [[70.5, 86400], [68.5, 7 * 86400], [72.5, 3600]] as const) {
    const input = { spot: 72.31, conf: 0.026, strike, side: 'below' as const, sigma: 0.737, tauSeconds: tau, inventory: 0 };
    const q = outcomeQuotes(input, cfg);
    const e = outcomeEdge(input, cfg);
    const ask = Math.min(...q.orders.filter((o) => o.side === 'ask').map((o) => o.price));
    const bid = Math.max(...q.orders.filter((o) => o.side === 'bid').map((o) => o.price));
    const wantAsk = ceilTo(Math.max(q.fair + e, q.fair * (1 + cfg.relEdge)), cfg.tick);
    const wantBid = floorTo(Math.min(q.fair - e, q.fair - cfg.relEdge * (1 - q.fair)), cfg.tick);
    assert.equal(ask, Math.max(0.01, wantAsk));
    assert.equal(bid, wantBid);
    assert.ok(bid < q.fair && q.fair < ask);
  }
  // NO side mirrors YES: a deep ITM contract (model ~0.9996) is bid at 0.99 (NO asked at the 1-tick floor).
  const itm = outcomeQuotes({ spot: 72.31, conf: 0.026, strike: 64, side: 'above', sigma: 0.737, tauSeconds: 86400, inventory: 0 }, cfg);
  assert.equal(Math.max(...itm.orders.filter((o) => o.side === 'bid').map((o) => o.price)), 0.99);
});

test('wide Pyth confidence widens the perp spread', () => {
  const tight = perpQuotes(72.31, 0.001, 0, DEFAULT_PERP_QUOTES.SOL);
  const wide = perpQuotes(72.31, 0.5, 0, DEFAULT_PERP_QUOTES.SOL);
  assert.ok(wide.find((o) => o.side === 'bid')!.price < tight.find((o) => o.side === 'bid')!.price);
});

test('outcome quotes straddle fair value within [0.01, 0.99]', () => {
  const input = { spot: 72.31, conf: 0.02, strike: 72, side: 'above' as const, sigma: 0.65, tauSeconds: 1800, inventory: 0 };
  const { fair, orders } = outcomeQuotes(input, DEFAULT_OUTCOME_QUOTES);
  assert.ok(Math.abs(fair - yesFairValue(input)) < 1e-15);
  const bestBid = Math.max(...orders.filter((o) => o.side === 'bid').map((o) => o.price));
  const bestAsk = Math.min(...orders.filter((o) => o.side === 'ask').map((o) => o.price));
  assert.ok(bestBid < fair && fair < bestAsk, `${bestBid} < ${fair} < ${bestAsk}`);
  assert.ok(orders.every((o) => o.price >= 0.01 && o.price <= 0.99));
});

test('deep OTM outcome is quoted one-sided; quotes pulled before expiry', () => {
  const otm = outcomeQuotes({ spot: 72.31, conf: 0.02, strike: 60, side: 'below', sigma: 0.65, tauSeconds: 3600, inventory: 0 }, DEFAULT_OUTCOME_QUOTES);
  assert.ok(otm.fair < 0.001);
  assert.ok(otm.orders.length > 0 && otm.orders.every((o) => o.side === 'ask'));
  const late = outcomeQuotes({ spot: 72.31, conf: 0.02, strike: 72, side: 'above', sigma: 0.65, tauSeconds: 20, inventory: 0 }, DEFAULT_OUTCOME_QUOTES);
  assert.deepEqual(late.orders, []);
});

test('outcome spread widens near the strike close to expiry (higher |delta|)', () => {
  const far = outcomeQuotes({ spot: 72.31, conf: 0.02, strike: 72.3, side: 'above', sigma: 0.65, tauSeconds: 86400, inventory: 0 }, DEFAULT_OUTCOME_QUOTES);
  const near = outcomeQuotes({ spot: 72.31, conf: 0.02, strike: 72.3, side: 'above', sigma: 0.65, tauSeconds: 300, inventory: 0 }, DEFAULT_OUTCOME_QUOTES);
  const width = (o: typeof far) => Math.min(...o.orders.filter((x) => x.side === 'ask').map((x) => x.price)) - Math.max(...o.orders.filter((x) => x.side === 'bid').map((x) => x.price));
  assert.ok(width(near) > width(far), `${width(near)} > ${width(far)}`);
});

test('sameQuotes ignores order and clientId', () => {
  const a = [{ side: 'bid' as const, price: 0.3, size: 5, clientId: 1 }, { side: 'ask' as const, price: 0.4, size: 5, clientId: 2 }];
  assert.ok(sameQuotes(a, [a[1]!, { ...a[0]!, clientId: 9 }]));
  assert.ok(!sameQuotes(a, [a[0]!]));
});

test('mm tick on SimEngine: quotes perps + outcomes, skips unchanged, pulls on stale price and near expiry', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  let now = Date.UTC(2026, 11, 2, 14, 10) / 1000;
  const engine = simEngine({ now: () => now });
  const T = Date.UTC(2026, 11, 2, 15) / 1000;
  await engine.createOutcomeMarkets([
    { asset: 'SOL', side: 'above', strike: 72, expiry: T, series: 'predict-hourly' },
    { asset: 'SOL', side: 'below', strike: 60, expiry: T, series: 'predict-hourly' },
  ]);
  let publish = now;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72.31 : 59750, conf: 0.02, publishTime: publish, source: 'sponsored' as const }) };
  const deps = { engine, prices, log: quiet, assets: ['SOL', 'BTC'] as const, clock: () => now };
  const state = newMmState();
  const markets = await engine.listMarkets();
  const r1 = await mmTick(deps, state, now, markets);
  assert.equal(r1.errors.length, 0, r1.errors.join());
  assert.equal(r1.requoted, 4, '2 perps + 2 outcomes');
  const book = await engine.getBook('SOL-above-72-' + T);
  assert.ok(book.bids[0]!.price < book.asks[0]!.price);
  const r2 = await mmTick(deps, state, now + 1, markets);
  assert.equal(r2.requoted, 0);
  assert.equal(r2.skipped, 4);
  // stale SOL price → SOL perp + SOL outcomes pulled, BTC stays
  publish = now - 1000;
  const r3 = await mmTick({ ...deps, prices: { get: async (a) => ({ ...(await prices.get(a)), publishTime: a === 'SOL' ? now - 1000 : now }) } }, state, now + 20, markets);
  assert.equal(r3.pulled, 3);
  // fresh again, 20 s before expiry → outcomes stay pulled, SOL perp requoted
  publish = T - 20;
  now = T - 20;
  const r4 = await mmTick(deps, state, now, markets);
  assert.equal((await engine.getBook('SOL-above-72-' + T)).bids.length, 0);
  assert.equal(r4.requoted, 1);
});

test('mm pulls quotes on a superseded protect rung (re-centred ladder) so the keeper can close it', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const now = Date.UTC(2026, 11, 2, 16) / 1000;
  const engine = simEngine({ now: () => now });
  await engine.createOutcomeMarkets([{ asset: 'SOL', side: 'below', strike: 68.4, expiry: now + 2 * 86400, series: 'protect-weekly' }]);
  let px = 72;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? px : 59750, conf: 0.02, publishTime: now, source: 'sponsored' as const }) };
  const deps = { engine, prices, log: quiet, assets: ['SOL'] as const, clock: () => now };
  const state = newMmState();
  const markets = (await engine.listMarkets()).filter((m) => m.kind === 'outcome');
  const id = markets[0]!.id;
  await mmTick(deps, state, now, markets);
  assert.ok((await engine.getBook(id)).asks.length > 0, 'active −5% rung is quoted');
  px = 72 * 0.97; // rung is now ~2% below spot: out of band, nobody holds it → superseded
  const r = await mmTick(deps, state, now + 60, markets);
  assert.equal(r.pulled, 1);
  const b = await engine.getBook(id);
  assert.equal(b.bids.length + b.asks.length, 0);
});

test('after an MM restart, quotes left on a superseded rung by the previous run are still pulled', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const now = Date.UTC(2026, 11, 2, 16) / 1000;
  const engine = simEngine({ now: () => now });
  await engine.createOutcomeMarkets([{ asset: 'SOL', side: 'below', strike: 68.4, expiry: now + 2 * 86400, series: 'protect-weekly' }]);
  let px = 72;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? px : 59750, conf: 0.02, publishTime: now, source: 'sponsored' as const }) };
  const deps = { engine, prices, log: quiet, assets: ['SOL'] as const, clock: () => now };
  const markets = (await engine.listMarkets()).filter((m) => m.kind === 'outcome');
  const id = markets[0]!.id;
  await mmTick(deps, newMmState(), now, markets); // previous run quotes it
  px = 72 * 0.97;
  const fresh = newMmState(); // restart: no memory of placed quotes
  const r = await mmTick(deps, fresh, now + 60, markets);
  assert.equal(r.pulled, 1);
  const b = await engine.getBook(id);
  assert.equal(b.bids.length + b.asks.length, 0);
  assert.equal((await mmTick(deps, fresh, now + 120, markets)).pulled, 0, 'no repeat cancel');
});

test('mm keeps quoting a superseded rung that is the roll target of an open auto-roll leg', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const T1 = Date.UTC(2026, 11, 3, 8) / 1000;
  const now = T1 - 3000;
  const engine = simEngine({ now: () => now });
  await engine.createOutcomeMarkets([
    { asset: 'SOL', side: 'below', strike: 63.1, expiry: T1, series: 'protect-daily' },
    { asset: 'SOL', side: 'below', strike: 63.1, expiry: T1 + 86400, series: 'protect-weekly' },
  ]);
  const markets = (await engine.listMarkets()).filter((m) => m.kind === 'outcome');
  const oldM = markets.find((m) => m.kind === 'outcome' && m.expiry === T1)!;
  const tgt = markets.find((m) => m.kind === 'outcome' && m.expiry === T1 + 86400)!;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72 : 59750, conf: 0.02, publishTime: now, source: 'sponsored' as const }) };
  const holder = { address: 'u', owner: 'x', collateral: 100, outcomes: [{ marketId: oldM.id, yes: 30, no: 0, rollCap: 2 }] };
  const withHolder = { ...engine, listAccounts: async () => [holder] };
  await mmTick({ engine: withHolder, prices, log: quiet, assets: ['SOL'] as const, clock: () => now }, newMmState(), now, markets);
  assert.ok((await engine.getBook(tgt.id)).asks.length > 0, 'pinned target quoted although off-ladder');
  // nobody opted in → the same rung is superseded and pulled
  const noHolder = { ...engine, listAccounts: async () => [] };
  const r = await mmTick({ engine: noHolder, prices, log: quiet, assets: ['SOL'] as const, clock: () => now }, newMmState(), now + 60, markets);
  assert.ok(r.pulled >= 1);
  assert.equal((await engine.getBook(tgt.id)).asks.length, 0);
});

test('decision A: on an expiring market with opted-in legs the MM rests roll-close quotes at or through the keeper close limit (>= 90% of model)', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const { rollCloseTicks, KEEPER_CLOSE_FACTOR } = await import('../src/lib/rollPrice.ts');
  const { yesFairValue } = await import('@abhaya/shared');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const T1 = Date.UTC(2026, 11, 2, 17) / 1000;
  const now = T1 - 1767; // the live case: 16:30:33Z, SOL 72.02, "above 72" model 0.522
  const engine = simEngine({ now: () => now, sigma: { SOL: 0.7364 } });
  await engine.createOutcomeMarkets([
    { asset: 'SOL', side: 'above', strike: 72, expiry: T1, series: 'predict-hourly' },
    { asset: 'SOL', side: 'below', strike: 64.8, expiry: T1, series: 'protect-daily' },
  ]);
  const ms = (await engine.listMarkets()).filter((m) => m.kind === 'outcome') as OutcomeMarket[];
  for (const m of ms) m.createdTs = T1 - 7192;
  const atm = ms.find((m) => m.strike === 72)!;
  const otm = ms.find((m) => m.strike === 64.8)!;
  const accounts = [
    { address: 'y', owner: 'x', collateral: 50, outcomes: [{ marketId: atm.id, yes: 10, no: 0, rollCap: 5 }] },
    { address: 'n', owner: 'x', collateral: 50, outcomes: [{ marketId: otm.id, yes: 0, no: 40, rollCap: 5 }] },
  ];
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72.02294503 : 59750, conf: 0.02, publishTime: now, source: 'sponsored' as const }) };
  await mmTick({ engine: { ...engine, listAccounts: async () => accounts }, prices, log: quiet, assets: ['SOL'] as const, clock: () => now }, newMmState(), now, ms);
  const fvAtm = { spot: 72.02294503, strike: 72, sigma: 0.7364, tauSeconds: T1 - now, side: 'above' as const };
  const v = yesFairValue(fvAtm);
  const b = await engine.getBook(atm.id);
  const best = b.bids[0]!;
  assert.ok(best.price * 100 >= rollCloseTicks(true, fvAtm, KEEPER_CLOSE_FACTOR), `roll bid ${best.price} >= keeper limit`);
  assert.ok(best.price >= 0.9 * v, 'clears the program floor');
  assert.ok(b.bids.filter((x) => x.price >= best.price).reduce((s, x) => s + x.size, 0) >= 10, 'for the full opted-in size');
  assert.ok(b.asks.every((a) => a.price > best.price), 'no self-cross');
  // NO holders buy YES back: the MM's ask is at or below the keeper's buy-back limit
  const fvOtm = { spot: 72.02294503, strike: 64.8, sigma: 0.7364, tauSeconds: T1 - now, side: 'below' as const };
  const bo = await engine.getBook(otm.id);
  assert.ok(bo.asks[0]!.price * 100 <= rollCloseTicks(false, fvOtm, KEEPER_CLOSE_FACTOR));
  assert.ok(bo.asks.filter((x) => x.price <= bo.asks[0]!.price).reduce((s, x) => s + x.size, 0) >= 40);
  // the live case: roll bid 0.50 → premium 10 × (0.61 − 0.50) = 1.10, under the 5.00 cap
  assert.equal(best.price, 0.5);
});

test('failover heartbeat: with heartbeatSec the primary re-places unchanged perp quotes every 60 s; without it, it skips', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const t0 = Date.UTC(2026, 11, 2, 18) / 1000;
  const engine = simEngine({ now: () => t0 });
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72 : 59750, conf: 0.02, publishTime: t0, source: 'sponsored' as const }) };
  const perps = (await engine.listMarkets()).filter((m) => m.kind === 'perp');
  const run = async (hb: number | undefined) => {
    const st = newMmState();
    const deps = { engine, prices, log: quiet, assets: ['SOL', 'BTC'] as const, clock: () => t0, minRequoteSec: { perp: 10, outcome: 30 }, ...(hb ? { heartbeatSec: hb } : {}) };
    await mmTick(deps, st, t0, perps);
    const a = await mmTick(deps, st, t0 + 30, perps);
    const b = await mmTick(deps, st, t0 + 61, perps);
    return [a.requoted, b.requoted];
  };
  assert.deepEqual(await run(60), [0, 2], 'unchanged at +30 s; heartbeat at +61 s for both perps');
  assert.deepEqual(await run(undefined), [0, 0]);
});

test('v0.5 order expiry: quotes carry expires_at = now + ttl and are re-placed 60 s before it, unchanged or not', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { mmTick, newMmState } = await import('../src/mm/tick.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const t0 = Date.UTC(2026, 11, 2, 18) / 1000;
  const engine = simEngine({ now: () => t0 });
  await engine.createOutcomeMarkets([{ asset: 'SOL', side: 'below', strike: 68.4, expiry: t0 + 2 * 86400, series: 'protect-weekly' }]);
  let wall = t0;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72 : 59750, conf: 0.02, publishTime: wall, source: 'sponsored' as const }) };
  const ms = await engine.listMarkets();
  const out = ms.find((m) => m.kind === 'outcome')!;
  const perp = ms.find((m) => m.kind === 'perp' && m.asset === 'SOL')!;
  const st = newMmState();
  const deps = { engine, prices, log: quiet, assets: ['SOL'] as const, clock: () => t0, minRequoteSec: { perp: 10, outcome: 30 }, quoteTtlSec: { perp: 180, outcome: 600 }, heartbeatSec: 60 };
  await mmTick(deps, st, t0, [perp, out]);
  assert.equal(engine.quoteExpiry(out.id), t0 + 600);
  assert.equal(engine.quoteExpiry(perp.id), t0 + 180);
  wall = t0 + 500;
  const a = await mmTick(deps, st, t0 + 500, [perp, out]);
  assert.equal(engine.quoteExpiry(out.id), t0 + 600, 'outcome quotes not yet due at 500 s');
  assert.ok(a.requoted >= 1, 'the perp heartbeat');
  wall = t0 + 541;
  await mmTick(deps, st, t0 + 541, [perp, out]);
  assert.equal(engine.quoteExpiry(out.id), t0 + 541 + 600, 're-placed 59 s before expiry');
});
