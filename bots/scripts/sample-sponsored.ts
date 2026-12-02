/** Sample the devnet sponsored feeds to measure update cadence. Usage: node scripts/sample-sponsored.ts [seconds] */
import { Connection } from '@solana/web3.js';
import { readSponsoredFeed } from '../src/lib/sponsored.ts';

const secs = Number(process.argv[2] ?? 60);
const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const seen: Record<string, number[]> = { SOL: [], BTC: [] };
const end = Date.now() + secs * 1000;
while (Date.now() < end) {
  for (const a of ['SOL', 'BTC'] as const) {
    const u = await readSponsoredFeed(conn, a);
    const s = seen[a]!;
    if (s.at(-1) !== u.publishTime) s.push(u.publishTime);
  }
  await new Promise((r) => setTimeout(r, 1000));
}
for (const [a, ts] of Object.entries(seen)) {
  const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
  console.log(a, `${ts.length} distinct publish_times in ${secs}s; gaps (s): ${gaps.join(',')}`);
}
