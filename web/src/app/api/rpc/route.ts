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

// Every open tab asks for the same scan of the program's Market accounts every 25 s, and it is the call RPC providers
// limit hardest. The proxy keeps the last answer for a few seconds and shares one request in flight between callers,
// so a room full of judges costs the endpoint one scan, not one each. Failed answers are not kept.
type Scan = { status: number; json: { result?: unknown; error?: unknown } };
const scans = new Map<string, { at: number; answer: Promise<Scan> }>();
const SCAN_TTL = 8_000;
function scan(params: unknown): Promise<Scan> {
  const key = JSON.stringify(params);
  const now = Date.now();
  const hit = scans.get(key);
  if (hit && now - hit.at < SCAN_TTL) return hit.answer;
  const answer = (async (): Promise<Scan> => {
    const r = await fetch(rpcUrl(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params }), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const j = (await r.json()) as { result?: unknown; error?: unknown };
    if (!r.ok || j.error !== undefined) scans.delete(key);
    return { status: r.status, json: j.error !== undefined ? { error: j.error } : { result: j.result } };
  })();
  answer.catch(() => scans.delete(key));
  scans.set(key, { at: now, answer });
  if (scans.size > 50) for (const [k, v] of scans) if (now - v.at > SCAN_TTL) scans.delete(k);
  return answer;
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
    // the program-account scan: one answer shared by everyone who asks within a few seconds
    if (!Array.isArray(body) && body.method === "getProgramAccounts") {
      const { status, json } = await scan(body.params);
      return NextResponse.json({ jsonrpc: "2.0", id: body.id ?? null, ...json }, { status, headers: { "cache-control": "no-store" } });
    }
    const r = await fetch(rpcUrl(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", error: { code: -32000, message: "the RPC endpoint did not answer" }, id: null }, { status: 502 });
  }
}
