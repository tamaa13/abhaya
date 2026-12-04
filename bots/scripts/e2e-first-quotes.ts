/**
 * Read-only: for every market of one expiry, when it was listed and when the MM first quoted it.
 *   node scripts/e2e-first-quotes.ts <expiryISO> [series=1 hourly|4 ten-minute]
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { accountSize, decodeAccount } from '../src/chain/zc.ts';
const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const T = Date.parse(process.argv[2]!) / 1000;
const series = Number(process.argv[3] ?? 1);
const MM = '9MBZsfty7iCqHF1GqoEKcEn57KKCBm8h24bEoMz9tMB9';
const ms = await conn.getProgramAccounts(new PublicKey('VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK'), { filters: [{ dataSize: accountSize('Market') }] });
const lags: number[] = [];
for (const x of ms) {
  const m = decodeAccount<Record<string, any>>('Market', x.account.data);
  if (Number(m.series) !== series || Number(m.expiry_ts) !== T) continue;
  const created = Number(m.created_ts);
  const sigs = (await conn.getSignaturesForAddress(x.pubkey, { limit: 40 })).reverse();
  // the MM's first quote: the first successful tx on this market paid by the MM key
  let first: (typeof sigs)[number] | undefined;
  for (const s of sigs) {
    if ((s.blockTime ?? 0) < created || s.err) continue;
    const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0 });
    if (tx?.transaction.message.staticAccountKeys[0]?.toBase58() === MM) { first = s; break; }
  }
  const lag = first ? first.blockTime! - created : null;
  if (lag !== null) lags.push(lag);
  console.log(['SOL', 'BTC'][Number(m.asset)], Number(m.strike_e6) / 1e6, 'listed', new Date(created * 1000).toISOString().slice(11, 19), 'first quote', first ? new Date(first.blockTime! * 1000).toISOString().slice(11, 19) : '-', 'lag', lag ?? '-', 's');
}
console.log(JSON.stringify({ books: lags.length, maxLagSec: Math.max(...lags), medianLagSec: lags.sort((a, b) => a - b)[Math.floor(lags.length / 2)] }));
