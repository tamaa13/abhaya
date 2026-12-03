/**
 * On-chain book liveness (PM, after the 2 Dec 18:11Z incident, when every protection rung showed
 * no live ask for ~11 min and no alert fired). Independent of the MM's own view: it reads the
 * books and counts LIVE asks (expired orders excluded, program v0.5).
 *
 *   protection  every active protection rung (in the current ladder, isActiveRung) with more than
 *               15 min to expiry must have a live ask (users buy protection there)
 *   hourly      every Predict hourly rung with more than 3 min to expiry must have a live ask
 *               (the MM pulls its quotes at T − 2 min by design)
 */
import { isActiveRung, isProtectSeries } from '@abhaya/shared';
import type { Asset } from '@abhaya/shared';
import type { Market, OutcomeMarket } from '../chain/engine.ts';

export interface NoAsk {
  protection: string[];
  hourly: string[];
}

export function booksWithoutAsk(markets: readonly Market[], liveAsks: ReadonlyMap<string, number>, spot: Readonly<Partial<Record<Asset, number>>>, now: number): NoAsk {
  const out: NoAsk = { protection: [], hourly: [] };
  for (const m of markets) {
    if (m.kind !== 'outcome' || m.settled) continue;
    const om = m as OutcomeMarket;
    const tau = om.expiry - now;
    const asks = liveAsks.get(om.id);
    if (asks === undefined) continue; // not read this round
    const label = `${om.asset} ${om.side} ${om.strike} @${new Date(om.expiry * 1000).toISOString().slice(5, 16)}Z`;
    if (isProtectSeries(om.series)) {
      const s = spot[om.asset];
      if (tau > 900 && s !== undefined && isActiveRung(om, s) && asks === 0) out.protection.push(label);
    } else if (om.series === 'predict-hourly') {
      if (tau > 180 && asks === 0) out.hourly.push(label);
    }
  }
  return out;
}
