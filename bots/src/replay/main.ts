/**
 * Replay feeder: drives the "Replay 10 Oct 2025" markets with real historical prices
 * (Coinbase 1-minute, cross-checked against Binance; see fixtures/replay-2025-10-10.diff.md).
 *
 * Each tick it advances the replay clock and writes the ReplayOracle(s). When the clock
 * crosses an outcome expiry it first pushes the price AT the expiry, then settles that
 * expiry's replay markets, and only then moves on: the replay analogue of "first update
 * at or after T". It also lists the replay ladders, cranks replay funding, liquidates
 * replay accounts at replay prices, and quotes the replay books.
 *
 *   pnpm replay            (ENGINE=anchor)
 *   pnpm replay --dry-run  (SimEngine)
 * Env: REPLAY_SOURCE=coinbase|binance, REPLAY_PATH=ohlc|close, REPLAY_SPEED=10,
 *      REPLAY_START / REPLAY_END (ISO), REPLAY_LOOP=1, REPLAY_TICK_MS=1000, REPLAY_EXPIRY_EVERY=1800
 */
import { readFileSync } from 'node:fs';
import type { Asset } from '@abhaya/shared';
import type { Market, NewOutcomeMarket, OutcomeMarket, ReplayPricePoint } from '../chain/engine.ts';
import { makeEngine } from '../chain/index.ts';
import { connectGuarded } from '../lib/cluster.ts';
import { errMsg, logger } from '../lib/log.ts';
import { replaySource } from '../price/sources.ts';
import { fundingDue } from '../keeper/plan.ts';
import { scanLiquidations } from '../keeper/risk.ts';
import { mmTick, newMmState } from '../mm/tick.ts';
import { DEFAULT_REPLAY, buildPath, expiriesCrossed, priceAt, replayExpiries, replayStrikes, replayTime } from './player.ts';
import type { PathMode, PathPoint, ReplayClockConfig } from './player.ts';

const log = logger('replay');
const ASSETS: Asset[] = ['SOL', 'BTC'];
const source = process.env.REPLAY_SOURCE ?? 'coinbase';
const mode = (process.env.REPLAY_PATH ?? 'ohlc') as PathMode;
const TICK_MS = Number(process.env.REPLAY_TICK_MS ?? 1000);
const cfg: ReplayClockConfig = {
  start: process.env.REPLAY_START ? Date.parse(process.env.REPLAY_START) / 1000 : DEFAULT_REPLAY.start,
  end: process.env.REPLAY_END ? Date.parse(process.env.REPLAY_END) / 1000 : DEFAULT_REPLAY.end,
  speed: Number(process.env.REPLAY_SPEED ?? DEFAULT_REPLAY.speed),
  loop: process.env.REPLAY_LOOP === '1',
};
if (cfg.loop) throw new Error('REPLAY_LOOP=1 needs program support for resetting replay markets; not enabled yet');

const fixturePath = new URL(`../../fixtures/replay-2025-10-10.${source}.json`, import.meta.url);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
  provider: string;
  assets: Record<Asset, { candles: Array<[number, number, number, number, number]>; realizedVol30d: { preEvent: { sigma: number } } }>;
};
const paths: Partial<Record<Asset, PathPoint[]>> = {};
const sigma: Partial<Record<Asset, number>> = {};
for (const a of ASSETS) {
  paths[a] = buildPath(fixture.assets[a].candles, mode);
  sigma[a] = fixture.assets[a].realizedVol30d.preEvent.sigma;
}
const expiries = replayExpiries(cfg, Number(process.env.REPLAY_EXPIRY_EVERY ?? 1800));

const { cluster } = await connectGuarded();
const engine = await makeEngine('replay');
log.info('replay up', {
  cluster,
  engine: engine.cluster,
  provider: fixture.provider,
  mode,
  window: [new Date(cfg.start * 1000).toISOString(), new Date(cfg.end * 1000).toISOString()],
  speed: cfg.speed,
  wallMinutes: (cfg.end - cfg.start) / cfg.speed / 60,
  expiries: expiries.map((e) => new Date(e * 1000).toISOString()),
  sigma,
});

function pointsAt(t: number): ReplayPricePoint[] {
  return ASSETS.map((asset) => {
    const p = priceAt(paths[asset]!, t);
    if (!p) throw new Error(`no ${asset} price at replay ${t}`);
    return { asset, price: p.price, replayTs: t, sourceTs: Math.floor(p.t / 60) * 60 };
  });
}

