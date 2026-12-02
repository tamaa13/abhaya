// The browser's only way to the Solana RPC: a proxy that forwards a short list of read methods to the server's
// endpoint (whose URL may hold an API key). Sending transactions is not on the list: those go through /api/relay.

import { NextResponse } from "next/server";
import { PROGRAM_ID } from "@/lib/chain/program";
import { allow, clientKey, rpcUrl } from "@/lib/server/solana";

const READS = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "getTransaction",
  "getSignaturesForAddress",
  "getBalance",
  "getTokenAccountBalance",
  "getSlot",
  "getBlockHeight",
  "getGenesisHash",
  "getVersion",
  "simulateTransaction",
]);

type Call = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown };

function refuse(call: Call): string | null {
  if (typeof call.method !== "string" || !READS.has(call.method)) return `method ${String(call.method)} is not allowed`;
  // (program-account scans are allowed for this program only)
  if (call.method === "getProgramAccounts" && (!Array.isArray(call.params) || call.params[0] !== PROGRAM_ID.toBase58())) return "getProgramAccounts is limited to the Abhaya program";
  return null;
}

export async function POST(req: Request) {
  if (!allow(`rpc:${clientKey(req)}`, 600, 60_000)) return NextResponse.json({ jsonrpc: "2.0", error: { code: -32005, message: "too many requests" }, id: null }, { status: 429 });
  let body: Call | Call[];
  try {
    body = (await req.json()) as Call | Call[];
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", error: { code: -32700, message: "parse error" }, id: null }, { status: 400 });
  }
  const calls = Array.isArray(body) ? body : [body];
  if (!calls.length || calls.length > 20) return NextResponse.json({ jsonrpc: "2.0", error: { code: -32600, message: "1 to 20 calls" }, id: null }, { status: 400 });
  for (const c of calls) {
    const why = refuse(c);
    if (why) return NextResponse.json({ jsonrpc: "2.0", error: { code: -32601, message: why }, id: c.id ?? null }, { status: 403 });
  }
  try {
    const r = await fetch(rpcUrl(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", error: { code: -32000, message: "the RPC endpoint did not answer" }, id: null }, { status: 502 });
  }
}
