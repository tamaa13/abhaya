// The sign-in modal's plain logic: failures in plain words, what is accepted as an email and a code, which wallets
// are offered, and when the hidden test-wallet button shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { KNOWN_WALLETS, browseLink, cleanCode, explainSignIn, looksLikePhone, pageToOpen, testWalletAllowed, toBase64, validEmail, walletChoices, walletRows } from "./signin";

/** an error shaped like the sign-in SDK's: a message, its own code, sometimes an HTTP status */
const sdk = (message: string, privyErrorCode?: string, status?: number) => Object.assign(new Error(message), { privyErrorCode, status });

test("sign-in: a wrong, an expired and an over-tried code are told apart, in plain words", () => {
  assert.match(explainSignIn(sdk("Invalid email and code combination", "invalid_credentials", 401), "code"), /not right/);
  assert.match(explainSignIn(sdk("Invalid data", "invalid_data", 400), "code"), /not right/);
  assert.match(explainSignIn(sdk("The code has expired"), "code"), /expired/);
  assert.match(explainSignIn(sdk("Too many requests", "too_many_requests", 429), "code"), /Ask for a new one/);
  assert.match(explainSignIn(sdk("something else entirely"), "code"), /could not be checked/);
});

test("sign-in: sending a code, and what stops it", () => {
  assert.match(explainSignIn(sdk("Invalid email address", "invalid_data"), "send"), /does not look like an email/);
  assert.match(explainSignIn(sdk("no plus", "disallowed_plus_email"), "send"), /plus sign/);
  assert.match(explainSignIn(sdk("nope", "disallowed_login_method"), "send"), /not switched on/);
  assert.match(explainSignIn(sdk("Too many requests", "too_many_requests"), "send"), /Wait a minute/);
  assert.match(explainSignIn(new TypeError("Failed to fetch"), "send"), /cannot be reached/);
  assert.match(explainSignIn(sdk("limit", "max_accounts_reached"), "send"), /limit of accounts/);
  assert.match(explainSignIn(undefined, "send"), /could not be sent/);
});

test("sign-in: Google cancelled, blocked or not switched on", () => {
  assert.match(explainSignIn(sdk("User denied", "oauth_user_denied"), "google"), /cancelled/);
  assert.match(explainSignIn(sdk("exited", "exited_auth_flow"), "google"), /cancelled/);
  assert.match(explainSignIn(sdk("Popup was blocked by the browser"), "google"), /blocked the Google window/);
  assert.match(explainSignIn(sdk("Login with Google not allowed", "disallowed_login_method"), "google"), /not switched on/);
  assert.match(explainSignIn(sdk("boom", "oauth_unexpected"), "google"), /did not complete/);
  // a bare code, as the SDK's event callbacks give it
  assert.match(explainSignIn("exited_auth_flow", "google"), /cancelled/);
  assert.match(explainSignIn("oauth_user_denied", "google"), /cancelled/);
  assert.match(explainSignIn("too_many_requests", "google"), /Wait a minute/);
});

test("sign-in: a wallet that declines, is locked, or cannot sign", () => {
  assert.match(explainSignIn(Object.assign(new Error("User rejected the request."), { code: 4001 }), "wallet"), /closed in the wallet/);
  assert.match(explainSignIn(sdk("Wallet is locked"), "wallet"), /locked/);
  assert.match(explainSignIn(sdk("x", "unable_to_sign"), "wallet"), /could not sign/);
  assert.match(explainSignIn({}, "wallet"), /did not connect/);
  // the service refusing wallet sign-in is said as that, not as the wallet failing
  assert.match(explainSignIn(sdk("Login with solana wallet not allowed", "disallowed_login_method", 403), "wallet"), /not switched on/);
});

