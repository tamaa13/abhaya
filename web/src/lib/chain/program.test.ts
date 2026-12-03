import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PublicKey } from "@solana/web3.js";
import { ASSET_ID, INSTRUCTIONS, ORDER_SIDE, ORDER_TYPE, PROGRAM_ID, SERIES, SIDE, STATUS, USER_ACCOUNT_SIZE, configPda, errorByCode, instructionOf, perpMarketPda, usdcMintPda, userPda } from "./program";

const root = new URL("../../../../program/", import.meta.url);
const clientSource = readFileSync(new URL("client/src/index.ts", root), "utf8");
const deployed = JSON.parse(readFileSync(new URL("deployments/devnet.json", root), "utf8")) as { program: string; steps: { step: string; [k: string]: unknown }[] };
const step = (name: string) => deployed.steps.find((s) => s.step === name)!;

test("PDAs match the addresses the devnet deployment recorded", () => {
  assert.equal(PROGRAM_ID.toBase58(), deployed.program);
  assert.equal(configPda().toBase58(), step("init_config").config);
  assert.equal(usdcMintPda().toBase58(), step("init_config").usdcMint);
  assert.equal(perpMarketPda(ASSET_ID.SOL).toBase58(), step("init_perp_0").market);
  assert.equal(perpMarketPda(ASSET_ID.BTC).toBase58(), step("init_perp_1").market);
  const smoke = step("smoke_init_user");
  assert.equal(userPda(new PublicKey(smoke.owner as string)).toBase58(), smoke.user);
});

test("enum codes and sizes are the ones in program/client/src/index.ts", () => {
  const literal = (name: string) => {
    const m = clientSource.match(new RegExp(`export const ${name} = (\\{[^}]*\\}) as const`));
    assert.ok(m, `${name} not found in the program client`);
    return Function(`return (${m[1]})`)() as Record<string, number>;
  };
  assert.deepEqual(literal("Asset"), { SOL: ASSET_ID.SOL, BTC: ASSET_ID.BTC });
  assert.deepEqual(literal("Side"), { PERP: SIDE.perp, ABOVE: SIDE.above, BELOW: SIDE.below });
  assert.deepEqual(literal("Series"), { PERP: SERIES.indexOf("perp"), HOURLY: SERIES.indexOf("predict-hourly"), DAILY: SERIES.indexOf("protect-daily"), WEEKLY: SERIES.indexOf("protect-weekly"), DEMO10M: SERIES.indexOf("demo-10m") });
  assert.deepEqual(literal("Status"), { ACTIVE: STATUS.active, PAUSED: STATUS.paused, SETTLED: STATUS.settled });
  assert.deepEqual(literal("OrderSide"), { BID: ORDER_SIDE.bid, ASK: ORDER_SIDE.ask });
  assert.deepEqual(literal("OrderType"), { LIMIT: ORDER_TYPE.limit, IOC: ORDER_TYPE.ioc, POST_ONLY: ORDER_TYPE.postOnly });
  assert.match(clientSource, new RegExp(`USER_ACCOUNT_SIZE = ${USER_ACCOUNT_SIZE}\\b`));
});

test("instructions resolve by discriminator, errors by code", () => {
  const ix = INSTRUCTIONS.find((i) => i.name === "place_protected")!;
  assert.equal(instructionOf(Uint8Array.from([...ix.discriminator, 1, 2, 3]))?.name, "place_protected");
  assert.equal(instructionOf(new Uint8Array(8)), undefined);
  assert.equal(errorByCode(6016)?.name, "InsufficientMargin");
});
