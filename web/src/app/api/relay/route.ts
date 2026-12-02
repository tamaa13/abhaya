// The fee-paying relay. A user with no SOL builds a transaction whose fee payer is the relay, signs it, and posts it
// here; the relay checks it (lib/server/relay.ts: only this program's user instructions, the relay's key only as
// payer), adds its signature and sends it. GET returns the relay's public key, which the client needs to build with.

import { NextResponse } from "next/server";
import { SendTransactionError, Transaction } from "@solana/web3.js";
import { checkTransaction, programError } from "@/lib/server/relay";
import { allow, clientKey, connection, feePayer } from "@/lib/server/solana";

export const runtime = "nodejs";

export async function GET() {
  const kp = feePayer();
  if (!kp) return NextResponse.json({ error: "the relay is not configured" }, { status: 503 });
  return NextResponse.json({ feePayer: kp.publicKey.toBase58() }, { headers: { "cache-control": "public, max-age=300" } });
}

export async function POST(req: Request) {
  const kp = feePayer();
  if (!kp) return NextResponse.json({ error: "the relay is not configured" }, { status: 503 });
  const ip = clientKey(req);
  if (!allow(`relay:${ip}`, 40, 60_000)) return NextResponse.json({ error: "Too many transactions from here. Wait a minute." }, { status: 429 });

  let tx: Transaction;
  try {
    const { tx: b64 } = (await req.json()) as { tx?: string };
    if (typeof b64 !== "string" || b64.length > 4000) throw new Error("bad body");
    tx = Transaction.from(Buffer.from(b64, "base64"));
  } catch {
    return NextResponse.json({ error: "Could not read that transaction." }, { status: 400 });
  }
  const checked = checkTransaction(tx, kp.publicKey);
  if (!checked.ok) return NextResponse.json({ error: `The relay does not sign this: ${checked.reason}.` }, { status: 403 });
  // creating accounts spends the relay's SOL on rent: a few per caller and per owner, per hour
  if (checked.rentPaying > 0 && !(allow(`rent:${ip}`, 12, 3600_000) && allow(`rent:${checked.owner.toBase58()}`, 6, 3600_000)))
    return NextResponse.json({ error: "This wallet has used the faucet enough for now. Try again in an hour." }, { status: 429 });

  tx.partialSign(kp);
  try {
    const signature = await connection().sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
    return NextResponse.json({ signature, instructions: checked.instructions });
  } catch (e) {
    const logs = e instanceof SendTransactionError ? e.logs : undefined;
    const said = programError(logs);
    const message = e instanceof Error ? e.message.split("\n")[0].slice(0, 300) : "send failed";
    return NextResponse.json({ error: said ? said.message : message, program: said, logs: logs?.slice(-12) }, { status: 400 });
  }
}
