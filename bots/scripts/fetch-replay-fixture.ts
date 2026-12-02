/**
 * Day-1 spike (b): 1-minute SOL/USD and BTC/USD for the 10–11 Oct 2025 liquidation event,
 * from the official Pyth Pro History API, plus 30-day realized volatility.
 *
 * Output: bots/fixtures/replay-2025-10-10.json (source URLs recorded inside).
 * Run: pnpm fixture:replay   (needs PYTH_API_KEY, see bots/README.md)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PYTH_FEED_IDS, realizedVol } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import { proHistory } from '../src/lib/pyth.ts';
import type { Candle } from '../src/lib/pyth.ts';

const ASSETS: Asset[] = ['SOL', 'BTC'];
const DAY = 86_400;
/** Replay window: 10 Oct 2025 00:00 UTC to 12 Oct 2025 00:00 UTC. */
const FROM = Date.UTC(2025, 9, 10) / 1000;
const TO = Date.UTC(2025, 9, 12) / 1000;
/** Vol windows: 30 days before the event, and 30 days before now. */
const VOL_WINDOWS = [
  { label: 'pre-event (2025-09-10 → 2025-10-10)', to: FROM },
  { label: 'trailing (30d to fetch time)', to: Math.floor(Date.now() / 1000 / 3600) * 3600 },
];

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'fixtures', 'replay-2025-10-10.json');

/** Fetch in day-sized chunks to stay under any per-request bar limit. */
async function fetchRange(symbol: string, resolution: string, from: number, to: number, chunk: number) {
  const urls: string[] = [];
  const candles: Candle[] = [];
  for (let a = from; a < to; a += chunk) {
    const b = Math.min(a + chunk, to) - 1;
    const r = await proHistory({ symbol, resolution, from: a, to: b });
    urls.push(r.url);
    candles.push(...r.candles);
    await new Promise((res) => setTimeout(res, 250));
  }
  const seen = new Set<number>();
  const uniq = candles.filter((c) => (seen.has(c.t) ? false : (seen.add(c.t), true))).sort((x, y) => x.t - y.t);
  return { urls, candles: uniq };
}

/** Largest peak-to-trough fall, peak taken before the trough. */
function maxDrawdown(candles: Candle[]): { pct: number; peak: Candle; trough: Candle } {
  let peak = candles[0]!;
  let best = { pct: 0, peak, trough: peak };
  for (const c of candles) {
    if (c.h > peak.h) peak = c;
    const dd = c.l / peak.h - 1;
    if (dd < best.pct) best = { pct: dd, peak, trough: c };
  }
  return best;
}

function gaps(candles: Candle[], step: number): number {
  let g = 0;
  for (let i = 1; i < candles.length; i++) g += Math.max(0, (candles[i]!.t - candles[i - 1]!.t) / step - 1);
  return g;
}

const out: Record<string, unknown> = {
  description: 'Real SOL/USD and BTC/USD prices from Pyth for the 10 Oct 2025 liquidation event. Used by the "Replay 10 Oct 2025" mode.',
  source: { provider: 'Pyth Pro History API (TradingView UDF)', docs: 'https://docs.pyth.network/price-feeds/pro/api/history' },
  fetchedAt: new Date().toISOString(),
  window: { from: FROM, to: TO, fromIso: new Date(FROM * 1000).toISOString(), toIso: new Date(TO * 1000).toISOString() },
  resolutionSeconds: 60,
  columns: ['t', 'open', 'high', 'low', 'close'],
  assets: {} as Record<string, unknown>,
};

for (const asset of ASSETS) {
  const symbol = `Crypto.${asset}/USD`;
  const minute = await fetchRange(symbol, '1', FROM, TO, DAY);
  if (minute.candles.length === 0) throw new Error(`${symbol}: no 1-minute data returned for the replay window`);
  const vols = [];
  for (const w of VOL_WINDOWS) {
    // Hourly closes over 30 days: 720 returns, robust to minute-level microstructure noise.
    const h = await fetchRange(symbol, '60', w.to - 30 * DAY, w.to, 10 * DAY);
    const closes = h.candles.map((c) => c.c);
    vols.push({
      window: w.label,
      from: new Date((w.to - 30 * DAY) * 1000).toISOString(),
      to: new Date(w.to * 1000).toISOString(),
      bars: closes.length,
      resolution: '1h closes, log returns, sample stdev, annualized ×√8760',
      sigma: closes.length > 2 ? realizedVol(closes, 3600) : null,
      sourceUrls: h.urls,
    });
  }
  const closes = minute.candles.map((c) => c.c);
  const lo = minute.candles.reduce((m, c) => (c.l < m.l ? c : m));
  const hi = minute.candles.reduce((m, c) => (c.h > m.h ? c : m));
  (out.assets as Record<string, unknown>)[asset] = {
    symbol,
    feedId: PYTH_FEED_IDS[asset],
    sourceUrls: minute.urls,
    bars: minute.candles.length,
    missingBars: gaps(minute.candles, 60),
    summary: {
      firstClose: closes[0],
      lastClose: closes.at(-1),
      low: { price: lo.l, at: new Date(lo.t * 1000).toISOString() },
      high: { price: hi.h, at: new Date(hi.t * 1000).toISOString() },
      maxDrawdown: (() => {
        const d = maxDrawdown(minute.candles);
        return {
          pct: Number((d.pct * 100).toFixed(2)),
          peak: { price: d.peak.h, at: new Date(d.peak.t * 1000).toISOString() },
          trough: { price: d.trough.l, at: new Date(d.trough.t * 1000).toISOString() },
        };
      })(),
      realizedVolOverWindow1m: realizedVol(closes, 60),
    },
    realizedVol30d: vols,
    candles: minute.candles.map((c) => [c.t, c.o, c.h, c.l, c.c]),
  };
  console.log(`${symbol}: ${minute.candles.length} 1m bars, low ${lo.l} @ ${new Date(lo.t * 1000).toISOString()}, 30d σ ${vols.map((v) => v.sigma?.toFixed(3)).join(' / ')}`);
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(out) + '\n');
console.log(`wrote ${OUT}`);
