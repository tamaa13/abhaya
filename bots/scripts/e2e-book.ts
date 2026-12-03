/**
 * Read-only: an outcome market's live book and model value now (shared model, the program's sigma),
 * for E2E checks of what a user can buy or sell there.
 *   node scripts/e2e-book.ts <market>
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { yesFairValue } from '@abhaya/shared';
import { configPda } from '../src/chain/layout.ts';
import { decodeAccount } from '../src/chain/zc.ts';
import { readSponsoredFeed } from '../src/lib/sponsored.ts';

const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
type Order = { client_order_id: unknown; price_ticks: unknown; qty_lots: unknown };
const m = decodeAccount<Record<string, any>>('Market', (await conn.getAccountInfo(new PublicKey(process.argv[2]!)))!.data);
const cfg = decodeAccount<Record<string, any>>('Config', (await conn.getAccountInfo(configPda()))!.data);
const asset = (['SOL', 'BTC'] as const)[Number(m.asset)]!;
const spot = (await readSponsoredFeed(conn, asset)).price;
const sigma = Number(m.sigma_override_bps) ? Number(m.sigma_override_bps) / 1e4 : Number(cfg.assets[Number(m.asset)].sigma_bps) / 1e4;
const side = Number(m.side) === 1 ? 'above' : 'below';
const model = yesFairValue({ spot, strike: Number(m.strike_e6) / 1e6, sigma, tauSeconds: Number(m.expiry_ts) - Date.now() / 1000, side });
const fmt = (arr: Order[], n: number) => arr.slice(0, n).map((o) => `${Number(o.price_ticks)}c x${Number(o.qty_lots)}${Number(o.client_order_id) === 302 ? ' (buy-back)' : ''}`);
console.log(JSON.stringify({ asset, side, strike: Number(m.strike_e6) / 1e6, spot, sigma, modelCents: +(model * 100).toFixed(3), bids: fmt(m.bids as Order[], Number(m.bid_count)), asks: fmt(m.asks as Order[], Number(m.ask_count)) }));
