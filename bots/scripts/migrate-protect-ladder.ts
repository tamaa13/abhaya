/**
 * One-shot: add the fixed-distance protect ladder (src/keeper/plan.ts PROTECT_OFFSETS) to protect
 * expiries that were listed with the old near-the-money ladder. Prints the plan and rent cost;
 * only sends with --yes. Never removes or moves existing markets.
 *   SOLANA_RPC_URL=https://api.devnet.solana.com node scripts/migrate-protect-ladder.ts [--yes]
 */
import { PublicKey } from '@solana/web3.js';
import type { Asset, OutcomeSide } from '@abhaya/shared';
import { anchorEngine } from '../src/chain/anchor.ts';
import type { NewOutcomeMarket, OutcomeMarket } from '../src/chain/engine.ts';
import { PROTECT_OFFSETS, pctLadder } from '../src/keeper/plan.ts';
import { connectGuarded, keyPath, loadKeypair } from '../src/lib/cluster.ts';
import { readPriceUpdate } from '../src/lib/sponsored.ts';

const RENT = 0.0225;
const { conn, cluster } = await connectGuarded();
const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
const now = Math.floor(Date.now() / 1000);
const markets = (await engine.listMarkets()).filter((m): m is OutcomeMarket => m.kind === 'outcome' && !m.settled && m.series.startsWith('protect') && m.expiry > now + 600);
const plan: NewOutcomeMarket[] = [];
for (const asset of ['SOL', 'BTC'] as Asset[]) {
  const spot = (await readPriceUpdate(conn, asset, new PublicKey(await engine.oracleAccount(asset)))).price;
  for (const expiry of [...new Set(markets.filter((m) => m.asset === asset).map((m) => m.expiry))]) {
    const at = markets.filter((m) => m.asset === asset && m.expiry === expiry);
    const have = new Set(at.map((m) => `${m.side}:${m.strike}`));
    const series = at[0]!.series;
    for (const t of pctLadder(spot, PROTECT_OFFSETS[asset])) {
      if (have.has(`${t.side}:${t.strike}`)) continue;
      plan.push({ asset, side: t.side as OutcomeSide, strike: t.strike, expiry, series });
    }
  }
}
for (const m of plan) console.log(`${m.asset} ${m.side} ${m.strike} @ ${new Date(m.expiry * 1000).toISOString()} (${m.series})`);
console.log(`${plan.length} markets, rent ≈ ${(plan.length * RENT).toFixed(3)} SOL (refunded after settlement) + MM sub-accounts ≈ ${(plan.length * 0.0032).toFixed(3)} SOL`);
if (process.argv.includes('--yes') && plan.length) {
  const sigs = await engine.createOutcomeMarkets(plan);
  console.log('listed', sigs.length, 'txs; first', sigs[0]);
}
