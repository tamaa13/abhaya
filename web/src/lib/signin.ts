// The sign-in modal's logic that needs no browser and no SDK: what a failure is called in plain words, what counts as
// an email address and a code, which wallets are offered and what each one's row does (connect, get it, or open this
// page inside it), and when the hidden test-wallet button is allowed. Pure, so it is tested (signin.test.ts); the
// modal is components/shell/SignInModal.tsx.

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

/** for a wallet's failure: which wallet, and what it was being asked for when it failed */
export type WalletMoment = { wallet: string; during: "connect" | "sign" | "service" };

/**
 * A failed sign-in step, said plainly. Nothing technical is passed on: an error's own text is only read to tell the
 * cases apart. What was typed (an email, a code) is never repeated.
 */
export function explainSignIn(e: unknown, step: SignInStep, who?: WalletMoment): string {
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
  // A wallet. What its error says is all there is to go on. Phantom documents its codes
  // (https://docs.phantom.com/solana/errors): 4001 the user rejected the request, 4100 not authorized, -32002 its
  // approval window is already open for an earlier request, -32000 invalid input, -32603 something went wrong inside
  // it. There is no code for "locked": a locked wallet opens its own unlock window, and if that is closed the answer
  // is the same 4001 as a declined request. So a closed request is said as that, with unlocking as something to try,
  // and "locked" is only stated when the wallet's own words say it.
  const it = who?.wallet ?? "the wallet";
  const It = who?.wallet ?? "The wallet";
  // (the sign-in service's own refusal comes first: it is not the wallet's doing)
  if (code === "disallowed_login_method" || has("not allowed", "not enabled")) return "Signing in with a wallet is not switched on for this build. Use email.";
  if (has("locked", "unlock")) return `${It} is locked. Unlock it, then try again.`;
  if (code === "-32002" || has("already pending", "already processing", "already open", "resource not available")) return `${It} already has a request open. Answer it or close it in ${it}'s own window, then try again.`;
  if (code === "4001" || has("reject", "declin", "denied", "cancel", "user closed", "window closed", "popup closed")) {
    return who?.during === "sign"
      ? `The sign-in message was not signed in ${it}, so nothing changed. It is not a transaction and costs nothing. Try again when you are ready.`
      : `The request was closed in ${it}, so nothing changed. If ${it} is locked, unlock it first, then try again.`;
  }
  if (code === "4100" || has("not been authorized", "unauthorized")) return `${It} has not allowed this site yet. Open ${it}, approve the connection, then try again.`;
  if (has("shared no account")) return `${It} shared no account. Open ${it}, choose an account, then try again.`;
  if (code === "unable_to_sign" || code === "-32601" || code === "-32000" || has("sign message", "signmessage", "not supported", "method not found")) return `${It} could not sign the sign-in message. Try another wallet, or email.`;
  if (who?.during === "service") return "The signature was not accepted by the sign-in service. Try again, or use email.";
  return `${It} did not connect. Open ${it}, unlock it if it asks, then try again.`;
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

/**
 * The two wallets the panel always names, installed or not (most Solana users have Phantom; Solflare is a partner of
 * the hackathon this was built for).
 *   get      the wallet's own download page
 *   browse   its "browse" link: https://<wallet>/…/browse/<url>?ref=<ref>, both URL-encoded, opens <url> inside the
 *            wallet app's own browser, where the wallet is present like an extension. From the wallets' documentation,
 *            read on 3 Dec 2026:
 *              Phantom   https://docs.phantom.com/phantom-deeplinks/other-methods/browse
 *                        (https://phantom.com/ul/browse/<url>?ref=<ref>; phantom.app is the former domain)
 *              Solflare  https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse
 *                        (https://solflare.com/ul/v1/browse/<url>?ref=<ref>)
 *            Both say the link is for a person to tap (or an app to handle), not to paste into a phone's browser.
 */
export const KNOWN_WALLETS = [
  { name: "Phantom", get: "https://phantom.com/download", browse: "https://phantom.com/ul/browse/" },
  { name: "Solflare", get: "https://www.solflare.com/download/", browse: "https://solflare.com/ul/v1/browse/" },
] as const;
export type KnownWallet = (typeof KNOWN_WALLETS)[number]["name"];

/** the link that opens `page` inside that wallet's own browser. `origin`: this site, which the wallet is told is asking */
export function browseLink(wallet: KnownWallet, page: string, origin: string): string {
  const k = KNOWN_WALLETS.find((x) => x.name === wallet)!;
  return `${k.browse}${encodeURIComponent(page)}?ref=${encodeURIComponent(origin)}`;
}

/** the page to hand to a wallet's browser: this one, without what its address carries only for this tab (a sign-in's
 *  way back, a test flag) */
export const pageToOpen = (at: { origin: string; pathname: string }) => at.origin + at.pathname;

/** a phone or a tablet, where wallets are apps and not extensions (an iPad says it is a Mac; a Mac has no touch screen) */
export function looksLikePhone(userAgent: string, touchPoints: number): boolean {
  if (/android|iphone|ipod|ipad|mobile/i.test(userAgent)) return true;
  return /macintosh/i.test(userAgent) && touchPoints > 1;
}

/**
 * One line of the wallet panel:
 *   connect   the wallet is in this browser: the row signs in with it
 *   get       a known wallet that is not installed, on a computer: a link to where it is had
 *   open      a known wallet that is not present, on a phone: a link that opens this page inside its app
 */
export type WalletRow<W> = { kind: "connect"; name: string; wallet: W } | { kind: "get"; name: KnownWallet; href: string } | { kind: "open"; name: KnownWallet; href: string };

/** The panel's lines: Phantom and Solflare always, each doing what it can here, then any other wallet that was found. */
export function walletRows<W extends AnyWallet>(detected: readonly W[], here: { phone: boolean; page: string; origin: string }): WalletRow<W>[] {
  const found = walletChoices(detected);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
  const rows: WalletRow<W>[] = KNOWN_WALLETS.map((k) => {
    const w = found.find((x) => same(x.name, k.name));
    if (w) return { kind: "connect", name: k.name, wallet: w };
    return here.phone ? { kind: "open", name: k.name, href: browseLink(k.name, here.page, here.origin) } : { kind: "get", name: k.name, href: k.get };
  });
  for (const w of found) if (!KNOWN_WALLETS.some((k) => same(w.name, k.name))) rows.push({ kind: "connect", name: w.name, wallet: w });
  return rows;
}

/** bytes as base64 (the sign-in service takes a wallet's signature that way) */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
