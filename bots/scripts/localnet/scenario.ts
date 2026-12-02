/**
 * LOCALNET ONLY: "protection keeps you alive" scenario.
 *   User A: long N SOL, no protection.   User B: the same long + YES "below K" protection.
 * Both from the same USDC. Prints each account's health under the shared model now and at
 * the crash price, so the on-chain outcome (keeper liquidates A only) can be checked against it.
 *
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/scenario.ts [usdc=100] [perpLots=13000] [contracts=150]
 */
import { PublicKey } from '@solana/web3.js';
import { DEFAULT_MARGIN_PARAMS, margin } from '@abhaya/shared';
import { anchorEngine } from '../../src/chain/anchor.ts';
import type { OutcomeMarket } from '../../src/chain/engine.ts';
import { connectGuarded, keyPath, loadKeypair } from '../../src/lib/cluster.ts';
import { readPriceUpdate, sponsoredFeedAddress } from '../../src/lib/sponsored.ts';
import { airdrop, crashOracleAddress, localKey } from './common.ts';
import { trade } from './trade.ts';

const [usdcArg, lotsArg, contractsArg] = process.argv.slice(2);
const usdc = Number(usdcArg ?? 100);
const perpLots = BigInt(lotsArg ?? 13000);
const contracts = BigInt(contractsArg ?? 150);
const { conn, cluster } = await connectGuarded();
if (cluster !== 'localnet') throw new Error('localnet only');
const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });

const spot = (await readPriceUpdate(conn, 'SOL', sponsoredFeedAddress('SOL'))).price;
const crash = (await readPriceUpdate(conn, 'SOL', crashOracleAddress('SOL'))).price;
// Protection: the daily SOL "below K" market with the highest strike under 97% of spot that has asks.
const now = Math.floor(Date.now() / 1000);
const cands = (await engine.listMarkets())
  .filter((m): m is OutcomeMarket => m.kind === 'outcome' && m.asset === 'SOL' && m.side === 'below' && !m.settled && m.series.startsWith('protect') && m.strike < spot * 0.975)
  .sort((a, b) => a.expiry - b.expiry || b.strike - a.strike);
let protection: OutcomeMarket | undefined;
for (const m of cands) if ((await engine.getBook(m.id)).asks.length) { protection = m; break; }
if (!protection) throw new Error('no protect market with asks (is the MM running?)');
console.log(`spot ${spot}, crash price ${crash} (${((crash / spot - 1) * 100).toFixed(1)}%), protection: SOL below ${protection.strike} @ ${new Date(protection.expiry * 1000).toISOString()} (${protection.id})`);

const A = localKey('localnet-user-a');
const B = localKey('localnet-user-b');
for (const k of [A, B]) await airdrop(conn, k, 10);
const ra = await trade(conn, A, { usdc, perpLots });
const rb = await trade(conn, B, { usdc, perpLots, outcome: { market: new PublicKey(protection.id), contracts } });
for (const [n, r] of [['A (unprotected)', ra], ['B (protected)', rb]] as const) {
  console.log(`${n} ${r.user.toBase58()} sig ${r.sig.slice(0, 16)}… CU ${r.cu} collateral ${r.collateral}`);
  for (const e of r.events) if (e.name === 'protectedOpened' || e.name === 'ProtectedOpened') console.log(`   ProtectedOpened IM without ${Number(e.data.im_without_e6 ?? e.data.imWithoutE6) / 1e6} vs with ${Number(e.data.im_with_e6 ?? e.data.imWithE6) / 1e6}`);
}

// Shared-model health now and at the crash price (same τ; the keeper re-evaluates live).
const sigma = await engine.getSigma('SOL');
const accounts = await engine.listAccounts();
for (const [n, r] of [['A', ra], ['B', rb]] as const) {
  const a = accounts.find((x) => x.address === r.user.toBase58());
  if (!a?.perp) continue;
  const legs = a.outcomes.map((o) => ({ side: protection!.side, strike: protection!.strike, tauSeconds: protection!.expiry - now, sigma: protection!.sigma ?? sigma, yes: o.yes, no: o.no }));
  for (const [label, s] of [['now', spot], ['crash', crash]] as const) {
    const m = margin({ collateral: a.collateral, locked: a.locked ?? 0, perpSize: a.perp.size, perpEntry: a.perp.entry, outcomes: legs }, s, DEFAULT_MARGIN_PARAMS.SOL);
    console.log(`  ${n} @${label.padEnd(5)} ${s.toFixed(3)}: E(maint) ${m.maintenanceEquity.toFixed(2)}  MM ${m.maintenanceMargin.toFixed(2)}  IM ${m.initialMargin.toFixed(2)}  → ${m.liquidatable ? 'LIQUIDATABLE' : 'safe'}`);
  }
}
