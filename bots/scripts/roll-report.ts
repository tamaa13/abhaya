/**
 * Auto-roll outcomes from the keeper's JSON log (PM: report the skip rate over 24 h).
 *
 *   node scripts/roll-report.ts <keeper.log> [--from 2026-12-02T16:30Z] [--to ...]
 *
 * Per leg (account, expiring market): rolled (a roll landed), lapsed (retries ran out at T − 5 min)
 * or open. Leg skip rate = lapsed / (rolled + lapsed). Attempt skip rate = RollSkipped / attempts.
 * Lines from before the retry logic (16:30Z, 2 Dec) logged "roll: RollSkipped" and then, wrongly,
 * "protection rolled" with the same signature: a signature seen in a RollSkipped event counts as a skip.
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node scripts/roll-report.ts <keeper.log> [--from ISO] [--to ISO]');
  process.exit(1);
}
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const from = opt('--from') ? Date.parse(opt('--from')!) : 0;
const to = opt('--to') ? Date.parse(opt('--to')!) : Number.POSITIVE_INFINITY;

type Row = Record<string, unknown> & { ts: string; msg: string };
const rows: Row[] = [];
for (const line of readFileSync(file, 'utf8').split('\n')) {
  if (!line.startsWith('{')) continue;
  try {
    const r = JSON.parse(line) as Row;
    const t = Date.parse(r.ts);
    if (t >= from && t < to) rows.push(r);
  } catch {
    /* not a log line */
  }
}

const skippedSigs = new Set(rows.filter((r) => r.msg === 'roll: RollSkipped').map((r) => String(r.sig)));
interface Leg {
  attempts: number;
  skips: number;
  rolled: boolean;
  lapsed: boolean;
  reasons: Record<string, number>;
  last?: { estPremium?: unknown; maxPremium?: unknown };
}
const legs = new Map<string, Leg>();
const leg = (k: string) => legs.get(k) ?? (legs.set(k, { attempts: 0, skips: 0, rolled: false, lapsed: false, reasons: {} }), legs.get(k)!);
for (const r of rows) {
  if (r.msg === 'roll: RollSkipped') {
    const l = leg(`${r.user}:${r.old_market}`);
    l.attempts++;
    l.skips++;
    l.reasons[String(r.reason)] = (l.reasons[String(r.reason)] ?? 0) + 1;
    l.last = { estPremium: Number(r.est_premium_e6) / 1e6, maxPremium: Number(r.max_premium_e6) / 1e6 };
  } else if (r.msg.startsWith('roll skipped')) {
    const l = leg(`${r.account}:${r.from}`);
    l.attempts++;
    l.skips++;
    l.reasons[String(r.reason)] = (l.reasons[String(r.reason)] ?? 0) + 1;
    l.last = { estPremium: r.estPremium, maxPremium: r.maxPremium };
  } else if (r.msg === 'protection rolled' && !skippedSigs.has(String(r.sig))) {
    const l = leg(`${r.account}:${r.from}`);
    l.attempts++;
    l.rolled = true;
  } else if (r.msg.startsWith('roll lapsed')) {
    leg(String(r.leg)).lapsed = true;
  }
}
const all = [...legs.values()];
const rolled = all.filter((l) => l.rolled).length;
const lapsed = all.filter((l) => !l.rolled && l.lapsed).length;
const attempts = all.reduce((s, l) => s + l.attempts, 0);
const skips = all.reduce((s, l) => s + l.skips, 0);
const reasons: Record<string, number> = {};
for (const l of all) for (const [k, v] of Object.entries(l.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)}%` : 'n/a');
console.log(
  JSON.stringify(
    {
      window: { from: rows[0]?.ts ?? null, to: rows.at(-1)?.ts ?? null },
      legs: all.length,
      rolled,
      lapsed,
      open: all.length - rolled - lapsed,
      legSkipRate: pct(lapsed, rolled + lapsed),
      attempts,
      skippedAttempts: skips,
      attemptSkipRate: pct(skips, attempts),
      skipReasons: reasons,
    },
    null,
    2,
  ),
);
for (const [k, l] of legs) console.log(`${k.slice(0, 10)}…  attempts ${l.attempts}  ${l.rolled ? 'ROLLED' : l.lapsed ? 'LAPSED' : 'open'}  reasons ${JSON.stringify(l.reasons)}  last ${JSON.stringify(l.last ?? {})}`);
