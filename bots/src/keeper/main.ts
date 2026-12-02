/**
 * Keeper service: lists outcome markets on schedule, settles them with the Pyth-sponsored
 * devnet price, cranks hourly funding, liquidates, auto-rolls opted-in protection, and
 * closes settled markets to reclaim rent.
 *
 *   pnpm keeper            (ENGINE=anchor, needs the deployed program)
 *   pnpm keeper --dry-run  (SimEngine, real devnet prices)
 * Env: SOLANA_RPC_URL, KEEPER_TICK_MS (5000), DEMO_MODE=1 (10-minute expiries), PRICE_SOURCE=sponsored|hermes,
 *      AUTO_ROLL=0 to disable auto-roll (on by default; program v0.2)
 */
import type { Asset } from '@abhaya/shared';
import { appendFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { makeEngine } from '../chain/index.ts';
import { connectGuarded } from '../lib/cluster.ts';
import { errMsg, logger } from '../lib/log.ts';
import { hermesSource, sponsoredSource } from '../price/sources.ts';
import { PublicKey } from '@solana/web3.js';
import { DEFAULT_SERIES } from './plan.ts';
import { sponsoredSettlement } from './settlement.ts';
import { keeperTick } from './tick.ts';

const log = logger('keeper');
const ASSETS: Asset[] = ['SOL', 'BTC'];
const TICK_MS = Number(process.env.KEEPER_TICK_MS ?? 5000);
const demo = process.env.DEMO_MODE === '1';
// Re-centring is on by default (PM GO, 2 Dec 2026); PROTECT_RECENTER=0 turns it off.
const recenterOff = process.env.PROTECT_RECENTER === '0';
const series = DEFAULT_SERIES.map((s) => {
  if (s.series === 'demo-10m') return { ...s, enabled: demo };
  if (recenterOff && s.ladder.kind === 'pct') return { ...s, ladder: { kind: 'pct' as const, offsets: s.ladder.offsets } };
  return s;
});

const { conn, cluster, sendConn } = await connectGuarded();
const engine = await makeEngine('keeper', conn, cluster, log, sendConn);
// Read the price account the program itself reads (Config.assets[a].oracle).
const oracleOf = async (a: Asset) => new PublicKey(await engine.oracleAccount(a));
const prices = process.env.PRICE_SOURCE === 'hermes' ? hermesSource() : sponsoredSource(conn, 2000, oracleOf);
const settlement = sponsoredSettlement(conn, undefined, oracleOf);
log.info('keeper up', { sendRpc: sendConn ? 'separate (redacted)' : 'same', cluster, engine: engine.cluster, demo, tickMs: TICK_MS, series: series.filter((s) => s.enabled).map((s) => s.series) });

// A long-running bot must survive transient RPC errors (e.g. a 429 inside web3.js confirmation).
process.on('unhandledRejection', (e) => log.error('unhandled rejection (continuing)', { err: errMsg(e) }));
const rollMemo = new Map<string, number>();
// Keeper SOL alert (PM): below 0.3 SOL, log an error and append one line to the PM inbox (hourly at most).
const LOW_SOL = Number(process.env.KEEPER_LOW_SOL ?? 0.3);
const PM_INBOX = process.env.PM_INBOX ?? join(homedir(), 'projects', 'abhaya', '.pm-inbox');
let lastBalanceCheck = 0;
let lastAlert = 0;
async function checkBalance(): Promise<void> {
  if (!engine.keeperBalance || Date.now() - lastBalanceCheck < 5 * 60_000) return;
  lastBalanceCheck = Date.now();
  const sol = await engine.keeperBalance();
  if (!(sol < LOW_SOL)) return;
  log.error('keeper SOL low: rent float and fees at risk', { sol, threshold: LOW_SOL });
  if (Date.now() - lastAlert > 3600_000 && existsSync(PM_INBOX)) {
    lastAlert = Date.now();
    const hhmm = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
    appendFileSync(PM_INBOX, `${hhmm} ab-bots: ALERT keeper SOL low (${sol.toFixed(3)} < ${LOW_SOL}); top up FgUUbMqLRokuyZbHjTyHyBNADuSRd8KSLQrarkFzoXNJ before listings fail\n`);
  }
}
let stop = false;
process.on('SIGINT', () => (stop = true));
process.on('SIGTERM', () => (stop = true));
while (!stop) {
  const started = Date.now();
  try {
    await checkBalance().catch((e) => log.warn('balance check failed', { err: errMsg(e) }));
    const r = await keeperTick({ engine, prices, settlement, log, assets: ASSETS, series, autoRoll: process.env.AUTO_ROLL !== '0', closeSuperseded: !recenterOff, rollMemo }, Math.floor(started / 1000));
    if (r.listed || r.settledGroups || r.funded || r.liquidated || r.rolled || r.claimed || r.closed || r.unwound) log.info('tick', { ...r, ms: Date.now() - started });
  } catch (e) {
    log.error('tick crashed', { err: errMsg(e) });
  }
  await new Promise((res) => setTimeout(res, Math.max(0, TICK_MS - (Date.now() - started))));
}
log.info('keeper stopped');
