/**
 * Read-only: one owner's on-chain state, for checking a web ticket against the chain (E2E runs).
 *   node scripts/e2e-state.ts <ownerPubkey | prefix…suffix>
 * Prints the owner's USDC wallet balance and every sub-account: collateral, locked, perps
 * (size, entry), outcome legs (market, side, strike, expiry, YES/NO, auto-renew cap).
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { decodeUserAccount, usdcMintPda } from '../src/chain/layout.ts';
import { accountSize, decodeAccount } from '../src/chain/zc.ts';

const arg = process.argv[2];
if (!arg) throw new Error('usage: e2e-state.ts <owner | prefix…suffix>');
const conn = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
const PROGRAM = new PublicKey('VfmiYzf4agsZeQeSLtCNpjyubV7Qbe6fxaiiMkdLxRK');
const USER_SIZE = accountSize('UserAccount');

let owner: PublicKey;
if (arg.includes('…') || arg.includes('...')) {
  const [pre, suf] = arg.split(/…|\.\.\./);
  const all = await conn.getProgramAccounts(PROGRAM, { filters: [{ dataSize: USER_SIZE }], dataSlice: { offset: 8, length: 32 } });
  const owners = new Set(all.map((a) => new PublicKey(a.account.data).toBase58()).filter((o) => o.startsWith(pre!) && o.endsWith(suf!)));
  if (owners.size !== 1) throw new Error(`owner match: ${[...owners].join(', ') || 'none'}`);
  owner = new PublicKey([...owners][0]!);
} else owner = new PublicKey(arg);

const subs = await conn.getProgramAccounts(PROGRAM, { filters: [{ dataSize: USER_SIZE }, { memcmp: { offset: 8, bytes: owner.toBase58() } }] });
const mint = usdcMintPda();
const tok = await conn.getParsedTokenAccountsByOwner(owner, { mint });
const walletUsdc = tok.value.reduce((s, t) => s + Number(t.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
const out: Record<string, unknown> = { owner: owner.toBase58(), walletUsdc, subAccounts: [] as unknown[] };
for (const s of [...(subs as unknown as readonly { pubkey: PublicKey; account: { data: Buffer } }[])].sort((a, b) => a.pubkey.toBase58().localeCompare(b.pubkey.toBase58()))) {
  const u = decodeUserAccount(s.account.data);
  const legs = [];
  for (const l of u.legs) {
    const mi = await conn.getAccountInfo(l.market);
    const m = mi ? decodeAccount<Record<string, any>>('Market', mi.data) : null;
    legs.push({
      market: l.market.toBase58(),
      side: m ? (m.side === 1 ? 'above' : m.side === 2 ? 'below' : String(m.side)) : '?',
      strike: m ? Number(m.strike_e6) / 1e6 : null,
      expiry: m ? new Date(Number(m.expiry_ts) * 1000).toISOString().slice(0, 16) + 'Z' : 'closed',
      settled: m ? m.status !== 0 : null,
      yes: Number(l.qty) > 0 ? Number(l.qty) : 0,
      no: Number(l.qty) < 0 ? -Number(l.qty) : 0,
      autoRenewCapUsdc: Number(l.rollMaxPremiumE6) / 1e6,
    });
  }
  (out.subAccounts as unknown[]).push({
    address: s.pubkey.toBase58(),
    subId: u.subId,
    collateral: Number(u.collateralE6) / 1e6,
    locked: Number(u.lockedE6) / 1e6,
    deposited: Number(u.totalDepositedE6) / 1e6,
    withdrawn: Number(u.totalWithdrawnE6) / 1e6,
    perps: u.perps.filter((p) => p.baseLots !== 0n).map((p) => ({ asset: p.assetId === 0 ? 'SOL' : 'BTC', baseLots: Number(p.baseLots), quoteE6: Number(p.quoteE6) })),
    legs,
  });
}
console.log(JSON.stringify(out, null, 1));
