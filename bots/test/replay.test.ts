import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_REPLAY, buildPath, priceAt, replayExpiries, replayTime } from '../src/replay/player.ts';
import type { ReplayFixture } from '../src/replay/player.ts';

const fx = JSON.parse(readFileSync(new URL('../fixtures/replay-2025-10-10.coinbase.json', import.meta.url), 'utf8')) as ReplayFixture;

test('ohlc path visits every bar extreme in the assumed order; close path is just closes', () => {
  const bars: Array<[number, number, number, number, number]> = [
    [0, 10, 12, 9, 9.5], // down bar: O H L C
    [60, 9.5, 11, 9.4, 10.8], // up bar: O L H C
  ];
  assert.deepEqual(buildPath(bars, 'ohlc').map((p) => p.price), [10, 12, 9, 9.5, 9.5, 9.4, 11, 10.8]);
  assert.deepEqual(buildPath(bars, 'close'), [{ t: 59, price: 9.5 }, { t: 119, price: 10.8 }]);
});

test('priceAt is a step function and never invents prices', () => {
  const path = [{ t: 0, price: 1 }, { t: 15, price: 2 }, { t: 30, price: 3 }];
  assert.equal(priceAt(path, -1), null);
  assert.equal(priceAt(path, 0)!.price, 1);
  assert.equal(priceAt(path, 14.9)!.price, 1);
  assert.equal(priceAt(path, 15)!.price, 2);
  assert.equal(priceAt(path, 1e9)!.price, 3);
});

test('replay clock maps wall time at speed, stops or loops at the end', () => {
  const cfg = { ...DEFAULT_REPLAY, speed: 10 };
  assert.equal(replayTime(cfg, 0, 0), cfg.start);
  assert.equal(replayTime(cfg, 0, 60_000), cfg.start + 600);
  assert.equal(replayTime(cfg, 0, 1e9), null);
  assert.equal(replayTime({ ...cfg, loop: true }, 0, ((cfg.end - cfg.start) / 10 + 6) * 1000), cfg.start + 60);
  assert.deepEqual(replayExpiries(cfg).length, 4);
});

test('the real fixture: SOL path through the default window shows the 10 Oct wick', () => {
  const sol = fx.assets.SOL!.candles;
  const path = buildPath(sol, 'ohlc');
  const window = path.filter((p) => p.t >= DEFAULT_REPLAY.start && p.t <= DEFAULT_REPLAY.end);
  const min = Math.min(...window.map((p) => p.price));
  const before = priceAt(path, Date.UTC(2025, 9, 10, 20, 45) / 1000)!.price;
  // Coinbase SOL-USD: 207.56 at 20:45Z, low 176.85 at 21:25Z (−14.8%).
  // (It also spiked UP to 210 at 21:33Z during the dislocation; that is in the data too.)
  assert.equal(before, 207.56);
  assert.equal(min, 176.85);
  assert.ok(min / before - 1 < -0.14);
  assert.equal(Math.max(...window.map((p) => p.price)), 210);
});

test('replay crossings and strikes', async () => {
  const { expiriesCrossed, replayStrikes } = await import('../src/replay/player.ts');
  assert.deepEqual(expiriesCrossed([100, 200, 300], 100, 250), [200]);
  assert.deepEqual(expiriesCrossed([300, 100, 200], 0, 300), [100, 200, 300]);
  assert.deepEqual(expiriesCrossed([100], 100, 100), []);
  // Coinbase SOL at 20:30Z ≈ 206.9 → unit 1 → 186, 191, 197, 202, 207
  assert.deepEqual(replayStrikes(206.9), [186, 191, 197, 202, 207]);
  const btc = replayStrikes(116800);
  assert.equal(btc.length, 5);
  assert.ok(btc.every((k) => k % 500 === 0), `${btc}`);
});
