"use client";
// Who is signed in, and (on devnet) what signs for them.
//   mock client     "Continue with email" starts a demo session with a placeholder address. Nothing is signed.
//   devnet client   Privy, when NEXT_PUBLIC_PRIVY_APP_ID is set: email login makes an embedded Solana wallet that
//                   signs without a popup; Phantom and Solflare connect too (components/shell/PrivySession.tsx
//                   feeds this store). Beside it, and alone when there is no app id, a TEST WALLET: a devnet keypair
//                   made in this browser and kept in its localStorage. It holds only test funds.
// Either way the owner needs no SOL: the relay pays fees.

import { useSyncExternalStore } from "react";
import { CLIENT_MODE } from "@/lib/client/mode";

export type Session = { status: "loading" | "out" | "in"; address: string | null; label: string | null; kind: "demo" | "test-wallet" | "privy" };
/** signs a serialized transaction as the owner and returns it, still missing the relay's signature */
export type Signer = { address: string; sign(tx: Uint8Array): Promise<Uint8Array> };

const KEY = CLIENT_MODE === "devnet" ? "abhaya-session-devnet-v1" : "abhaya-session-v1";
const WALLET_KEY = "abhaya-test-wallet-v1";
/** Privy carries sign-in on devnet when an app id is configured */
export const PRIVY = CLIENT_MODE === "devnet" && !!process.env.NEXT_PUBLIC_PRIVY_APP_ID;
const KIND = CLIENT_MODE === "devnet" ? (PRIVY ? "privy" : "test-wallet") : "demo";
const OUT: Session = { status: "out", address: null, label: null, kind: KIND };
const LOADING: Session = { status: "loading", address: null, label: null, kind: KIND };
let state: Session = LOADING;
let signer: Signer | null = null;
const subs = new Set<() => void>();

function set(s: Session) {
  state = s;
  try {
    // (a Privy session is Privy's to remember; only the demo and test-wallet sessions are kept here)
    if (s.status === "in" && s.kind !== "privy") localStorage.setItem(KEY, JSON.stringify(s));
    else if (s.status !== "loading") localStorage.removeItem(KEY);
  } catch {}
  subs.forEach((f) => f());
}

// ── Privy (devnet): its React hooks live in components/shell/PrivySession.tsx and report here ───────────────────────
let privy: { login: () => void; logout: () => Promise<void> | void } | null = null;
let privyState: { status: Session["status"]; signer: Signer | null; label: string | null } = { status: "loading", signer: null, label: null };
export function privyAttach(api: { login: () => void; logout: () => Promise<void> | void }) {
  privy = api;
}
/** what Privy says: signed out, still loading (or still making the wallet), or signed in with a wallet that can sign */
export function privyReport(status: Session["status"], who?: { signer: Signer; label: string }) {
  privyState = { status, signer: who?.signer ?? null, label: who?.label ?? null };
  // a test wallet chosen by hand stays in force until it is signed out
  if (state.status === "in" && state.kind === "test-wallet") return;
  if (status === "in" && who) {
    signer = who.signer;
    set({ status: "in", address: who.signer.address, label: who.label, kind: "privy" });
  } else {
    signer = null;
    set({ status, address: null, label: null, kind: "privy" });
  }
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
  // devnet: the session is only "in" once its wallet is back in memory. With Privy, Privy reports (privyReport);
  // a test wallet saved earlier still comes back first.
  state = PRIVY ? LOADING : OUT;
  if (saved && saved.kind === "test-wallet")
    void testWallet(false).then((s) => {
      if (!s) return;
      signer = s;
      set({ status: "in", address: s.address, label: "test wallet in this browser", kind: "test-wallet" });
    });
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** devnet: sign in with a keypair made in this browser */
export async function signInTestWallet() {
  const s = await testWallet(true);
  if (!s) return;
  signer = s;
  set({ status: "in", address: s.address, label: "test wallet in this browser", kind: "test-wallet" });
}

export async function signIn(email?: string) {
  if (CLIENT_MODE === "devnet") {
    // with Privy: its own dialog (email, or Phantom / Solflare); without: the test wallet
    if (PRIVY && privy) privy.login();
    else await signInTestWallet();
    return;
  }
  // (a placeholder that looks like an address; nothing is ever sent with it)
  const address = Array.from({ length: 44 }, () => B58[Math.floor(Math.random() * 58)]).join("");
  set({ status: "in", address, label: email || "practice account", kind: "demo" });
}
export function signOut() {
  const was = state.kind;
  signer = null;
  if (was === "privy" && privy) {
    void privy.logout();
    return;
  }
  set(OUT);
  // leaving a test wallet hands the session back to whatever Privy says
  if (PRIVY) privyReport(privyState.status, privyState.signer && privyState.label ? { signer: privyState.signer, label: privyState.label } : undefined);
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
