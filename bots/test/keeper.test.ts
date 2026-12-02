import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SERIES, PROTECT_OFFSETS, RECENTER, closable, dueForSettlement, fundingDue, pctLadder, pctStrikeUnit, planNewMarkets } from '../src/keeper/plan.ts';
import type { SeriesConfig } from '../src/keeper/plan.ts';
import { planRolls, scanLiquidations } from '../src/keeper/risk.ts';
import type { AccountSnapshot, Market, OutcomeMarket } from '../src/chain/engine.ts';

const NOW = Date.UTC(2026, 11, 2, 13, 44) / 1000;
const spot = { SOL: 72.31, BTC: 59750 };
const sigma = { SOL: 0.65, BTC: 0.45 };

function om(p: Partial<OutcomeMarket> & Pick<OutcomeMarket, 'id' | 'strike' | 'expiry' | 'side'>): OutcomeMarket {
  return { kind: 'outcome', asset: 'SOL', series: 'protect-daily', settled: false, ...p };
}

test('plan lists every enabled series ladder once, and is idempotent', () => {
  const series: SeriesConfig[] = DEFAULT_SERIES.map((s) => ({ ...s, enabled: s.series !== 'demo-10m' }));
  const first = planNewMarkets({ now: NOW, assets: ['SOL', 'BTC'], spot, sigma, series, existing: [] });
  // Expiries at Wed 13:44Z: hourly 14:00, 15:00 (5 near-the-money strikes per asset);
  // daily Thu 08:00 and weekly Fri 08:00 (8 fixed-distance protect strikes per asset)
  // → 2×2×5 + 2×2×8 = 52
  assert.equal(first.length, 52);
  const keys = first.map((m) => `${m.asset}:${m.side}:${m.strike}:${m.expiry}`);
  assert.equal(new Set(keys).size, keys.length, 'no duplicate (asset, side, strike, expiry): PDAs would collide');
  const fri = Date.UTC(2026, 11, 4, 8) / 1000;
  assert.ok(first.filter((m) => m.expiry === fri).every((m) => m.series === 'protect-weekly'), 'shared expiry labelled with the longest series');
  assert.ok(first.filter((m) => m.series === 'predict-hourly').every((m) => m.side === 'above'));
  const prot = first.filter((m) => m.series.startsWith('protect') && m.asset === 'SOL');
  const maxBelow = Math.max(...prot.filter((m) => m.side === 'below').map((m) => m.strike));
  const minAbove = Math.min(...prot.filter((m) => m.side === 'above').map((m) => m.strike));
  assert.ok(maxBelow < minAbove, 'below strikes sit under above strikes');
  assert.equal(new Set(prot.map((m) => `${m.expiry}:${m.strike}`)).size, prot.length, 'one market per strike');
  const existing: Market[] = first.map((m, i) => ({ kind: 'outcome', id: `m${i}`, settled: false, ...m }));
  assert.equal(planNewMarkets({ now: NOW, assets: ['SOL', 'BTC'], spot, sigma, series, existing }).length, 0);
  // an hour later only the new hourly expiry is missing
  const later = planNewMarkets({ now: NOW + 3600, assets: ['SOL', 'BTC'], spot, sigma, series, existing });
  assert.equal(later.length, 10);
  assert.ok(later.every((m) => m.series === 'predict-hourly'));
});

test('a daily and weekly ladder on the same Friday expiry merge into one set of markets', () => {
  const thu = Date.UTC(2026, 11, 3, 9) / 1000; // after Thursday's daily cut: next daily = Fri 08:00 = next weekly
  const series = DEFAULT_SERIES.filter((s) => s.series.startsWith('protect'));
  const plan = planNewMarkets({ now: thu, assets: ['SOL'], spot, sigma, series, existing: [] });
  assert.equal(plan.length, 8, 'identical daily and weekly fixed-distance ladders merge to 8 markets');
  assert.ok(plan.every((m) => m.series === 'protect-weekly' && m.expiry === Date.UTC(2026, 11, 4, 8) / 1000));
});

