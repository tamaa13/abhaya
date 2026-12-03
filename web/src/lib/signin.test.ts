// The sign-in modal's plain logic: failures in plain words, what is accepted as an email and a code, which wallets
// are offered, and when the hidden test-wallet button shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanCode, explainSignIn, testWalletAllowed, toBase64, validEmail, walletChoices } from "./signin";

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
  assert.match(explainSignIn(Object.assign(new Error("User rejected the request."), { code: 4001 }), "wallet"), /declined/);
  assert.match(explainSignIn(sdk("Wallet is locked"), "wallet"), /locked/);
  assert.match(explainSignIn(sdk("x", "unable_to_sign"), "wallet"), /could not sign/);
  assert.match(explainSignIn({}, "wallet"), /did not connect/);
  // the service refusing wallet sign-in is said as that, not as the wallet failing
  assert.match(explainSignIn(sdk("Login with solana wallet not allowed", "disallowed_login_method", 403), "wallet"), /not switched on/);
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

test("sign-in: a signature goes out as base64", () => {
  assert.equal(toBase64(Uint8Array.from([0, 1, 2, 253, 254, 255])), "AAEC/f7/");
  assert.equal(toBase64(new Uint8Array(0)), "");
});
