/**
 * Market-maker service: quotes SOL-PERP and BTC-PERP around the Pyth price with inventory
 * limits, and every live outcome book around the lognormal fair value ± a spread.
 *
 *   pnpm mm            (ENGINE=anchor, needs the deployed program + funded MM sub-accounts)
 *   pnpm mm --dry-run  (SimEngine, real devnet prices)
 * Env: SOLANA_RPC_URL, MM_TICK_MS (3000), PRICE_SOURCE=sponsored|hermes,
 *      MM_SCOPE=all (default) | perps | <comma-separated market ids>  (limit which books are quoted),
 *      MM_MIN_REQUOTE_PERP_SEC (3), MM_MIN_REQUOTE_OUTCOME_SEC (10)
 */
import { svcStarted } from '../lib/svcState.ts';
import type { Asset } from '@abhaya/shared';
import type { Market } from '../chain/engine.ts';
import { makeEngine } from '../chain/index.ts';
import { connectGuarded } from '../lib/cluster.ts';
import { errMsg, logger } from '../lib/log.ts';
import { hermesSource, sponsoredSource } from '../price/sources.ts';
import { PublicKey } from '@solana/web3.js';
import { mmTick, newMmState } from './tick.ts';

const log = logger('mm');
svcStarted();
const ASSETS: Asset[] = ['SOL', 'BTC'];
const TICK_MS = Number(process.env.MM_TICK_MS ?? 3000);
const MARKETS_REFRESH_MS = 30_000;
/** Minimum seconds between requotes of one book (perps / outcomes). Raise on rate-limited RPCs. */
const MIN_REQUOTE = { perp: Number(process.env.MM_MIN_REQUOTE_PERP_SEC ?? 3), outcome: Number(process.env.MM_MIN_REQUOTE_OUTCOME_SEC ?? 10) };

const { conn, cluster, sendConn } = await connectGuarded();
const engine = await makeEngine('mm', conn, cluster, log, sendConn);
// Read the price account the program itself reads (Config.assets[a].oracle).
const oracleOf = async (a: Asset) => new PublicKey(await engine.oracleAccount(a));
const prices = process.env.PRICE_SOURCE === 'hermes' ? hermesSource() : sponsoredSource(conn, 2000, oracleOf);
const state = newMmState();
const scope = (process.env.MM_SCOPE ?? 'all').trim();
const inScope = (m: Market) => scope === 'all' || (scope === 'perps' ? m.kind === 'perp' : scope.split(',').map((x) => x.trim()).includes(m.id));
log.info('mm up', { sendRpc: sendConn ? 'separate (redacted)' : 'same', cluster, engine: engine.cluster, tickMs: TICK_MS, scope });

// A long-running bot must survive transient RPC errors (e.g. a 429 inside web3.js confirmation).
process.on('unhandledRejection', (e) => log.error('unhandled rejection (continuing)', { err: errMsg(e) }));
let stop = false;
process.on('SIGINT', () => (stop = true));
process.on('SIGTERM', () => (stop = true));
let markets: Market[] = [];
let marketsAt = 0;
while (!stop) {
  const started = Date.now();
  try {
    if (started - marketsAt > MARKETS_REFRESH_MS) {
      markets = (await engine.listMarkets()).filter(inScope);
      marketsAt = started;
    }
    const wall = Math.floor(started / 1000);
    const r = await mmTick({ engine, prices, log, assets: ASSETS, clock: () => Math.floor(Date.now() / 1000), minRequoteSec: MIN_REQUOTE }, state, wall, markets);
    if (r.requoted || r.pulled || r.errors.length) log.info('tick', { ...r, ms: Date.now() - started });
  } catch (e) {
    log.error('tick crashed', { err: errMsg(e) });
  }
  await new Promise((res) => setTimeout(res, Math.max(0, TICK_MS - (Date.now() - started))));
}
for (const id of state.placed.keys()) {
  try {
    await engine.cancelAll(id);
  } catch (e) {
    log.warn('cancel on shutdown failed', { market: id, err: errMsg(e) });
  }
}
log.info('mm stopped, quotes cancelled');
