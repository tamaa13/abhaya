/**
 * Which program interface the bots speak (ab-program INTERFACE versions):
 *   0.3  d9fa6e2
 *   0.4  4b53023: liquidate without vault/insurance, resolve_bankruptcy, cancel_unbacked (devnet since 2 Dec 17:03Z)
 *   0.5  78b546b: place_orders_with_expiry, prune_expired, Order { order_id u32, expires_at u32 }, roll window min(6 h, life/4)
 * ABHAYA_IFACE (scripts/svc.env) is flipped at the moment devnet is upgraded, so a service that
 * restarts before that never speaks a newer interface than the deployed program.
 */
import v03 from './abhaya.json' with { type: 'json' };
import v04 from './abhaya.v04.json' with { type: 'json' };
import v05 from './abhaya.v05.json' with { type: 'json' };

export type Iface = '0.3' | '0.4' | '0.5';
const env = process.env.ABHAYA_IFACE;
export const IFACE: Iface = env === '0.5' ? '0.5' : env === '0.4' ? '0.4' : '0.3';
export const ifaceAtLeast = (v: Iface): boolean => Number(IFACE) >= Number(v);
export const idlJson = (IFACE === '0.5' ? v05 : IFACE === '0.4' ? v04 : v03) as typeof v03;