// 1. Start (reset) the replay clock at `start`. Ladders are laid off the start price and
//    listed lazily, two expiries ahead, to keep the devnet rent float at ~20 markets; the
//    keeper claims and closes settled replay markets like live ones.
await engine.pushReplayPrices(pointsAt(cfg.start), { reset: true });
const startPx = Object.fromEntries(pointsAt(cfg.start).map((p) => [p.asset, p.price])) as Record<Asset, number>;
async function listReplay(upto: number): Promise<void> {
  const existing = new Set(
    (await engine.listMarkets()).filter((m): m is OutcomeMarket => m.kind === 'outcome' && m.replay).map((m) => `${m.asset}:${m.strike}:${m.expiry}`),
  );
  const listing: NewOutcomeMarket[] = [];
  for (const expiry of expiries.slice(0, upto)) {
    for (const asset of ASSETS) {
      for (const strike of replayStrikes(startPx[asset])) {
        if (existing.has(`${asset}:${strike}:${expiry}`)) continue;
        listing.push({ asset, side: 'below', strike, expiry, series: 'replay', replay: true, sigma: sigma[asset]! });
      }
    }
  }
  if (!listing.length) return;
  await engine.createOutcomeMarkets(listing);
  log.info('replay markets listed', { count: listing.length, expiries: [...new Set(listing.map((m) => new Date(m.expiry * 1000).toISOString()))], startPx });
}
let listedUpto = 2;
await listReplay(listedUpto);

// 2. Run the clock.
const wallStart = Date.now();
let lastT = cfg.start;
let stop = false;
process.on('SIGINT', () => (stop = true));
process.on('SIGTERM', () => (stop = true));
const mmState = newMmState();
const prices = replaySource(paths, () => lastT);

while (!stop) {
  const started = Date.now();
  // Past the end: run one last pass at exactly `end` so the final expiry still settles.
  const raw = replayTime(cfg, wallStart, started);
  const finished = raw === null;
  const t = raw ?? cfg.end;
  try {
    const markets: Market[] = await engine.listMarkets();
    for (const e of expiriesCrossed(expiries, lastT, t)) {
      const pts = pointsAt(e);
      await engine.pushReplayPrices(pts);
      lastT = e;
      for (const asset of ASSETS) {
        const ids = markets.filter((m) => m.kind === 'outcome' && m.replay && !m.settled && m.asset === asset && m.expiry === e).map((m) => m.id);
        if (!ids.length) continue;
        const price = pts.find((p) => p.asset === asset)!.price;
        const sig = await engine.settleOutcomes(ids, { asset, expiry: e, kind: 'replay', price, publishTime: e, late: false });
        log.info('replay settled', { asset, expiry: new Date(e * 1000).toISOString(), price, markets: ids.length, sig });
      }
      if (listedUpto < expiries.length) await listReplay(++listedUpto);
    }
    if (t > lastT) {
      await engine.pushReplayPrices(pointsAt(t));
      lastT = t;
    }
    const replayPerps = markets.filter((m) => m.kind === 'perp' && m.replay);
    for (const m of replayPerps) if (m.kind === 'perp' && fundingDue(m.lastFundingTs, lastT)) await engine.crankFunding(m.id);

    const spot = Object.fromEntries(pointsAt(lastT).map((p) => [p.asset, p.price])) as Record<Asset, number>;
    const byId = new Map(markets.map((m) => [m.id, m]));
    const accounts = (await engine.listAccounts()).filter((a) => a.perp && byId.get(a.perp.marketId)?.replay === true);
    for (const c of scanLiquidations(accounts, { now: lastT, spot, sigma: sigma as Record<Asset, number>, markets: byId }).slice(0, 5)) {
      const sig = await engine.liquidate(c.address);
      log.warn('replay liquidation sent', { account: c.address, replayTime: new Date(lastT * 1000).toISOString(), spot: spot[c.asset], health: c.healthRatio, sig });
    }

    const r = await mmTick({ engine, prices, log, assets: ASSETS, replay: true, clock: () => lastT }, mmState, Math.floor(started / 1000), markets);
    if (r.errors.length) log.warn('replay mm errors', { errors: r.errors });
  } catch (e) {
    log.error('replay tick failed', { err: errMsg(e), replayTime: lastT });
  }
  if (finished) break;
  await new Promise((res) => setTimeout(res, Math.max(0, TICK_MS - (Date.now() - started))));
}
for (const id of mmState.placed.keys()) await engine.cancelAll(id).catch(() => undefined);
log.info('replay finished', { replayTime: new Date(lastT * 1000).toISOString() });
