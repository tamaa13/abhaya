/**
 * Read-only: liquidation health of every account with a perp, with the keeper's own pre-filter
 * (src/keeper/risk.ts accountHealth), at the price the program reads now and, optionally, at
 * the localnet crash account's price.
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/health.ts [--crash]
 */
import { PublicKey } from '@solana/web3.js';
import type { Asset } from '@abhaya/shared';
import { anchorEngine } from '../../src/chain/anchor.ts';
import { accountHealth } from '../../src/keeper/risk.ts';
import { connectGuarded, keyPath, loadKeypair } from '../../src/lib/cluster.ts';
import { readPriceUpdate } from '../../src/lib/sponsored.ts';
import { crashOracleAddress } from './common.ts';

const { conn, cluster } = await connectGuarded();
const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
const markets = new Map((await engine.listMarkets()).map((m) => [m.id, m]));
const accounts = (await engine.listAccounts()).filter((a) => !a.owner.startsWith('9MBZ') && !a.owner.startsWith('FgUU'));
const now = Math.floor(Date.now() / 1000);
const live: Record<Asset, number> = { SOL: 0, BTC: 0 };
const sigma: Record<Asset, number> = { SOL: 0, BTC: 0 };
for (const a of ['SOL', 'BTC'] as const) {
  live[a] = (await readPriceUpdate(conn, a, new PublicKey(await engine.oracleAccount(a)))).price;
  sigma[a] = await engine.getSigma(a);
}
const views: Array<[string, Record<Asset, number>]> = [['oracle now', live]];
if (process.argv.includes('--crash')) views.push(['crash account', { SOL: (await readPriceUpdate(conn, 'SOL', crashOracleAddress('SOL'))).price, BTC: live.BTC }]);
for (const [label, spot] of views) {
  console.log(`${label}: SOL ${spot.SOL}`);
  for (const a of accounts) {
    const h = accountHealth(a, { now, spot, sigma, markets });
    if (!h) continue;
    console.log(
      `  ${a.address.slice(0, 8)} perp ${a.perp?.size} legs ${a.outcomes.map((o) => o.yes - o.no).join(',') || '-'}  E(maint) ${h.equity.toFixed(2)}  MM ${h.maintenance.toFixed(2)}  ${h.equity < h.maintenance ? 'LIQUIDATABLE' : 'safe'}`,
    );
  }
}
