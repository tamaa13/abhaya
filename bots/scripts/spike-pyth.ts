/**
 * Day-1 spike (a): Pyth feed IDs, latest update, historical update at T, devnet sponsored feeds.
 * Run: pnpm spike:pyth   (PYTH_API_KEY optional; keyed calls are reported as SKIPPED without it)
 */
import { Connection } from '@solana/web3.js';
import { PYTH_FEED_IDS } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import { latestUpdate, lookupFeeds, pythApiKey, updateAt, PythAuthError, HERMES_URL } from '../src/lib/pyth.ts';
import { readSponsoredFeed, sponsoredFeedAddress } from '../src/lib/sponsored.ts';

const ASSETS: Asset[] = ['SOL', 'BTC'];
const RPC = process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';
/** 10 Oct 2025 21:15 UTC, inside the liquidation cascade. */
const T_HIST = Date.UTC(2025, 9, 10, 21, 15) / 1000;

function iso(ts: number): string {
  return new Date(ts * 1000).toISOString();
}

async function step(name: string, f: () => Promise<void>): Promise<void> {
  try {
    await f();
  } catch (e) {
    if (e instanceof PythAuthError) console.log(`  SKIPPED (${name}): ${e.message}`);
    else console.log(`  FAILED (${name}): ${(e as Error).message}`);
  }
}

console.log(`Hermes: ${HERMES_URL}   API key: ${pythApiKey() ? 'set' : 'NOT set'}   RPC: ${RPC}\n`);

console.log('1. Feed IDs (open endpoint /v2/price_feeds)');
await step('feed ids', async () => {
  for (const a of ASSETS) {
    const hits = await lookupFeeds(a);
    const hit = hits.find((h) => h.symbol === `Crypto.${a}/USD`);
    const ok = hit?.id === PYTH_FEED_IDS[a];
    console.log(`  ${a}/USD ${hit?.id ?? 'not found'} ${ok ? 'matches @abhaya/shared' : 'MISMATCH'}`);
  }
});

console.log('\n2. Latest update (Hermes /v2/updates/price/latest, needs key)');
await step('latest', async () => {
  const u = await latestUpdate(ASSETS);
  for (const p of u.prices) console.log(`  ${p.feedId.slice(0, 10)} $${p.price} ±${p.conf} @ ${iso(p.publishTime)}`);
  console.log(`  binary: ${u.binary.length} blob(s), ${u.binary[0]?.length ?? 0} base64 chars`);
});

console.log(`\n3. Historical update at T=${T_HIST} (${iso(T_HIST)}) (Hermes /v2/updates/price/{T}, needs key)`);
await step('historical', async () => {
  const u = await updateAt(T_HIST, ASSETS);
  for (const p of u.prices) console.log(`  ${p.feedId.slice(0, 10)} $${p.price} @ ${iso(p.publishTime)} (Δ ${p.publishTime - T_HIST}s)`);
  console.log(`  binary: ${u.binary.length} blob(s), ${u.binary[0]?.length ?? 0} base64 chars`);
});

console.log('\n4. Devnet sponsored push feeds (no key)');
await step('sponsored', async () => {
  const conn = new Connection(RPC, 'confirmed');
  const now = Math.floor(Date.now() / 1000);
  for (const a of ASSETS) {
    const u = await readSponsoredFeed(conn, a);
    console.log(
      `  ${a} ${sponsoredFeedAddress(a).toBase58()} $${u.price.toFixed(4)} ±${u.conf.toFixed(4)} ` +
        `@ ${iso(u.publishTime)} (age ${now - u.publishTime}s, ${u.verification}, prev ${u.publishTime - u.prevPublishTime}s earlier)`,
    );
  }
});
