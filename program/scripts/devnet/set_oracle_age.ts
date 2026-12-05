// Devnet only (PM, 5 Dec 2026, delegated by Tama): set max_oracle_age_sec for SOL and BTC via set_asset, every other
// AssetParams field copied from the Config on chain. Pyth's sponsored devnet SOL feed now updates every ~4–5 min, so a
// 90 s bound refuses most SOL trades.
//   node --experimental-strip-types scripts/devnet/set_oracle_age.ts <seconds> [send]   (without "send": simulate only)
// Prints every Config field of both assets before, and after when sent.
import { BN } from "@anchor-lang/core";
import { setup, configPda } from "./common.ts";

const AGE = Number(process.argv[2]);
const SEND = process.argv[3] === "send";
if (!(AGE > 0)) throw new Error("usage: set_oracle_age.ts <seconds> [send]");
const { admin, program, connection } = setup();
const NAMES = ["SOL", "BTC"];
const show = (a: any) =>
  Object.fromEntries(Object.entries(a).map(([k, v]: [string, any]) => [k, v?.toBase58 ? v.toBase58() : Array.isArray(v) ? v.map((x: any) => (x?.toString ? x.toString() : x)).join(",") : v?.toString ? v.toString() : v]));
const read = async () => ((await (program.account as any).config.fetch(configPda())) as any).assets;

const before = await read();
for (const i of [0, 1]) console.log(`BEFORE ${NAMES[i]}`, JSON.stringify(show(before[i])));
for (const i of [0, 1]) {
  const a = before[i];
  // the same params as on chain, only the oracle age changed
  const params = {
    oracle: a.oracle,
    feedId: Array.from(a.feedId as number[]),
    lotsPerUnit: new BN(a.lotsPerUnit.toString()),
    tickE6: new BN(a.tickE6.toString()),
    sigmaBps: a.sigmaBps,
    rangeBps: a.rangeBps,
    bufferBps: a.bufferBps,
    floorBps: a.floorBps,
    haircutBps: a.haircutBps,
    strikeEpsBps: a.strikeEpsBps,
    maxOracleAgeSec: AGE,
    fundingCapPpm: a.fundingCapPpm,
    gridN: a.gridN,
  };
  const m = program.methods.setAsset(i, params).accountsPartial({ admin: admin.publicKey, config: configPda(), oracle: a.oracle });
  const sim = await m.simulate().then(() => "ok", (e: any) => `FAILED ${e?.simulationResponse?.err ? JSON.stringify(e.simulationResponse.err) : e?.message}`);
  console.log(`SIMULATE ${NAMES[i]} set_asset(age ${a.maxOracleAgeSec} -> ${AGE}): ${sim}`);
  if (SEND && sim === "ok") console.log(`SENT ${NAMES[i]} tx ${await m.rpc()}`);
}
if (SEND) {
  const after = await read();
  for (const i of [0, 1]) {
    console.log(`AFTER  ${NAMES[i]}`, JSON.stringify(show(after[i])));
    const b = show(before[i]), x = show(after[i]);
    console.log(`CHANGED ${NAMES[i]}:`, JSON.stringify(Object.keys(x).filter((k) => b[k] !== x[k]).map((k) => `${k}: ${b[k]} -> ${x[k]}`)));
  }
}
process.exit(0);
