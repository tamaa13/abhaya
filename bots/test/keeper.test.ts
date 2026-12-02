import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SERIES, closable, dueForSettlement, fundingDue, planNewMarkets } from '../src/keeper/plan.ts';
import type { SeriesConfig } from '../src/keeper/plan.ts';
import { planRolls, scanLiquidations } from '../src/keeper/risk.ts';
import type { AccountSnapshot, Market, OutcomeMarket } from '../src/chain/engine.ts';

const NOW = Date.UTC(2026, 11, 2, 13, 44) / 1000;
const spot = { SOL: 72.31, BTC: 59750 };
const sigma = { SOL: 0.65, BTC: 0.45 };

function om(p: Partial<OutcomeMarket> & Pick<OutcomeMarket, 'id' | 'strike' | 'expiry' | 'side'>): OutcomeMarket {
  return { kind: 'outcome', asset: 'SOL', series: 'protect-daily', replay: false, settled: false, ...p };
}

test('plan lists every enabled series ladder once, and is idempotent', () => {
  const series: SeriesConfig[] = DEFAULT_SERIES.map((s) => ({ ...s, enabled: s.series !== 'demo-10m' }));
  const first = planNewMarkets({ now: NOW, assets: ['SOL', 'BTC'], spot, sigma, series, existing: [] });
  // predict: 2 expiries × 2 assets × 11 strikes × 1 side = 44
  // protect daily + weekly: 2 series × 2 expiries × 2 assets × (11 strikes + 1 extra ATM side) = 96
  assert.equal(first.length, 44 + 96);
  assert.ok(first.filter((m) => m.series === 'predict-hourly').every((m) => m.side === 'above'));
  const prot = first.filter((m) => m.series === 'protect-daily' && m.asset === 'SOL');
  const center = prot.filter((m) => m.side === 'below').map((m) => m.strike).sort((a, b) => b - a)[0]!;
  assert.ok(prot.filter((m) => m.side === 'below').every((m) => m.strike <= center));
  const existing: Market[] = first.map((m, i) => ({ kind: 'outcome', id: `m${i}`, replay: false, settled: false, ...m }));
  assert.equal(planNewMarkets({ now: NOW, assets: ['SOL', 'BTC'], spot, sigma, series, existing }).length, 0);
  // an hour later only the new hourly expiry is missing
  const later = planNewMarkets({ now: NOW + 3600, assets: ['SOL', 'BTC'], spot, sigma, series, existing });
  assert.equal(later.length, 22);
  assert.ok(later.every((m) => m.series === 'predict-hourly'));
});

test('demo series is off by default and small when on', () => {
  const off = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series: DEFAULT_SERIES, existing: [] });
  assert.ok(off.every((m) => m.series !== 'demo-10m'));
  const demo = DEFAULT_SERIES.filter((s) => s.series === 'demo-10m').map((s) => ({ ...s, enabled: true }));
  const on = planNewMarkets({ now: NOW, assets: ['SOL'], spot, sigma, series: demo, existing: [] });
  assert.equal(on.length, 2 * 6); // 2 expiries × (5 strikes + 1 extra ATM side)
});

test('settlement groups by asset+expiry after the grace period; replay uses replay clock', () => {
  const T = Date.UTC(2026, 11, 2, 14) / 1000;
  const ms: Market[] = [
    om({ id: 'a', strike: 70, expiry: T, side: 'below' }),
    om({ id: 'b', strike: 72, expiry: T, side: 'above' }),
    om({ id: 'c', strike: 72, expiry: T, side: 'above', asset: 'BTC' }),
    om({ id: 'd', strike: 72, expiry: T, side: 'above', settled: true }),
    om({ id: 'r', strike: 72, expiry: T - 1000, side: 'above', replay: true, series: 'replay' }),
  ];
  assert.deepEqual(dueForSettlement(ms, T + 2), []);
  const due = dueForSettlement(ms, T + 6);
  assert.deepEqual(due.map((g) => [g.asset, g.marketIds.sort()]), [['SOL', ['a', 'b']], ['BTC', ['c']]]);
  const withReplay = dueForSettlement(ms, T + 6, 5, { SOL: T - 999 });
  assert.ok(withReplay.some((g) => g.replay && g.marketIds[0] === 'r'));
  assert.equal(closable([{ ...ms[3]!, closable: true } as Market]).length, 1);
});

test('funding is due once per hour boundary', () => {
  const h = Date.UTC(2026, 11, 2, 14) / 1000;
  assert.equal(fundingDue(h - 10, h - 1), false);
  assert.equal(fundingDue(h - 10, h), true);
  assert.equal(fundingDue(h, h + 3599), false);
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

test('auto-roll moves expiring protection to the next expiry, nearest strike, only for opted-in open perps', () => {
  const T1 = Date.UTC(2026, 11, 3, 8) / 1000;
  const T2 = T1 + 86400;
  const markets: Market[] = [
    om({ id: 'old', strike: 69, expiry: T1, side: 'below' }),
    om({ id: 'n68', strike: 68, expiry: T2, side: 'below' }),
    om({ id: 'n70', strike: 70, expiry: T2, side: 'below' }),
    om({ id: 'n72', strike: 72, expiry: T2, side: 'below' }),
    om({ id: 'far', strike: 69, expiry: T2 + 86400, side: 'below' }),
  ];
  const perp = { marketId: 'SOL-PERP', asset: 'SOL' as const, size: 5, entry: 72, fundingOwed: 0 };
  const accounts: AccountSnapshot[] = [
    { address: 'opt', owner: 'x', collateral: 100, perp, outcomes: [{ marketId: 'old', yes: 40, no: 0 }], autoRoll: { enabled: true, maxPremiumPerContract: 0.3 } },
    { address: 'off', owner: 'x', collateral: 100, perp, outcomes: [{ marketId: 'old', yes: 40, no: 0 }], autoRoll: { enabled: false, maxPremiumPerContract: 0.3 } },
    { address: 'flat', owner: 'x', collateral: 100, outcomes: [{ marketId: 'old', yes: 40, no: 0 }], autoRoll: { enabled: true, maxPremiumPerContract: 0.3 } },
  ];
  assert.deepEqual(planRolls(accounts, markets, T1 - 3 * 3600), [], 'outside the window');
  const r = planRolls(accounts, markets, T1 - 600);
  // 68 and 70 tie at distance 1 from 69; "below" prefers the lower strike
  assert.deepEqual(r, [{ account: 'opt', from: 'old', to: 'n68', contracts: 40 }]);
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
