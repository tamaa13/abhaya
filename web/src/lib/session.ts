"use client";
// Who is signed in. MOCK until a Privy App ID is configured (NEXT_PUBLIC_PRIVY_APP_ID): "Continue with email" then
// starts a demo session with a placeholder address, kept in this browser. The Privy-backed session (email login,
// embedded Solana wallet on devnet, Solflare/Phantom) implements the same hook.

import { useSyncExternalStore } from "react";

export type Session = { status: "loading" | "out" | "in"; address: string | null; label: string | null; demo: boolean };

const KEY = "abhaya-session-v1";
const OUT: Session = { status: "out", address: null, label: null, demo: true };
const LOADING: Session = { status: "loading", address: null, label: null, demo: true };
let state: Session = LOADING;
const subs = new Set<() => void>();

function load() {
  if (state.status !== "loading" || typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? (JSON.parse(raw) as Session) : OUT;
  } catch {
    state = OUT;
  }
}
function set(s: Session) {
  state = s;
  try {
    if (s.status === "in") localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {}
  subs.forEach((f) => f());
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function signIn(email?: string) {
  const address = "Demo" + Array.from({ length: 40 }, () => B58[Math.floor(Math.random() * 58)]).join("");
  set({ status: "in", address, label: email || "demo session", demo: true });
}
export function signOut() {
  set(OUT);
}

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