test('protect ladder: fixed distances on both sides (SOL ±5/7.5/10/15%, BTC ±2.5/3.75/5/7.5%), rounded to ~0.25% of spot', () => {
  const sol = pctLadder(71.87, PROTECT_OFFSETS.SOL);
  assert.deepEqual(sol.filter((x) => x.side === 'below').map((x) => x.strike), [68.2, 66.4, 64.6, 61]);
  assert.deepEqual(sol.filter((x) => x.side === 'above').map((x) => x.strike), [75.4, 77.2, 79, 82.6]);
  const btc = pctLadder(59365, PROTECT_OFFSETS.BTC);
  assert.equal(pctStrikeUnit(59365), 200);
  assert.deepEqual(btc.filter((x) => x.side === 'below').map((x) => x.strike), [57800, 57200, 56400, 55000]);
});

test('with PROTECT_RECENTER, protect ladders re-centre past their threshold (daily 2.5% SOL, weekly 5%); new strikes only', () => {
  const series = DEFAULT_SERIES.filter((s) => s.series.startsWith('protect')).map((s) =>
    s.ladder.kind === 'pct' ? { ...s, ladder: { ...s.ladder, recenter: s.series === 'protect-weekly' ? RECENTER.weekly : RECENTER.daily } } : s,
  );
  const off = DEFAULT_SERIES.filter((s) => s.series.startsWith('protect'));
  const base = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series: off, existing: [] });
  const baseExisting: Market[] = base.map((m, i) => ({ kind: 'outcome', id: `q${i}`, settled: false, ...m }));
  assert.equal(planNewMarkets({ now: NOW + 600, assets: ['SOL'], spot: { ...spot, SOL: spot.SOL * 0.9 }, sigma, series: off, existing: baseExisting }).length, 0, 'default: never re-centres');
  const first = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series, existing: [] });
  const existing: Market[] = first.map((m, i) => ({ kind: 'outcome', id: `p${i}`, settled: false, ...m }));
  const at = (px: number) => planNewMarkets({ now: NOW + 600, assets: ['SOL'], spot: { ...spot, SOL: px }, sigma, series, existing });
  assert.equal(at(spot.SOL * 0.985).length, 0, '1.5% drift: both ladders still cover');
  const moved = at(spot.SOL * 0.97);
  const thu = Date.UTC(2026, 11, 3, 8) / 1000;
  assert.ok(moved.length > 0 && moved.every((m) => m.expiry === thu), '3% drift re-lays the daily ladder only');
  const keys = new Set(first.map((m) => `${m.side}:${m.strike}:${m.expiry}`));
  assert.ok(moved.every((m) => !keys.has(`${m.side}:${m.strike}:${m.expiry}`)), 'never re-plans an existing market');
  assert.ok(at(spot.SOL * 0.94).some((m) => m.series === 'protect-weekly'), '6% drift also re-lays the weekly');
});

test('demo series is off by default and small when on', () => {
  const off = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series: DEFAULT_SERIES, existing: [] });
  assert.ok(off.every((m) => m.series !== 'demo-10m'));
  const demo = DEFAULT_SERIES.filter((s) => s.series === 'demo-10m').map((s) => ({ ...s, enabled: true }));
  const on = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series: demo, existing: [] });
  assert.equal(on.length, 2 * 5); // 2 expiries × 5 strikes
});

test('settlement groups by asset+expiry after the grace period', () => {
  const T = Date.UTC(2026, 11, 2, 14) / 1000;
  const ms: Market[] = [
    om({ id: 'a', strike: 70, expiry: T, side: 'below' }),
    om({ id: 'b', strike: 72, expiry: T, side: 'above' }),
    om({ id: 'c', strike: 72, expiry: T, side: 'above', asset: 'BTC' }),
    om({ id: 'd', strike: 72, expiry: T, side: 'above', settled: true }),
  ];
  assert.deepEqual(dueForSettlement(ms, T + 2), []);
  const due = dueForSettlement(ms, T + 6);
  assert.deepEqual(due.map((g) => [g.asset, g.marketIds.sort()]), [['SOL', ['a', 'b']], ['BTC', ['c']]]);
  assert.equal(closable([{ ...ms[3]!, closable: true } as Market]).length, 1);
});

