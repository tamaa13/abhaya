"use client";
// The sign-in modal's body on the deployed build: Google, an email code, or a browser wallet, all through Privy's
// headless hooks, with no Privy screen in between. Loaded only in the devnet build with an app id (SignInModal.tsx
// requires it the way Providers.tsx requires the provider), so the SDK stays out of the other build.
//   Google   useLoginWithOAuth().initOAuth: the page leaves for Google and comes back signed in
//   email    useLoginWithEmail(): sendCode, then loginWithCode (five tries per code)
//   wallet   useStandardWallets() lists what is installed; the chosen one connects, signs a sign-in message
//            (useLoginWithSiws) and is signed in with that signature
// Once Privy says the user is in, PrivySession.tsx reports it to lib/session and the modal closes itself.

import { useLoginWithEmail, useLoginWithOAuth, useLoginWithSiws, usePrivy } from "@privy-io/react-auth";
import { useStandardWallets, type SolanaStandardWallet } from "@privy-io/react-auth/solana";
import { useEffect, useRef, useState } from "react";
import { signInTestWallet } from "@/lib/session";
import { cleanCode, explainSignIn, toBase64, validEmail, walletChoices, type SignInStep } from "@/lib/signin";
import { Box, Field, GoogleMark, Lede, NotNow, Or, Problem, Quiet, Small, Solid, Title, type BodyProps } from "./SignInParts";

/** seconds before another code may be asked for */
const AGAIN_AFTER = 20;

type Busy = null | "google" | "send" | "again" | "code" | "test" | { wallet: string };
type Trouble = { at: "google" | "email" | "code" | "wallet"; text: string } | null;