test("sign-in: a wallet's failure names the wallet and says what is known, no more", () => {
  // Phantom's documented answers (docs.phantom.com/solana/errors), as its provider gives them: a code and a message
  const phantom = (code: number, message: string) => ({ code, message });
  const rejected = phantom(4001, "User rejected the request.");
  // closing the connect window and closing the unlock window give the same answer: it is said as a closed request,
  // with unlocking as something to try, never as "locked"
  const atConnect = explainSignIn(rejected, "wallet", { wallet: "Phantom", during: "connect" });
  assert.equal(atConnect, "The request was closed in Phantom, so nothing changed. If Phantom is locked, unlock it first, then try again.");
  assert.ok(!/^Phantom is locked/.test(atConnect));
  // the same answer while it was asked to sign: the message was not signed
  assert.equal(explainSignIn(rejected, "wallet", { wallet: "Phantom", during: "sign" }), "The sign-in message was not signed in Phantom, so nothing changed. It is not a transaction and costs nothing. Try again when you are ready.");
  // "locked" only when the wallet's own words say so
  assert.equal(explainSignIn(new Error("Wallet is locked"), "wallet", { wallet: "Solflare", during: "connect" }), "Solflare is locked. Unlock it, then try again.");
  // its approval window is already open for an earlier request
  assert.match(explainSignIn(phantom(-32002, "Requested resource not available"), "wallet", { wallet: "Phantom", during: "connect" }), /^Phantom already has a request open\./);
  assert.match(explainSignIn(phantom(4100, "The requested method and/or account has not been authorized by the user."), "wallet", { wallet: "Phantom", during: "sign" }), /^Phantom has not allowed this site yet\./);
  assert.match(explainSignIn(phantom(-32000, "Invalid input"), "wallet", { wallet: "Phantom", during: "sign" }), /^Phantom could not sign the sign-in message\./);
  assert.match(explainSignIn(new Error("the wallet shared no account"), "wallet", { wallet: "Backpack", during: "connect" }), /^Backpack shared no account\./);
  // the wallet did its part and the sign-in service did not take the signature
  assert.match(explainSignIn(sdk("Invalid signature", "invalid_data", 400), "wallet", { wallet: "Phantom", during: "service" }), /not accepted by the sign-in service/);
  assert.match(explainSignIn(new TypeError("Failed to fetch"), "wallet", { wallet: "Phantom", during: "service" }), /cannot be reached/);
  // anything else: what to try, with the wallet's name
  assert.equal(explainSignIn(phantom(-32603, "Internal error"), "wallet", { wallet: "Phantom", during: "connect" }), "Phantom did not connect. Open Phantom, unlock it if it asks, then try again.");
});

test("sign-in: no failure repeats what the error said or what was typed", () => {
  const secretish = "person@example.com 482913 at 10.0.0.7";
  for (const step of ["send", "code", "google", "wallet"] as const) {
    const said = explainSignIn(sdk(`Request failed for ${secretish}`), step);
    assert.ok(!said.includes("person@example.com") && !said.includes("482913") && !said.includes("10.0.0.7"), said);
    assert.ok(said.endsWith("."), "a whole sentence");
  }
});

test("sign-in: what counts as an email, and what a code field keeps", () => {
  assert.equal(validEmail("  ada@example.org "), true);
  assert.equal(validEmail("ada@example"), false);
  assert.equal(validEmail("ada example@x.org"), false);
  assert.equal(validEmail(""), false);
  assert.equal(cleanCode("123 456"), "123456");
  assert.equal(cleanCode("Code: 1234567"), "123456");
  assert.equal(cleanCode("ab"), "");
});

test("sign-in: the test wallet is offered only with ?testwallet=1, now or earlier in the tab", () => {
  assert.equal(testWalletAllowed("", null), false);
  assert.equal(testWalletAllowed("?foo=1", null), false);
  assert.equal(testWalletAllowed("?testwallet=0", null), false);
  assert.equal(testWalletAllowed("?testwallet=1", null), true);
  assert.equal(testWalletAllowed("?a=b&testwallet=1", null), true);
  assert.equal(testWalletAllowed("", "1"), true);
  assert.equal(testWalletAllowed("", "yes"), false);
});

test("sign-in: wallets offered are browser wallets that can connect and sign on Solana, Phantom and Solflare first", () => {
  const can = { "standard:connect": {}, "solana:signMessage": {} };
  const list = [
    { name: "Backpack", features: can, chains: ["solana:mainnet"] },
    { name: "Privy", features: can, isPrivyWallet: true },
    { name: "Solflare", features: can, chains: ["solana:devnet"] },
    { name: "MetaMask", features: can, chains: ["eip155:1"] },
    { name: "ReadOnly", features: { "standard:connect": {} }, chains: ["solana:mainnet"] },
    { name: "Phantom", features: can, chains: ["solana:mainnet", "solana:devnet"] },
    { name: "Phantom", features: can, chains: ["solana:mainnet"] },
    { name: "WalletConnect", features: can, chains: ["solana:mainnet"] },
  ];
  assert.deepEqual(
    walletChoices(list).map((w) => w.name),
    ["Phantom", "Solflare", "Backpack"],
  );
  assert.deepEqual(walletChoices([]), []);
  // nothing installed: the service still lists its own wallet and WalletConnect, and neither is offered
  assert.deepEqual(walletChoices([list[1], list[7]]), []);
});