test('funding is due a full hour after the last crank (program: now >= last + 3600)', () => {
  const h = Date.UTC(2026, 11, 2, 14) / 1000;
  assert.equal(fundingDue(h - 10, h), false, 'an hour boundary alone is not enough');
  assert.equal(fundingDue(h - 10, h + 3589), false);
  assert.equal(fundingDue(h - 10, h + 3590), true);
});

test('liquidation scan flags under-margined accounts, worst first; protection helps', () => {
  const perp = { marketId: 'SOL-PERP', asset: 'SOL' as const, entry: 80, fundingOwed: 0 };
  const accounts: AccountSnapshot[] = [
    { address: 'healthy', owner: 'x', collateral: 1000, perp: { ...perp, size: 1 }, outcomes: [] },
    { address: 'bad', owner: 'x', collateral: 70, perp: { ...perp, size: 10 }, outcomes: [] },
    { address: 'worse', owner: 'x', collateral: 60, perp: { ...perp, size: 10 }, outcomes: [] },
    { address: 'hedged', owner: 'x', collateral: 70, perp: { ...perp, size: 10 }, outcomes: [{ marketId: 'p', yes: 200, no: 0 }] },
    { address: 'noperp', owner: 'x', collateral: 0, outcomes: [] },
  ];
  const markets = new Map<string, Market>([['p', om({ id: 'p', strike: 74, expiry: NOW + 86400, side: 'below' })]]);
  const c = scanLiquidations(accounts, { now: NOW, spot, sigma, markets });
  assert.deepEqual(c.map((x) => x.address), ['worse', 'bad']);
  assert.ok(c.every((x) => x.healthRatio < 1));
});

test('auto-roll (v0.2): opted-in legs only, inside [T − min(1h, life/4), T), next expiry, nearest strike', () => {
  const T1 = Date.UTC(2026, 11, 3, 8) / 1000;
  const T2 = T1 + 86400;
  const markets: Market[] = [
    om({ id: 'old', strike: 69, expiry: T1, side: 'below', createdTs: T1 - 86400 }),
    om({ id: 'n68', strike: 68, expiry: T2, side: 'below' }),
    om({ id: 'n70', strike: 70, expiry: T2, side: 'below' }),
    om({ id: 'n72', strike: 72, expiry: T2, side: 'below' }),
    om({ id: 'far', strike: 69, expiry: T2 + 86400, side: 'below' }),
  ];
  const perp = { marketId: 'SOL-PERP', asset: 'SOL' as const, size: 5, entry: 72, fundingOwed: 0 };
  const accounts: AccountSnapshot[] = [
    { address: 'opt', owner: 'x', collateral: 100, perp, outcomes: [{ marketId: 'old', yes: 40, no: 0, rollCap: 3 }] },
    { address: 'off', owner: 'x', collateral: 100, perp, outcomes: [{ marketId: 'old', yes: 40, no: 0 }] },
    { address: 'no', owner: 'x', collateral: 100, outcomes: [{ marketId: 'old', yes: 0, no: 25, rollCap: 2 }] },
  ];
  // life = 1 day → window = [T − 1h, T); the last 20 s are left out so the tx lands in time
  assert.deepEqual(planRolls(accounts, markets, T1 - 3601), [], 'before the window');
  assert.deepEqual(planRolls(accounts, markets, T1 - 10), [], 'too close to T');
  const r = planRolls(accounts, markets, T1 - 600);
  // 68 and 70 tie at distance 1 from 69; "below" prefers the lower strike. NO holders roll too.
  assert.deepEqual(r, [
    { account: 'opt', from: 'old', to: 'n68', contracts: 40 },
    { account: 'no', from: 'old', to: 'n68', contracts: 25 },
  ]);
  // short-lived market: life 40 min → window = last 10 min
  const short = [om({ id: 'h', strike: 69, expiry: T1, side: 'below', createdTs: T1 - 2400 }), om({ id: 'h2', strike: 69, expiry: T2, side: 'below' })];
  const acc = [{ address: 'p', owner: 'x', collateral: 1, outcomes: [{ marketId: 'h', yes: 1, no: 0, rollCap: 1 }] }];
  assert.deepEqual(planRolls(acc, short, T1 - 601), []);
  assert.equal(planRolls(acc, short, T1 - 599).length, 1);
});

