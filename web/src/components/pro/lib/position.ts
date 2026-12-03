// What Pro shows about an open perp that the account summary does not: where it would be liquidated without its
// protection (the same engine and the same backing as summarize(), with this asset's legs left out).

import { summarize, type AccountState, type Venue } from "@/lib/client";
import { portfolioOf } from "@/lib/client/view";
import { liquidationPrice } from "@/lib/engine/margin";
import { ASSETS, type Asset } from "@/lib/engine/params";

export function bareLiquidation(a: AccountState, v: Venue, asset: Asset): number | null {
  const px = v.price[asset];
  const perp = a.perps[asset];
  if (!px || !perp) return null;
  const s = summarize(a, v);
  let rest = a.collateral;
  for (const other of ASSETS) if (other !== asset && s.perAsset[other]) rest += s.modelEquity[other]! - s.perAsset[other]!.maintenanceMargin;
  return liquidationPrice(portfolioOf(perp, a.legs.filter((l) => l.market.asset !== asset), asset, v, rest), px, v.params[asset]);
}
