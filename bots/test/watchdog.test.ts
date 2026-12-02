import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, transitions } from '../src/watchdog/check.ts';
import type { Condition } from '../src/watchdog/check.ts';

const now = 1_800_000_000;
const up = (state: Record<string, number>) => ({ alive: true, state });

test('watchdog: down only after 5 min, stale keeper/mm/health/vol, low SOL', () => {
  const s = {
    keeper: up({ startedAt: now - 3600, lastTickAt: now - 301, keeperSol: 0.25, keeperSolAt: now - 60 }),
    mm: up({ startedAt: now - 3600, lastTxAt: now - 20 }),
    vol: up({ startedAt: now - 3600, sigmaUpdatedTs_SOL: now - 5 * 3600 - 1, sigmaUpdatedTs_BTC: now - 600 }),
    health: { alive: false, state: {} },
  };
  const c1 = evaluate(s, now, { downSince: { health: now - 120 } });
  assert.deepEqual(c1.map((c) => c.key).sort(), ['keeper low-sol', 'keeper stale', 'vol stale']);
  const c2 = evaluate(s, now, { downSince: { health: now - 301 } });
  assert.ok(c2.some((c) => c.key === 'health down' && c.since === now - 301));
  assert.equal(evaluate({ mm: up({ startedAt: now - 100 }) }, now).length, 0, 'fresh start, no tx yet: not stale');
});

test('watchdog: ALERT once per incident, RECOVERED once when it clears', () => {
  const open = new Map<string, Condition>();
  const c = { key: 'mm stale', svc: 'mm', what: 'stale', since: now - 400 };
  assert.equal(transitions(open, [c]).alerts.length, 1);
  assert.equal(transitions(open, [c]).alerts.length, 0, 'not repeated');
  const r = transitions(open, []);
  assert.equal(r.recovered.length, 1);
  assert.equal(transitions(open, []).recovered.length, 0);
});
