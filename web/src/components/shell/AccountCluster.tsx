"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Label, Status } from "@/components/ui";
import { CLIENT_MODE, client, useAccount, useChainStale } from "@/lib/client";
import { shortAddr, usd } from "@/lib/format";
import { usePrices } from "@/lib/prices/store";
import { PRIVY, SIGN_IN_EVENT, signIn, signInTestWallet, signOut, useSession } from "@/lib/session";

/** The header's right side: the network, the USDC in your wallet, the faucet, and who you are. */
export function AccountCluster() {
  const session = useSession();
  const account = useAccount();
  const prices = usePrices();
  const chainStale = useChainStale();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ask = () => setOpen(true);
    window.addEventListener(SIGN_IN_EVENT, ask);
    return () => window.removeEventListener(SIGN_IN_EVENT, ask);
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const drip = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await client.faucet();
    } catch {
      // (the ticket explains a refused faucet; here the balance simply does not change)
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <div ref={box} className="relative flex shrink-0 items-center gap-4 sm:gap-6">
      {/* which world this build is in: the program on devnet, or the demo whose venue and account are simulated in the browser */}
      <Status tone={(CLIENT_MODE === "devnet" ? chainStale : prices.stale) ? "bad" : "ok"} className="max-md:hidden">
        <span title={CLIENT_MODE === "devnet" ? "Reading and writing the program on Solana devnet." : "Demo: live prices, but the venue and your account are simulated in this browser. Nothing is sent to Solana."}>{CLIENT_MODE === "devnet" ? "Devnet" : "Demo"}</span>
      </Status>
      {session.status === "in" && (
        <>
          <span className="tabular text-[14px] text-fg max-sm:hidden">
            {usd(account.wallet, true)} <span className="text-fg-2">in wallet</span>
          </span>
          <button type="button" onClick={drip} disabled={busy} className="ulink text-[14px] text-fg disabled:opacity-50">
            {busy ? "Sending…" : "Faucet"}
          </button>
        </>
      )}
      {session.status === "in" ? (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="nlink font-mono text-[13px] text-fg">
          {shortAddr(session.address ?? "")}
        </button>
      ) : (
        <Button variant="line" small onClick={() => setOpen((v) => !v)} aria-expanded={open} disabled={session.status === "loading"}>
          Sign in
        </Button>
      )}
      {open && (
        <div className="enter absolute right-0 top-[calc(100%+14px)] z-50 w-[min(340px,calc(100vw-32px))] border border-rule-strong bg-raised p-5">
          {session.status === "in" ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <Label>Signed in</Label>
                <span className="text-[15px] text-fg">{session.label}</span>
                <span className="break-all font-mono text-[12px] leading-relaxed text-fg-2">{session.address}</span>
              </div>
              <p className="text-[13px] leading-snug text-fg-2">
                {session.kind === "demo"
                  ? "Demo session: this address is a placeholder kept in your browser, and nothing is sent to Solana."
                  : session.kind === "privy"
                    ? "Your Solana wallet on devnet. It holds test funds only, and fees are paid for it."
                    : "A devnet wallet made in this browser and kept in it. It holds test funds only; fees are paid for it."}
              </p>
              <Button
                variant="line"
                full
                onClick={() => {
                  signOut();
                  setOpen(false);
                }}
              >
                Sign out
              </Button>
            </div>
          ) : (
            <SignIn onDone={() => setOpen(false)} />
          )}
        </div>
      )}
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  // devnet: Privy when it is configured (email, or Phantom / Solflare), and a test wallet made in this browser
  if (CLIENT_MODE === "devnet") {
    const testWallet = async () => {
      setBusy(true);
      await signInTestWallet();
      onDone();
    };
    return (
      <div className="flex flex-col gap-4">
        {PRIVY ? (
          <>
            <Button
              full
              arrow
              onClick={() => {
                onDone();
                void signIn();
              }}
            >
              Continue with Google, email or a wallet
            </Button>
            <p className="text-[13px] leading-snug text-fg-2">With an email you get a Solana wallet on devnet, made for you: no extension, no seed phrase, no SOL needed for fees. Phantom and Solflare connect here too.</p>
            <button type="button" onClick={testWallet} disabled={busy} className="ulink self-start text-[13px] text-fg-2 hover:text-fg disabled:opacity-50">
              {busy ? "Making a test wallet…" : "Or use a test wallet kept in this browser"}
            </button>
          </>
        ) : (
          <>
            <Button full arrow disabled={busy} onClick={testWallet}>
              {busy ? "Making your wallet…" : "Continue with a test wallet"}
            </Button>
            <p className="text-[13px] leading-snug text-fg-2">A Solana devnet wallet is made in this browser and kept in it. No extension, no seed phrase, no SOL: fees are paid for you. It only ever holds test funds.</p>
          </>
        )}
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void signIn(email.trim());
        onDone();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor="signin-email" className="label text-fg-2">
          Email
        </label>
        <input
          id="signin-email"
          type="email"
          autoComplete="email"
          autoFocus
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-11 border border-rule-strong bg-transparent px-3 text-[15px] text-fg placeholder:text-fg-3 focus:border-fg focus:outline-none"
        />
      </div>
      <Button type="submit" full arrow>
        Continue with email
      </Button>
      <p className="text-[13px] leading-snug text-fg-2">
        You get a Solana wallet on devnet, made for you. No extension, no seed phrase, no SOL needed for fees. Solflare and Phantom connect here too once wallet login is switched on.
      </p>
    </form>
  );
}
