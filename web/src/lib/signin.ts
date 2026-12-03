// The sign-in modal's logic that needs no browser and no SDK: what a failure is called in plain words, what counts as
// an email address and a code, which wallets are offered, and when the hidden test-wallet button is allowed. Pure, so
// it is tested (signin.test.ts); the modal is components/shell/SignInModal.tsx.

/** which step failed: sending the code, checking it, Google, or a wallet */
export type SignInStep = "send" | "code" | "google" | "wallet";

type Loose = { privyErrorCode?: unknown; code?: unknown; status?: unknown; message?: unknown; name?: unknown; cause?: unknown };

/** the pieces of an error worth reading: Privy's own code if it has one, an HTTP status, and its words in lower case */
function read(e: unknown): { code: string; status: number; words: string } {
  const x = (e && typeof e === "object" ? e : {}) as Loose;
  const inner = (x.cause && typeof x.cause === "object" ? x.cause : {}) as Loose;
  // (the SDK's event callbacks hand over a bare code, "oauth_user_denied", in place of an error)
  const code = typeof e === "string" && /^[a-z0-9_]+$/i.test(e) ? e : [x.privyErrorCode, x.code, inner.privyErrorCode, inner.code].find((c) => typeof c === "string" || typeof c === "number");
  const status = [x.status, inner.status].find((s) => typeof s === "number") as number | undefined;
  const words = [typeof e === "string" ? e : "", x.message, x.name, inner.message].filter((s): s is string => typeof s === "string").join(" ");
  return { code: code === undefined ? "" : String(code).toLowerCase(), status: status ?? 0, words: words.toLowerCase() };
}

/**
 * A failed sign-in step, said plainly. Nothing technical is passed on: an error's own text is only read to tell the
 * cases apart. What was typed (an email, a code) is never repeated.
 */
export function explainSignIn(e: unknown, step: SignInStep): string {
  const { code, status, words } = read(e);
  const has = (...parts: string[]) => parts.some((p) => words.includes(p));

  // the same whatever the step
  if (code === "too_many_requests" || status === 429 || has("too many", "rate limit")) {
    return step === "code" ? "Too many tries with that code. Ask for a new one." : "Too many requests from here. Wait a minute, then try again.";
  }
  if (code === "client_request_timeout" || has("failed to fetch", "networkerror", "network request failed", "load failed", "timed out", "timeout")) {
    return "The sign-in service cannot be reached right now. Check the connection and try again.";
  }
  if (code === "max_accounts_reached") return "This build has reached its limit of accounts. Sign in with an account that already exists.";
  if (code === "allowlist_rejected") return "This account is not on the list for this build.";
  if (code === "session_storage_unavailable") return "This browser is blocking the storage sign-in needs. Leave private mode, or allow site data, and try again.";

  if (step === "send") {
    if (code === "disallowed_plus_email") return "Addresses with a plus sign are not accepted. Use the plain address.";
    if (code === "disallowed_login_method") return "Email sign-in is not switched on for this build.";
    if (code === "invalid_data" || has("invalid email")) return "That does not look like an email address.";
    return "The code could not be sent. Check the address and try again.";
  }
  if (step === "code") {
    if (has("expired")) return "That code has expired. Ask for a new one.";
    if (code === "invalid_credentials" || code === "invalid_data" || status === 401 || status === 400 || has("invalid", "incorrect", "wrong")) return "That code is not right. Check the latest email and try again.";
    return "The code could not be checked. Try again, or ask for a new one.";
  }
  if (step === "google") {
    if (has("popup", "pop-up")) return "The browser blocked the Google window. Allow pop-ups for this site, or use email.";
    if (code === "oauth_user_denied" || code === "exited_auth_flow" || has("denied", "cancel", "closed")) return "Google sign-in was cancelled. Nothing changed.";
    if (code === "disallowed_login_method" || has("not allowed", "not enabled")) return "Google sign-in is not switched on for this build. Use email.";
    if (code === "oauth_account_suspended") return "Google says that account is suspended. Use another account, or email.";
    return "Google did not complete the sign-in. Try again, or use email.";
  }
  // a wallet
  // (the sign-in service's own refusal comes first: it is not the wallet's doing)
  if (code === "disallowed_login_method" || has("not allowed", "not enabled")) return "Signing in with a wallet is not switched on for this build. Use email.";
  if (code === "4001" || has("reject", "declin", "denied", "cancel", "user closed")) return "The wallet request was declined. Nothing changed.";
  if (code === "unable_to_sign" || has("sign message", "signmessage", "not supported")) return "That wallet could not sign the sign-in message. Try another wallet, or email.";
  if (has("locked", "unlock")) return "The wallet is locked. Unlock it and try again.";
  return "The wallet did not connect. Open it, unlock it, and try again.";
}

/** good enough to send a code to: something@something.tld, no spaces */
export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

/** what a code field holds: digits only, six at most (pasting "123 456" or "Code: 123456" works) */
export const cleanCode = (s: string) => s.replace(/\D/g, "").slice(0, 6);

/**
 * The test wallet (a devnet keypair kept in the browser) is not part of the sign-in anyone sees. It is offered only
 * when the page's address carries ?testwallet=1, or did earlier in this tab (`remembered` is what the tab stored), for
 * scripted end-to-end runs.
 */
export function testWalletAllowed(search: string, remembered: string | null): boolean {
  try {
    if (new URLSearchParams(search).get("testwallet") === "1") return true;
  } catch {}
  return remembered === "1";
}

type AnyWallet = { name: string; isPrivyWallet?: boolean; features: Record<string, unknown>; chains?: readonly string[] };

/**
 * The wallets the modal offers, from what the page can see: wallets installed in this browser that can connect and
 * sign a message on Solana. Not the wallet the sign-in service makes for an email user, and not WalletConnect (the
 * service lists it whether or not anything is installed; it opens a third party's QR screen, and that path has not
 * been run end to end here). Phantom and Solflare first, then the rest by name.
 */
export function walletChoices<W extends AnyWallet>(wallets: readonly W[]): W[] {
  const first = ["phantom", "solflare"];
  const rank = (w: W) => {
    const i = first.indexOf(w.name.toLowerCase());
    return i < 0 ? first.length : i;
  };
  const seen = new Set<string>();
  return wallets
    .filter((w) => !w.isPrivyWallet && !["privy", "walletconnect"].includes(w.name.toLowerCase().replace(/\s+/g, "")))
    .filter((w) => "standard:connect" in w.features && "solana:signMessage" in w.features)
    .filter((w) => !w.chains || w.chains.length === 0 || w.chains.some((c) => c.startsWith("solana:")))
    .filter((w) => (seen.has(w.name) ? false : (seen.add(w.name), true)))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** bytes as base64 (the sign-in service takes a wallet's signature that way) */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