test('settlement classification: wait before T, ready in window, late after (never an admin price)', async () => {
  const { classify, feedStale } = await import('../src/keeper/settlement.ts');
  const T = 1_000_000;
  assert.equal(classify(T - 1, T, 120), 'wait');
  assert.equal(classify(T, T, 120), 'ready');
  assert.equal(classify(T + 120, T, 120), 'ready');
  assert.equal(classify(T + 121, T, 120), 'late');
  assert.equal(feedStale(T, T + 1800), false);
  assert.equal(feedStale(T, T + 1801), true);
});

test('keeper tick on SimEngine: lists, settles after T (late flagged), cranks funding, closes', async () => {
  const { simEngine } = await import('../src/chain/sim.ts');
  const { keeperTick } = await import('../src/keeper/tick.ts');
  const { DEFAULT_SERIES: S } = await import('../src/keeper/plan.ts');
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  let clock = Date.UTC(2026, 11, 2, 13, 44) / 1000;
  const engine = simEngine({ now: () => clock });
  let publish = clock;
  const prices = { get: async (a: 'SOL' | 'BTC') => ({ price: a === 'SOL' ? 72.31 : 59750, conf: 0.02, publishTime: publish, source: 'sponsored' as const }) };
  const settlement = {
    resolve: async (asset: 'SOL' | 'BTC', expiry: number) =>
      publish < expiry
        ? { status: 'wait' as const, publishTime: publish }
        : { status: 'ready' as const, price: { asset, expiry, priceAccount: 'feed', price: 72, publishTime: publish, late: publish > expiry + 120 } },
  };
  const deps = { engine, prices, settlement, log: quiet, assets: ['SOL', 'BTC'] as const, series: S };
  const r1 = await keeperTick(deps, clock);
  assert.equal(r1.listed, 52);
  assert.equal(r1.errors.length, 0);
  // 14:00 expiry passes; feed publishes at 14:00:31 → normal settle of both assets' hourly ladders
  clock = Date.UTC(2026, 11, 2, 14, 0, 40) / 1000;
  publish = clock - 9;
  const r2 = await keeperTick(deps, clock);
  assert.equal(r2.settledGroups, 2);
  assert.equal(r2.late, 0);
  assert.equal(r2.funded, 0, 'perps were cranked at 13:44; not due until 14:44');
  const r3 = await keeperTick(deps, clock + 5);
  assert.equal(r3.closed, 10, 'settled markets are closed for rent');
  assert.equal(r3.funded, 0);
  // keeper was down across 15:00; first update it sees is 5 minutes late → late flag
  clock = Date.UTC(2026, 11, 2, 15, 6) / 1000;
  publish = clock - 60;
  const r4 = await keeperTick(deps, clock);
  assert.equal(r4.late, r4.settledGroups);
  assert.equal(r4.funded, 2, 'a full hour since the 13:44 crank → SOL-PERP and BTC-PERP cranked');
  assert.ok(r4.settledGroups >= 2);
  assert.ok(engine.events.some((e) => e.kind === 'settleOutcomes' && e.late === true));
});

test('auto-roll crosses daily → weekly label for continuous cover, never into predict or demo', () => {
  const thu = Date.UTC(2026, 11, 3, 8) / 1000;
  const fri = thu + 86400;
  const markets: Market[] = [
    om({ id: 'thu', strike: 69, expiry: thu, side: 'below' }),
    om({ id: 'demo', strike: 69, expiry: thu + 600, side: 'below', series: 'demo-10m' }),
    om({ id: 'pred', strike: 69, expiry: thu + 3600, side: 'below', series: 'predict-hourly' }),
    om({ id: 'fri', strike: 69, expiry: fri, side: 'below', series: 'protect-weekly' }),
  ];
  const acct: AccountSnapshot = {
    address: 'a', owner: 'x', collateral: 100,
    perp: { marketId: 'SOL-PERP', asset: 'SOL', size: 2, entry: 72, fundingOwed: 0 },
    outcomes: [{ marketId: 'thu', yes: 10, no: 0, rollCap: 0.5 }],
  };
  assert.deepEqual(planRolls([acct], markets, thu - 300), [{ account: 'a', from: 'thu', to: 'fri', contracts: 10 }]);
});
