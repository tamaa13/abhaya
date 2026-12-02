"use client";
// Who is signed in, and (on devnet) what signs for them.
//   mock client     "Continue with email" starts a demo session with a placeholder address. Nothing is signed.
//   devnet client   until Privy is wired in (email login, embedded Solana wallet, Solflare / Phantom), a TEST WALLET:
//                   a devnet keypair made in this browser and kept in its localStorage. It holds only test funds
//                   and needs no SOL (the relay pays fees). Disclosed in the README.
// The Privy session will implement the same two things: the session below, and a Signer.

import { useSyncExternalStore } from "react";
import { CLIENT_MODE } from "@/lib/client/mode";

export type Session = { status: "loading" | "out" | "in"; address: string | null; label: string | null; kind: "demo" | "test-wallet" };
/** signs a serialized transaction as the owner and returns it, still missing the relay's signature */
export type Signer = { address: string; sign(tx: Uint8Array): Promise<Uint8Array> };

const KEY = CLIENT_MODE === "devnet" ? "abhaya-session-devnet-v1" : "abhaya-session-v1";
const WALLET_KEY = "abhaya-test-wallet-v1";
const KIND = CLIENT_MODE === "devnet" ? "test-wallet" : "demo";
const OUT: Session = { status: "out", address: null, label: null, kind: KIND };
const LOADING: Session = { status: "loading", address: null, label: null, kind: KIND };
let state: Session = LOADING;
let signer: Signer | null = null;
const subs = new Set<() => void>();

function set(s: Session) {
  state = s;
  try {
    if (s.status === "in") localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {}
  subs.forEach((f) => f());
}

/** the test wallet: read it from this browser, or make one */
async function testWallet(create: boolean): Promise<Signer | null> {
  const { Keypair, Transaction } = await import("@solana/web3.js");
  let kp: InstanceType<typeof Keypair> | null = null;
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    if (raw) kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch {}
  if (!kp) {
    if (!create) return null;
    kp = Keypair.generate();
    try {
      localStorage.setItem(WALLET_KEY, JSON.stringify(Array.from(kp.secretKey)));
    } catch {}
  }
  const key = kp;
  return {
    address: key.publicKey.toBase58(),
    async sign(bytes) {
      const tx = Transaction.from(bytes);
      tx.partialSign(key);
      return tx.serialize({ requireAllSignatures: false, verifySignatures: false });
    },
  };
}

function load() {
  if (state.status !== "loading" || typeof window === "undefined") return;
  let saved: Session | null = null;
  try {
    const raw = localStorage.getItem(KEY);
    saved = raw ? (JSON.parse(raw) as Session) : null;
  } catch {}
  if (CLIENT_MODE !== "devnet") {
    state = saved ?? OUT;
    return;
  }
  // devnet: the session is only "in" once its wallet is back in memory
  state = OUT;
  if (saved)
    void testWallet(false).then((s) => {
      if (!s) return;
      signer = s;
      set({ status: "in", address: s.address, label: "test wallet in this browser", kind: "test-wallet" });
    });
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export async function signIn(email?: string) {
  if (CLIENT_MODE === "devnet") {
    const s = await testWallet(true);
    if (!s) return;
    signer = s;
    set({ status: "in", address: s.address, label: "test wallet in this browser", kind: "test-wallet" });
    return;
  }
  const address = "Demo" + Array.from({ length: 40 }, () => B58[Math.floor(Math.random() * 58)]).join("");
  set({ status: "in", address, label: email || "demo session", kind: "demo" });
}
export function signOut() {
  signer = null;
  set(OUT);
}

/** what signs for the signed-in owner on devnet; null in the mock, or when signed out */
export const getSigner = (): Signer | null => (state.status === "in" ? signer : null);

/** ask the header to open its sign-in panel (the ticket's button does, when you are signed out) */
export const SIGN_IN_EVENT = "abhaya:sign-in";
export const requestSignIn = () => window.dispatchEvent(new Event(SIGN_IN_EVENT));

export const useSession = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => (load(), state),
    () => LOADING,
  );
