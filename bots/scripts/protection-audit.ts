/**
 * Protection cost audit (PM acceptance test): for a $100 10x long, the cheapest listed "below"
 * strike that moves the liquidation price ≥ 15% below spot, and its cost per day as % of notional.
 * Prices: live best asks when a cluster has the market, else the MM quote rule on the model.
 *   node scripts/protection-audit.ts [--asset SOL] [--spot 71.87] [--notional 100] [--lev 10] [--away 0.15]
 *   SOLANA_RPC_URL=... node scripts/protection-audit.ts --live      (uses listed markets + live asks)
 */
import { PublicKey } from '@solana/web3.js';
import { DEFAULT_MARGIN_PARAMS, liquidationPrice, yesFairValue } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import { DEFAULT_OUTCOME_QUOTES, outcomeQuotes } from '../src/mm/quotes.ts';
import { PROTECT_OFFSETS, pctLadder } from '../src/keeper/plan.ts';
import { nextExpiries } from '@abhaya/shared';

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const asset = arg('--asset', 'SOL') as Asset;
const notional = Number(arg('--notional', '100'));
const lev = Number(arg('--lev', '10'));
const away = Number(arg('--away', '0.15'));
const live = process.argv.includes('--live');
const now = Math.floor(Date.now() / 1000);

let spot = Number(arg('--spot', asset === 'SOL' ? '71.87' : '59365'));
let sigma = asset === 'SOL' ? 0.737 : 0.5815;
type Cand = { strike: number; expiry: number; ask: number | null; sigma: number };
let cands: Cand[] = [];
if (live) {
  const { connectGuarded, keyPath, loadKeypair } = await import('../src/lib/cluster.ts');
  const { anchorEngine } = await import('../src/chain/anchor.ts');
  const { readPriceUpdate } = await import('../src/lib/sponsored.ts');
  const { conn, cluster } = await connectGuarded();
  const engine = anchorEngine({ conn, cluster, keeper: loadKeypair(keyPath('keeper')) });
  spot = (await readPriceUpdate(conn, asset, new PublicKey(await engine.oracleAccount(asset)))).price;
  sigma = await engine.getSigma(asset);
  const ms = (await engine.listMarkets()).filter((m) => m.kind === 'outcome' && m.asset === asset && m.side === 'below' && !m.settled && m.series.startsWith('protect') && m.expiry > now);
  await engine.prefetch?.(ms.map((m) => m.id));
  for (const m of ms) if (m.kind === 'outcome') cands.push({ strike: m.strike, expiry: m.expiry, ask: (await engine.getBook(m.id)).asks[0]?.price ?? null, sigma: m.sigma ?? sigma });
} else {
  for (const series of ['protect-daily', 'protect-weekly'] as const) {
    const expiry = nextExpiries(series, now, 1)[0]!;
    for (const t of pctLadder(spot, PROTECT_OFFSETS[asset])) if (t.side === 'below') cands.push({ strike: t.strike, expiry, ask: null, sigma });
  }
}

const size = notional / spot;
const params = DEFAULT_MARGIN_PARAMS[asset];
const collateral = notional / lev;
const base = liquidationPrice({ collateral, perpSize: size, perpEntry: spot, outcomes: [] }, spot, params)!;
console.log(`${asset} spot ${spot} σ ${sigma}: $${notional} ${lev}x long = ${size.toFixed(4)} ${asset}, margin $${collateral}; unprotected liquidation ${base.toFixed(3)} (${((base / spot - 1) * 100).toFixed(2)}%); target ≤ ${(spot * (1 - away)).toFixed(3)}`);
console.log('strike | expiry | ask | contracts | cost | days | cost/day % notional | liquidation');
const results: Array<{ perDay: number; line: string }> = [];
for (const c of cands.sort((a, b) => a.expiry - b.expiry || b.strike - a.strike)) {
  const tau = c.expiry - now;
  const input = { spot, conf: 0, strike: c.strike, side: 'below' as const, sigma: c.sigma, tauSeconds: tau, inventory: 0 };
  const ask = c.ask ?? Math.min(...outcomeQuotes(input, DEFAULT_OUTCOME_QUOTES).orders.filter((o) => o.side === 'ask').map((o) => o.price));
  if (!Number.isFinite(ask)) continue;
  let found: { n: number; lp: number | null } | null = null;
  for (let n = 1; n <= 2000; n++) {
    const lp = liquidationPrice({ collateral, perpSize: size, perpEntry: spot, outcomes: [{ side: 'below', strike: c.strike, tauSeconds: tau, sigma: c.sigma, yes: n, no: 0 }] }, spot, params);
    if (lp === null || lp <= spot * (1 - away)) {
      found = { n, lp };
      break;
    }
  }
  if (!found) continue;
  const cost = found.n * ask;
  const days = tau / 86400;
  const perDay = (cost / days / notional) * 100;
  const line = `${c.strike} | ${new Date(c.expiry * 1000).toISOString().slice(5, 16)}Z | ${ask} (model ${yesFairValue(input).toFixed(4)}) | ${found.n} | $${cost.toFixed(2)} | ${days.toFixed(2)} | ${perDay.toFixed(2)}% | ${found.lp === null ? 'none' : found.lp.toFixed(3)}`;
  results.push({ perDay, line });
  console.log(line);
}
const best = results.sort((a, b) => a.perDay - b.perDay)[0];
console.log(best ? `CHEAPEST: ${best.line} → ${best.perDay < 1 ? 'PASS' : 'FAIL'} (< 1%/day)` : 'no strike reaches the target');
