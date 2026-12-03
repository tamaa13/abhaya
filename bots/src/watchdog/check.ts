/**
 * Watchdog rules (PM, 2 Dec 2026): pure, so they are unit-tested. Input: each service's state file
 * (src/lib/svcState.ts) and whether its process is alive. Output: the conditions that are bad now.
 *
 *   <svc> down          process not running (or no state file) for > 5 min
 *   keeper stale        no keeper tick for > 5 min
 *   mm stale            no MM transaction on chain for > 5 min (block time of its latest signature)
 *   host asleep         the watchdog's own loop stalled > 3 min (the machine slept; nothing ran)
 *   vol stale           on-chain σ older than 5 h (programs refuse risk-adding orders at 6 h)
 *   health stale        no health row for > 5 min
 *   keeper low-sol      keeper SOL below the alert threshold
 *   mm books-expired    active books whose quotes lapsed on-chain, for > 5 min (2 Dec 18:11Z incident)
 *   books protection-no-ask / hourly-no-ask
 *                       read on-chain: an active protection rung (> 15 min to T) or an hourly rung
 *                       (> 3 min to T) without a live ask for > 5 min
 */
export interface SvcStatus {
  alive: boolean;
  state: Record<string, number | string | undefined>;
}

export interface Condition {
  key: string; // "<svc> <what>", stable per incident
  svc: string;
  what: string;
  /** Unix seconds the condition started (best estimate). */
  since: number;
  detail?: string;
}

export const STALE_SEC = 300;
export const SIGMA_STALE_ALERT_SEC = 5 * 3600;

export interface NoAskState {
  since: number;
  books: string[];
}

export function evaluate(
  s: Record<string, SvcStatus>,
  now: number,
  opts: {
    downSince?: Record<string, number>;
    lowSol?: number;
    expiredSince?: number;
    noAsk?: { protection?: NoAskState; hourly?: NoAskState };
    /** On-chain fact: block time of the MM key's latest transaction (preferred over its state file). */
    mmLastTxOnChain?: number;
    /** The watchdog's own loop stalled for > 3 min: the host was asleep (nothing ran) since then. */
    hostAsleepSince?: number;
    mmLowSol?: number;
  } = {},
): Condition[] {
  const out: Condition[] = [];
  if (opts.hostAsleepSince !== undefined) {
    out.push({ key: 'host asleep', svc: 'host', what: 'asleep', since: opts.hostAsleepSince, detail: 'the machine slept: no service ran (no quotes, settlements, liquidations, rolls)' });
  }
  // On-chain book liveness (books.ts): any active protection rung / hourly rung with no live ask
  // for more than 5 min. Independent of whether the MM process looks healthy.
  for (const [what, st] of Object.entries(opts.noAsk ?? {}) as Array<[string, NoAskState | undefined]>) {
    if (st && st.books.length && now - st.since > STALE_SEC) {
      out.push({ key: `books ${what}-no-ask`, svc: 'books', what: `${what}-no-ask`, since: st.since, detail: `${st.books.length} without a live ask where the quote rule has one (fair < 99¢), e.g. ${st.books.slice(0, 3).join('; ')}` });
    }
  }
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  for (const [svc, st] of Object.entries(s)) {
    if (!st.alive) {
      const since = opts.downSince?.[svc] ?? now;
      if (now - since > STALE_SEC) out.push({ key: `${svc} down`, svc, what: 'down', since });
      continue;
    }
    const field: Record<string, [string, string]> = { keeper: ['lastTickAt', 'no tick'], mm: ['lastTxAt', 'no quote tx'], health: ['lastRowAt', 'no health row'] };
    const f = field[svc];
    if (f) {
      // The MM's liveness is judged from chain (its latest signed tx), not from what it reports.
      const t = (svc === 'mm' ? opts.mmLastTxOnChain : undefined) ?? num(st.state[f[0]]) ?? num(st.state.startedAt);
      if (t !== undefined && now - t > STALE_SEC) out.push({ key: `${svc} stale`, svc, what: 'stale', since: t, detail: f[1] });
    }
    if (svc === 'vol') {
      const minAge = Math.min(...['SOL', 'BTC'].map((a) => num(st.state[`sigmaUpdatedTs_${a}`])).filter((x): x is number => x !== undefined).map((t) => t));
      if (Number.isFinite(minAge) && now - minAge > SIGMA_STALE_ALERT_SEC) out.push({ key: 'vol stale', svc, what: 'stale', since: minAge, detail: 'σ older than 5 h on-chain' });
    }
    if (svc === 'mm' && opts.expiredSince !== undefined && now - opts.expiredSince > STALE_SEC) {
      out.push({ key: 'mm books-expired', svc, what: 'books-expired', since: opts.expiredSince, detail: `${num(st.state.expiredBooks) ?? '?'} books' quotes lapsed without a refresh` });
    }
    if (svc === 'keeper') {
      const sol = num(st.state.keeperSol);
      if (sol !== undefined && sol < (opts.lowSol ?? 0.3)) out.push({ key: 'keeper low-sol', svc, what: 'low-sol', since: num(st.state.keeperSolAt) ?? now, detail: `${sol.toFixed(3)} SOL` });
    }
    // 3 Dec 14:10Z: the MM key ran out of SOL and every quote failed for 5.5 h with no alert.
    if (svc === 'mm') {
      const sol = num(st.state.mmSol);
      if (sol !== undefined && sol < (opts.mmLowSol ?? 0.1)) out.push({ key: 'mm low-sol', svc, what: 'low-sol', since: num(st.state.mmSolAt) ?? now, detail: `${sol.toFixed(3)} SOL: fees and sub-account rent at risk, top up 9MBZsfty7iCqHF1GqoEKcEn57KKCBm8h24bEoMz9tMB9` });
    }
  }
  return out;
}

/** Incident bookkeeping: which conditions to announce now (ALERT once, RECOVERED once). */
export function transitions(open: Map<string, Condition>, current: Condition[]): { alerts: Condition[]; recovered: Condition[] } {
  const now = new Map(current.map((c) => [c.key, c]));
  const alerts = current.filter((c) => !open.has(c.key));
  const recovered = [...open.values()].filter((c) => !now.has(c.key));
  for (const c of alerts) open.set(c.key, c);
  for (const c of recovered) open.delete(c.key);
  return { alerts, recovered };
}
