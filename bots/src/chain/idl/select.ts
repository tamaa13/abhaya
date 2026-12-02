/**
 * Which program interface the bots speak (ab-program INTERFACE versions):
 *   0.3  d9fa6e2, on devnet until the review-#2 upgrade (default)
 *   0.4  4b53023: liquidate without vault/insurance, resolve_bankruptcy, cancel_unbacked
 * ABHAYA_IFACE=0.4 is set at the moment devnet is upgraded (scripts/svc.env), so a service that
 * restarts before that never sends v0.4 account lists to a v0.3 program, or the other way round.
 */
import v03 from './abhaya.json' with { type: 'json' };
import v04 from './abhaya.v04.json' with { type: 'json' };

export const IFACE: '0.3' | '0.4' = process.env.ABHAYA_IFACE === '0.4' ? '0.4' : '0.3';
export const idlJson = (IFACE === '0.4' ? v04 : v03) as typeof v03;
