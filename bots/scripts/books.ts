/**
 * Read-only book audit: perp depth per side (USD notional, worst level vs oracle) and, for each
 * outcome book, the model value next to the best bid/ask and depth. Works on any cluster.
 *   SOLANA_RPC_URL=https://api.devnet.solana.com node scripts/books.ts [maxOutcomeRows]
 */
import { PublicKey } from '@solana/web3.js';
import { yesFairValue } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import { anchorEngine } from '../src/chain/anchor.ts';
import { connectGuarded, keyPath, loadKeypair } from '../src/lib/cluster.ts';
import { readPriceUpdate } from '../src/lib/sponsored.ts';

const max = Number(process.argv[2] ?? 12);
const { conn, cluster } = await connectGuarded();
const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
const markets = await engine.listMarkets();
await engine.prefetch?.(markets.map((m) => m.id));
const now = Math.floor(Date.now() / 1000);
const spot = {} as Record<Asset, number>;
const sigma = {} as Record<Asset, number>;
for (const a of ['SOL', 'BTC'] as const) {
  spot[a] = (await readPriceUpdate(conn, a, new PublicKey(await engine.oracleAccount(a)))).price;
  sigma[a] = await engine.getSigma(a);
}
console.log(`${cluster} @ ${new Date().toISOString()}  SOL ${spot.SOL} (σ ${sigma.SOL})  BTC ${spot.BTC} (σ ${sigma.BTC})`);
for (const m of markets.filter((x) => x.kind === 'perp')) {
  const b = await engine.getBook(m.id);
  for (const [side, lv] of [['bids', b.bids], ['asks', b.asks]] as const) {
    const usd = lv.reduce((s, l) => s + l.price * l.size, 0);
    const worst = lv.length ? Math.max(...lv.map((l) => Math.abs(l.price / spot[m.asset] - 1) * 1e4)) : 0;
    console.log(`  ${m.asset}-PERP ${side}: ${lv.length} levels, $${usd.toFixed(0)} notional, worst level ${worst.toFixed(1)} bps from oracle`);
  }
}
console.log('  outcome | model | best bid | best ask | ask−model | contracts per side');
const outs = markets
  .filter((x) => x.kind === 'outcome' && !x.settled && x.expiry > now)
  .sort((a, b) => (a.kind === 'outcome' && b.kind === 'outcome' ? a.expiry - b.expiry || a.strike - b.strike : 0))
  .slice(0, max);
for (const m of outs) {
  if (m.kind !== 'outcome') continue;
  const b = await engine.getBook(m.id);
  const v = yesFairValue({ spot: spot[m.asset], strike: m.strike, sigma: m.sigma ?? sigma[m.asset], tauSeconds: m.expiry - now, side: m.side });
  const bid = b.bids[0]?.price;
  const ask = b.asks[0]?.price;
  const depth = `${b.bids.reduce((s, l) => s + l.size, 0)}/${b.asks.reduce((s, l) => s + l.size, 0)}`;
  console.log(`  ${m.asset} ${m.side} ${m.strike} @${new Date(m.expiry * 1000).toISOString().slice(5, 16)}Z | ${v.toFixed(4)} | ${bid ?? '—'} | ${ask ?? '—'} | ${ask === undefined ? '—' : (ask - v).toFixed(4)} | ${depth}`);
}
