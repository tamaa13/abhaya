/**
 * Print markets, books and MM sub-account balances from a cluster (read-only).
 *   SOLANA_RPC_URL=http://127.0.0.1:8899 node scripts/localnet/inspect.ts [maxMarkets]
 */
import { connectGuarded, keyPath, loadKeypair } from '../../src/lib/cluster.ts';
import { anchorEngine } from '../../src/chain/anchor.ts';

const { conn, cluster } = await connectGuarded();
const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
const max = Number(process.argv[2] ?? 8);
const markets = await engine.listMarkets();
console.log(`${markets.length} markets (${markets.filter((m) => m.kind === 'perp').length} perps)`);
const shown = [...markets].sort((a, b) => (a.kind === 'perp' ? -1 : b.kind === 'perp' ? 1 : a.expiry - b.expiry)).slice(0, max);
for (const m of shown) {
  const b = await engine.getBook(m.id);
  const label = m.kind === 'perp' ? `${m.asset}-PERP` : `${m.asset} ${m.side} ${m.strike} @${new Date(m.expiry * 1000).toISOString().slice(11, 16)}Z ${m.series}${m.settled ? ` SETTLED ${m.settlementPrice}${m.settledLate ? ' late' : ''} holders=${m.holders}` : ''}`;
  const fmt = (ls: Array<{ price: number; size: number }>) => ls.map((l) => `${l.price}x${l.size}`).join(' ');
  console.log(`${label.padEnd(54)} bids [${fmt(b.bids)}]  asks [${fmt(b.asks)}]`);
}