export function SignInPrivy({ titleId, notice, offerTestWallet, onClose }: BodyProps) {
  const [step, setStep] = useState<"start" | "code">("start");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [trouble, setTrouble] = useState<Trouble>(notice ? { at: "google", text: notice } : null);
  const [showWallets, setShowWallets] = useState(false);
  // signed in: Privy is making or finding the wallet, and the modal closes when the session has it
  const [done, setDone] = useState(false);
  const [wait, setWait] = useState(0);
  // set at the click itself, before React re-renders a disabled button: a double click cannot send twice
  const acting = useRef(false);
  const codeBox = useRef<HTMLInputElement>(null);

  // (nothing can be started before the sign-in service has loaded: a second or so after the page)
  const { ready } = usePrivy();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const { initOAuth } = useLoginWithOAuth();
  const { generateSiwsMessage, loginWithSiws } = useLoginWithSiws();
  const { ready: walletsReady, wallets } = useStandardWallets();
  const choices = walletChoices(wallets);

  // the seconds until another code may be asked for
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    if (step === "code") codeBox.current?.focus();
  }, [step]);

  /** one thing at a time */
  const run = async (what: Exclude<Busy, null>, at: NonNullable<Trouble>["at"], during: SignInStep, act: () => Promise<void>, keepBusy = false) => {
    if (acting.current) return;
    acting.current = true;
    setTrouble(null);
    setBusy(what);
    let failed = false;
    try {
      await act();
    } catch (e) {
      failed = true;
      setTrouble({ at, text: explainSignIn(e, during) });
    } finally {
      acting.current = false;
      if (failed || !keepBusy) setBusy(null);
    }
  };

  // (the page leaves for Google: the button stays busy until it does)
  const google = () => run("google", "google", "google", () => initOAuth({ provider: "google" }), true);

  const send = (again: boolean) => {
    const to = email.trim();
    if (!validEmail(to)) return setTrouble({ at: "email", text: "That does not look like an email address." });
    void run(again ? "again" : "send", again ? "code" : "email", "send", async () => {
      await sendCode({ email: to });
      setCode("");
      setStep("code");
      setWait(AGAIN_AFTER);
    });
  };

  const check = () => {
    if (code.length < 6) return setTrouble({ at: "code", text: "The code has six digits." });
    void run(
      "code",
      "code",
      "code",
      async () => {
        await loginWithCode({ code });
        setDone(true);
      },
      true,
    );
  };

  const connect = (w: SolanaStandardWallet) =>
    run(
      { wallet: w.name },
      "wallet",
      "wallet",
      async () => {
        const connecting = w.features["standard:connect"];
        const signing = w.features["solana:signMessage"];
        if (!connecting || !signing) throw new Error("not supported");
        const account = (await connecting.connect()).accounts[0] ?? w.accounts[0];
        if (!account) throw new Error("the wallet shared no account");
        // the wallet shows this message and signs it: that signature is the sign-in (no transaction, no fee)
        const message = await generateSiwsMessage({ address: account.address });
        const [signed] = await signing.signMessage({ account, message: new TextEncoder().encode(message) });
        await loginWithSiws({ message, signature: toBase64(signed.signature), walletClientType: w.name.toLowerCase() });
        setDone(true);
      },
      true,
    );

  const testWallet = () =>
    run("test", "wallet", "wallet", async () => {
      await signInTestWallet();
    });

  const idle = ready && busy === null && !done;
  const walletBusy = busy !== null && typeof busy === "object" ? busy.wallet : null;

  if (step === "code")
    return (
      <>
        <Title id={titleId} />
        <Lede>
          Enter the 6-digit code we sent to <span className="break-all text-fg">{email.trim()}</span>.
        </Lede>
        <form
          noValidate
          className="mt-6 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <Field
            inputRef={codeBox}
            id="signin-code"
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            placeholder="000000"
            value={code}
            disabled={done}
            onChange={(e) => {
              setCode(cleanCode(e.target.value));
              if (trouble?.at === "code") setTrouble(null);
            }}
            className="tabular font-mono tracking-[0.3em]"
            aria-describedby={trouble?.at === "code" ? "signin-trouble" : undefined}
          />
          <span id="signin-trouble" className="empty:hidden">
            <Problem>{trouble?.at === "code" ? trouble.text : null}</Problem>
          </span>
          <Solid type="submit" disabled={!idle}>
            {done ? "Signed in. Setting up your wallet…" : busy === "code" ? "Checking the code…" : "Sign in"}
          </Solid>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <Quiet
              disabled={!idle}
              onClick={() => {
                setStep("start");
                setCode("");
                setTrouble(null);
              }}
            >
              Use another email
            </Quiet>
            <Quiet disabled={!idle || wait > 0} onClick={() => send(true)}>
              {busy === "again" ? "Sending the code…" : wait > 0 ? `Send the code again (in ${wait} s)` : "Send the code again"}
            </Quiet>
          </div>
        </form>
        <NotNow onClose={onClose} />
        <Small>The code is good for a few minutes and for five tries. We use your email only to run your account.</Small>
      </>
    );

  return (
    <>
      <Title id={titleId} />
      <Lede>Nothing to install: we set up a Solana wallet for you and pay the network fees.</Lede>

      <div className="mt-6 flex flex-col gap-3">
        <Box onClick={google} disabled={!idle}>
          <GoogleMark />
          {busy === "google" ? "Opening Google…" : "Continue with Google"}
        </Box>
        <Problem>{trouble?.at === "google" ? trouble.text : null}</Problem>
      </div>

      <Or />

      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(false);
        }}
      >
        <Field
          id="signin-email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (trouble?.at === "email") setTrouble(null);
          }}
        />
        <Problem>{trouble?.at === "email" ? trouble.text : null}</Problem>
        <Solid type="submit" disabled={!idle}>
          {busy === "send" ? "Sending the code…" : "Email me a code"}
        </Solid>
      </form>

      <div className="mt-3 flex flex-col gap-3">
        <Box onClick={() => setShowWallets((v) => !v)} aria-expanded={showWallets} aria-controls="signin-wallets" disabled={!idle && walletBusy === null}>
          Connect a wallet
        </Box>
        {showWallets && (
          <div id="signin-wallets" className="flex flex-col gap-2">
            {!walletsReady ? (
              <p className="text-[14px] leading-snug text-fg-2">Looking for wallets in this browser…</p>
            ) : choices.length === 0 ? (
              <p className="text-[14px] leading-snug text-fg-2">No Solana wallet was found in this browser. Phantom and Solflare are browser extensions: with one installed and unlocked, it is listed here.</p>
            ) : (
              <ul className="grid border-l border-t border-rule" style={{ gridTemplateColumns: `repeat(${Math.min(choices.length, 2)}, minmax(0, 1fr))` }}>
                {choices.map((w) => (
                  <li key={w.name} className="border-b border-r border-rule">
                    <button type="button" disabled={!idle} onClick={() => void connect(w)} className="flex h-12 w-full items-center px-4 text-left text-[15px] font-medium text-fg transition-colors duration-150 ease-out enabled:hover:bg-hover disabled:opacity-50">
                      {walletBusy === w.name ? (done ? `${w.name}: signed in…` : `Waiting for ${w.name}…`) : w.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {choices.length > 0 && <p className="text-[13px] leading-snug text-fg-2">The wallet asks you to sign a message. It is not a transaction and costs nothing.</p>}
          </div>
        )}
        <Problem>{trouble?.at === "wallet" ? trouble.text : null}</Problem>
        {offerTestWallet && (
          <Box onClick={testWallet} disabled={!idle}>
            {busy === "test" ? "Making a test wallet…" : "Use a test wallet kept in this browser"}
          </Box>
        )}
      </div>

      <NotNow onClose={onClose} />
      <Small>We use your email only to run your account.</Small>
    </>
  );
}

/**
 * Always mounted (the modal is not, between openings): Google sends the visitor away and back, and when it comes back
 * with a problem there is no open modal to say so. This watches for that and asks the modal to open with the reason.
 */
export function OAuthReturn({ onProblem }: { onProblem: (text: string) => void }) {
  const { state } = useLoginWithOAuth();
  // (only a page that was opened by Google's way back: its address carries Privy's oauth parameters)
  const [returning] = useState(() => typeof window !== "undefined" && /[?&]privy_oauth_/.test(window.location.search));
  const told = useRef(false);
  useEffect(() => {
    if (!returning || told.current || state.status !== "error") return;
    told.current = true;
    onProblem(explainSignIn(state.error, "google"));
  }, [returning, state, onProblem]);
  return null;
}