test("sign-in: Phantom and Solflare are always in the wallet panel, each doing what it can here", () => {
  const can = { "standard:connect": {}, "solana:signMessage": {} };
  const phantom = { name: "Phantom", features: can, chains: ["solana:mainnet"] };
  const solflare = { name: "Solflare", features: can, chains: ["solana:mainnet"] };
  const backpack = { name: "Backpack", features: can, chains: ["solana:mainnet"] };
  const desk = { phone: false, page: "https://abhaya.example/trade/sol", origin: "https://abhaya.example" };
  const phone = { ...desk, phone: true };

  // a computer with no wallet: both named, each with where to get it
  assert.deepEqual(walletRows([], desk), [
    { kind: "get", name: "Phantom", href: "https://phantom.com/download" },
    { kind: "get", name: "Solflare", href: "https://www.solflare.com/download/" },
  ]);
  // one installed: it connects, the other is still offered; any other wallet found comes after the two
  assert.deepEqual(walletRows([backpack, solflare], desk), [
    { kind: "get", name: "Phantom", href: "https://phantom.com/download" },
    { kind: "connect", name: "Solflare", wallet: solflare },
    { kind: "connect", name: "Backpack", wallet: backpack },
  ]);
  assert.deepEqual(
    walletRows([solflare, phantom], desk).map((r) => r.kind + " " + r.name),
    ["connect Phantom", "connect Solflare"],
  );
  // a phone's own browser: links that open this page inside each wallet's app
  assert.deepEqual(walletRows([], phone), [
    { kind: "open", name: "Phantom", href: "https://phantom.com/ul/browse/https%3A%2F%2Fabhaya.example%2Ftrade%2Fsol?ref=https%3A%2F%2Fabhaya.example" },
    { kind: "open", name: "Solflare", href: "https://solflare.com/ul/v1/browse/https%3A%2F%2Fabhaya.example%2Ftrade%2Fsol?ref=https%3A%2F%2Fabhaya.example" },
  ]);
  // inside Phantom's own browser on a phone: Phantom is there and connects
  assert.deepEqual(
    walletRows([phantom], phone).map((r) => r.kind + " " + r.name),
    ["connect Phantom", "open Solflare"],
  );
  // what the service lists by itself (its own wallet, WalletConnect) is not an installed wallet
  assert.deepEqual(
    walletRows([{ name: "Privy", features: can, isPrivyWallet: true }, { name: "WalletConnect", features: can }], desk).map((r) => r.kind),
    ["get", "get"],
  );
});

test("sign-in: the links that open a page inside a wallet's browser, as the wallets document them", () => {
  // https://docs.phantom.com/phantom-deeplinks/other-methods/browse: its own example
  assert.equal(
    browseLink("Phantom", "https://magiceden.io/item-details/8yjN8iRuoiYiKW487cnW9vn6mLBR5E8aCNKsBRmTP9vN", "https://magiceden.io"),
    "https://phantom.com/ul/browse/https%3A%2F%2Fmagiceden.io%2Fitem-details%2F8yjN8iRuoiYiKW487cnW9vn6mLBR5E8aCNKsBRmTP9vN?ref=https%3A%2F%2Fmagiceden.io",
  );
  // https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse: https://solflare.com/ul/v1/browse/<url>?ref=<ref>
  assert.equal(browseLink("Solflare", "https://abhaya.example/markets", "https://abhaya.example"), "https://solflare.com/ul/v1/browse/https%3A%2F%2Fabhaya.example%2Fmarkets?ref=https%3A%2F%2Fabhaya.example");
  // the page handed over is this page without what its address carries for this tab only
  assert.equal(pageToOpen({ origin: "https://abhaya.example", pathname: "/trade/btc" }), "https://abhaya.example/trade/btc");
  for (const k of KNOWN_WALLETS) assert.ok(k.get.startsWith("https://") && k.browse.startsWith("https://") && k.browse.endsWith("/browse/"), k.name);
});

test("sign-in: a phone or a tablet is told from a computer", () => {
  assert.equal(looksLikePhone("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", 5), true);
  assert.equal(looksLikePhone("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36", 5), true);
  // an iPad says it is a Mac, and has a touch screen
  assert.equal(looksLikePhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", 5), true);
  assert.equal(looksLikePhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", 0), false);
  // a Windows laptop with a touch screen is still a computer: extensions live there
  assert.equal(looksLikePhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", 10), false);
});

test("sign-in: a signature goes out as base64", () => {
  assert.equal(toBase64(Uint8Array.from([0, 1, 2, 253, 254, 255])), "AAEC/f7/");
  assert.equal(toBase64(new Uint8Array(0)), "");
});
