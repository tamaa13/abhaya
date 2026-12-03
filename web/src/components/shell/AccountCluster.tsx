"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Label, Status } from "@/components/ui";
import { CLIENT_MODE, client, useAccount, useChainStale } from "@/lib/client";
import { shortAddr, usd } from "@/lib/format";
import { requestSignIn, signOut, useSession } from "@/lib/session";
import { CandleLoader, Skel } from "@/components/ui/Loading";

/** The header's right side: the network, the USDC in your wallet, the faucet, and who you are (or the way to sign in). */
export function AccountCluster() {
  const session = useSession();
  const account = useAccount();
  const chainStale = useChainStale();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const box = useRef<HTMLDivElement>(null);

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
      {/* where this build reads and writes: only said when it is the program on devnet (the other build, whose venue
          and account are simulated in the browser, carries no badge; its sign-in panel and the README say what it is) */}
      {CLIENT_MODE === "devnet" && (
        <Status tone={chainStale ? "bad" : "ok"} className="max-md:hidden">
          <span title="Reading and writing the program on Solana devnet.">Devnet</span>
        </Status>
      )}
      {session.status === "in" && (
        <>
          <span className="tabular text-[14px] text-fg max-sm:hidden">
            {/* (not read yet: a bar where the figure will be, not $0.00) */}
            {account.loading ? <Skel w="7ch" /> : usd(account.wallet, true)} <span className="text-fg-2">in wallet</span>
          </span>
          <button type="button" onClick={drip} disabled={busy} className="ulink text-[14px] text-fg disabled:opacity-50">
            Faucet
            {busy && <CandleLoader label="Sending test USDC" size={12} className="ml-1.5" />}
          </button>
        </>
      )}
      {session.status === "in" ? (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="nlink font-mono text-[13px] text-fg">
          {shortAddr(session.address ?? "")}
        </button>
      ) : (
        // (signing in is the modal's: components/shell/SignInModal.tsx)
        <Button variant="line" small onClick={requestSignIn} aria-haspopup="dialog" disabled={session.status === "loading"}>
          Sign in
        </Button>
      )}
      {open && session.status === "in" && (
        <div className="enter absolute right-0 top-[calc(100%+14px)] z-50 w-[min(340px,calc(100vw-32px))] border border-rule-strong bg-raised p-5">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Label>Signed in</Label>
              <span className="text-[15px] text-fg">{session.label}</span>
              <span className="break-all font-mono text-[12px] leading-relaxed text-fg-2">{session.address}</span>
            </div>
            <p className="text-[13px] leading-snug text-fg-2">
              {session.kind === "demo"
                ? "A practice account kept in this browser: the market and your account are simulated here, and nothing is sent to Solana."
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
        </div>
      )}
    </div>
  );
}
