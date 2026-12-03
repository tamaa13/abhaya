/**
 * Read-only: liquidation price and margin of one sub-account from its on-chain state, with the
 * shared engine (the program's mirror). For checking the web ticket against the chain (E2E runs).
 *   node scripts/e2e-liq.ts <subAccount>
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { DEFAULT_MARGIN_PARAMS, liquidationPrice, margin } from '@abhaya/shared';
import { configPda, decodeUserAccount } from '../src/chain/layout.ts';
import { decodeAccount } from '../src/chain/zc.ts';
import { readSponsoredFeed } from '../src/lib/sponsored.ts';
const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const u = decodeUserAccount((await conn.getAccountInfo(new PublicKey(process.argv[2]!)))!.data);
const p = u.perps.find((x) => x.baseLots !== 0n)!;
const asset = p.assetId === 0 ? 'SOL' : 'BTC';
const lots = asset === 'SOL' ? 1000 : 10000;
const size = Number(p.baseLots) / lots;
const entry = -Number(p.quoteE6) / 1e6 / size;
const spot = (await readSponsoredFeed(conn, asset)).price;
const cfgRaw = decodeAccount<Record<string, any>>('Config', (await conn.getAccountInfo(configPda()))!.data) as any;
const sigma = Number(cfgRaw.assets[p.assetId].sigma_bps) / 1e4;
const now = Date.now() / 1000;
const outcomes = [];
for (const l of u.legs) {
  const m = decodeAccount<Record<string, any>>('Market', (await conn.getAccountInfo(l.market))!.data);
  outcomes.push({ side: m.side === 2 ? 'below' : 'above', strike: Number(m.strike_e6) / 1e6, tauSeconds: Number(m.expiry_ts) - now, sigma, yes: Number(l.qty) > 0 ? Number(l.qty) : 0, no: Number(l.qty) < 0 ? -Number(l.qty) : 0 });
}
const pf = { collateral: Number(u.collateralE6) / 1e6, perpSize: size, perpEntry: entry, outcomes } as any;
const P = (DEFAULT_MARGIN_PARAMS as any)[asset];
const r = margin(pf, spot, P);
console.log(JSON.stringify({ asset, size, entry: +entry.toFixed(4), spot, sigma, collateral: pf.collateral, initialMargin: +r.initialMargin.toFixed(4), maintenanceMargin: +r.maintenanceMargin.toFixed(4), liquidationPrice: liquidationPrice(pf, spot, P), roomPct: +((1 - (liquidationPrice(pf, spot, P) ?? 0) / spot) * 100).toFixed(2) }));
