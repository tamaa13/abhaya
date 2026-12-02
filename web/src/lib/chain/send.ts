// Sending through the relay and waiting for the result, over plain HTTP (the RPC proxy has no websocket, so
// web3.js's own confirmTransaction, which subscribes, is not used).

import type { Connection } from "@solana/web3.js";

export type RelayError = Error & { program?: { name: string; message: string }; logs?: string[]; status?: number };

/** post a transaction the owner has signed to the relay; resolves to its signature once the relay has sent it */
export async function relaySend(signed: Uint8Array, base = ""): Promise<string> {
  let bin = "";
  for (const b of signed) bin += String.fromCharCode(b);
  const r = await fetch(`${base}/api/relay`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: btoa(bin) }) });
  const j = (await r.json().catch(() => ({}))) as { signature?: string; error?: string; program?: { name: string; message: string }; logs?: string[] };
  if (!r.ok || !j.signature) {
    const e = new Error(j.error ?? `The relay answered ${r.status}.`) as RelayError;
    e.program = j.program;
    e.logs = j.logs;
    e.status = r.status;
    throw e;
  }
  return j.signature;
}

/** wait until the transaction is confirmed (or failed, or its blockhash has expired) by polling its status */
export async function waitFor(connection: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 60_000): Promise<void> {
  const start = Date.now();
  for (let i = 0; ; i += 1) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const s = value[0];
    if (s?.err) throw new Error(`The transaction failed on-chain: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    if (Date.now() - start > timeoutMs) throw new Error("The transaction was sent but not confirmed in time. Check it in a minute.");
    if (i % 8 === 7 && (await connection.getBlockHeight()) > lastValidBlockHeight) throw new Error("The transaction expired before it was confirmed. Nothing changed; try again.");
    await new Promise((r) => setTimeout(r, i < 4 ? 400 : 900));
  }
}
