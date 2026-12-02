"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Label, Status } from "@/components/ui";
import { faucet, summarize, useAccount } from "@/lib/account/mock";
import { shortAddr, usd } from "@/lib/format";
import { useNow } from "@/lib/now";
import { usePrices } from "@/lib/prices/store";
import { SIGN_IN_EVENT, signIn, signOut, useSession } from "@/lib/session";

/** The header's right side: the network, your free USDC, the faucet, and who you are. */
export function AccountCluster() {
  const session = useSession();
  const account = useAccount();
  const prices = usePrices();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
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

  const s = summarize(account, { SOL: prices.SOL?.price, BTC: prices.BTC?.price }, now);
  const drip = async () => {
    setBusy(true);
    try {
      await faucet();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={box} className="relative flex shrink-0 items-center gap-4 sm:gap-6">
      <Status tone={prices.mode === "replay" ? "idle" : prices.stale ? "bad" : "ok"} className="max-md:hidden">
        {prices.mode === "replay" ? "Replay" : "Devnet"}
      </Status>
      {session.status === "in" && (
        <>
          <span className="tabular text-[14px] text-fg max-sm:hidden">
            {usd(Math.max(0, s.free), true)} <span className="text-fg-2">free</span>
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
              {session.demo && <p className="text-[13px] leading-snug text-fg-2">Demo session: this address is a placeholder kept in your browser, and nothing is sent to Solana yet.</p>}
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
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        signIn(email.trim());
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
