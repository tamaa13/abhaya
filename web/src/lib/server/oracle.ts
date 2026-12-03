// The Pyth price accounts the devnet program itself reads (Config.assets[].oracle), through the server's RPC: the
// price contracts settle on, and when each was published. Used by the price route when no exchange answers, and by
// the landing's "the price you settle on".
import "server-only";
import type { PublicKey } from "@solana/web3.js";
import { configPda } from "@/lib/chain/program";
import { programFor, readOracle } from "@/lib/chain/read";
import { connection } from "./solana";

/** a price and the unix second it was published */
export type OraclePrice = { price: number; publishTime: number };

let oracles: Promise<PublicKey[]> | null = null;

/** SOL and BTC from the program's feeds. Throws when a feed cannot be read or its price is more than ten minutes old. */
export async function oraclePrices(): Promise<{ SOL: OraclePrice; BTC: OraclePrice }> {
  const c = connection();
  oracles ??= programFor(c)
    .account.config.fetch(configPda())
    .then((cfg) => (cfg.assets as { oracle: PublicKey }[]).slice(0, 2).map((a) => a.oracle));
  let keys: PublicKey[];
  try {
    keys = await oracles;
  } catch (e) {
    oracles = null;
    throw e;
  }
  const infos = await c.getMultipleAccountsInfo(keys);
  const read = (i: number): OraclePrice => {
    const o = infos[i] ? readOracle(infos[i]!.data) : null;
    if (!o || Date.now() / 1000 - o.publishTime > 600) throw new Error("oracle price missing or old");
    return { price: o.price, publishTime: o.publishTime };
  };
  return { SOL: read(0), BTC: read(1) };
}
