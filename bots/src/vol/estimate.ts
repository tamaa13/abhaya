/**
 * σ per asset for the vol updater: 30-day realized vol of hourly closes.
 * Source order (first that works): Pyth Pro history (only with PYTH_API_KEY), Coinbase, Binance.
 */
import { realizedVol } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import { fetchCandles } from '../lib/candles.ts';
import { proHistory, pythApiKey } from '../lib/pyth.ts';

export interface SigmaEstimate {
  asset: Asset;
  sigma: number;
  /** Before clamping. */
  raw: number;
  source: 'pyth' | 'coinbase' | 'binance';
  bars: number;
  from: number;
  to: number;
  urls: string[];
  /** Sources tried first that failed (e.g. Coinbase down → Binance), with their errors. */
  fellBackFrom?: string[];
}

export const SIGMA_BOUNDS = { min: 0.2, max: 3.0 } as const;
const DAY = 86_400;

export function clampSigma(s: number): number {
  return Math.min(SIGMA_BOUNDS.max, Math.max(SIGMA_BOUNDS.min, s));
}

/**
 * Post when σ moved by ≥ minRelChange, or the on-chain value is older than maxAgeSec.
 * The program blocks protected users' initial checks once σ is > 6 h old (SigmaStale), so
 * the default refreshes well inside that: every hourly pass (50 min threshold).
 */
export function shouldPost(current: number | null, next: number, lastPostTs: number | null, now: number, minRelChange = 0.02, maxAgeSec = 50 * 60): boolean {
  if (current === null || !(current > 0) || lastPostTs === null) return true;
  if (Math.abs(next / current - 1) >= minRelChange) return true;
  return now - lastPostTs >= maxAgeSec;
}

export async function estimateSigma(asset: Asset, nowSec = Math.floor(Date.now() / 1000), days = 30): Promise<SigmaEstimate> {
  const to = Math.floor(nowSec / 3600) * 3600;
  const from = to - days * DAY;
  const errors: string[] = [];
  const attempts: Array<() => Promise<{ source: SigmaEstimate['source']; closes: number[]; urls: string[] }>> = [];
  if (pythApiKey()) {
    attempts.push(async () => {
      const r = await proHistory({ symbol: `Crypto.${asset}/USD`, resolution: '60', from, to: to - 1 });
      return { source: 'pyth', closes: r.candles.map((c) => c.c), urls: [r.url] };
    });
  }
  for (const src of ['coinbase', 'binance'] as const) {
    attempts.push(async () => {
      const s = await fetchCandles(src, asset, 3600, from, to);
      return { source: src, closes: s.candles.map((c) => c.c), urls: s.urls };
    });
  }
  for (const a of attempts) {
    try {
      const r = await a();
      // Require ≥ 90% of the hourly bars so a partial outage can't produce a noisy σ.
      if (r.closes.length < 0.9 * days * 24) throw new Error(`${r.source}: only ${r.closes.length} bars`);
      const raw = realizedVol(r.closes, 3600);
      return { asset, sigma: clampSigma(raw), raw, source: r.source, bars: r.closes.length, from, to, urls: r.urls, ...(errors.length ? { fellBackFrom: [...errors] } : {}) };
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(`no σ source worked for ${asset}: ${errors.join(' | ')}`);
}
