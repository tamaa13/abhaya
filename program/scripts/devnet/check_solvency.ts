// Devnet solvency check: vault balance vs everything the program owes, exactly (1e-12 USDC),
// plus a scan for drain fingerprints (absurd quotes, negative collateral, non-zero-sum perps).
//   ABHAYA_RPC=<rpc> node scripts/devnet/check_solvency.ts
import { setup, vaultPda, insurancePda, configPda } from "./common.ts";
const { program, connection } = setup();
const big = (x: any) => BigInt(x.toString());
const users: any[] = await program.account.userAccount.all();
const markets: any[] = await program.account.market.all();
const cfg: any = await program.account.config.fetch(configPda());
const perps = [0, 1].map((a) => markets.find((m) => m.publicKey.equals(cfg.assets[a].perpMarket))!.account);
let owed = 0n; // pico-USDC
const baseSum = [0n, 0n];
let minColl = 0n, maxAbsQuote = 0n, totalDep = 0n, totalWd = 0n;
for (const { account: u } of users) {
  const c = big(u.collateralE6);
  owed += c * 1_000_000n;
  if (c < minColl) minColl = c;
  totalDep += big(u.totalDepositedE6);
  totalWd += big(u.totalWithdrawnE6);
  for (let a = 0; a < 2; a++) {
    const p = u.perps[a], m = perps[a];
    const b = big(p.baseLots), q = big(p.quoteE6);
    owed += q * 1_000_000n;
    owed -= b * (big(m.cumFunding) - big(p.fundingSnapshot));
    if (b > 0n) owed -= b * (big(m.cumLossLong) - big(u.lossSnapLong[a]));
    if (b < 0n) owed -= -b * (big(m.cumLossShort) - big(u.lossSnapShort[a]));
    baseSum[a] += b;
    const aq = q < 0n ? -q : q;
    if (aq > maxAbsQuote) maxAbsQuote = aq;
  }
}
let escrow = 0n, fees = 0n;
for (const { account: m } of markets) { escrow += big(m.escrowE6); fees += big(m.feesE6); }
owed += (escrow + fees) * 1_000_000n;
const vault = BigInt((await connection.getTokenAccountBalance(vaultPda())).value.amount);
const ins = BigInt((await connection.getTokenAccountBalance(insurancePda())).value.amount);
const dust = vault * 1_000_000n - owed;
const fmt = (x: bigint) => (Number(x) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 });
console.log(JSON.stringify({
  userAccounts: users.length, markets: markets.length,
  vaultUsdc: fmt(vault), owedUsdc: fmt(owed / 1_000_000n), surplusMicroUsdc: (dust / 1_000_000n).toString(), solvent: dust >= 0n,
  insuranceUsdc: fmt(ins), escrowUsdc: fmt(escrow), feesUsdc: fmt(fees),
  perpNetLots: baseSum.map(String), minCollateralUsdc: fmt(minColl), maxAbsQuoteUsdc: fmt(maxAbsQuote),
  totalDepositedUsdc: fmt(totalDep), totalWithdrawnUsdc: fmt(totalWd),
  insurancePaidUsdc: fmt(big(cfg.totalInsurancePaidE6)), socializedUsdc: fmt(big(cfg.totalSocializedE6)), badDebtUsdc: fmt(big(cfg.badDebtE6)),
}, null, 1));
process.exit(0);
