"use client";
// For a visitor who is not signed in: one slim line under the header saying where this runs and what it costs
// (nothing), with the way in. It can be put away for the rest of the tab's life. The line is true for each build.
import { useEffect, useState } from "react";
import { CLIENT_MODE } from "@/lib/client/mode";
import { PRIVY, requestSignIn, useSession } from "@/lib/session";

const KEY = "abhaya-signed-out-banner";

/** whether this browser looks signed in before the session has said so (so the line does not flash for someone who is) */
function looksSignedIn(): boolean {
  try {
    return !!(localStorage.getItem("privy:token") || localStorage.getItem("privy:refresh_token") || localStorage.getItem("abhaya-session-devnet-v1") || localStorage.getItem("abhaya-session-v1"));
  } catch {
    return false;
  }
}

export function SignedOutBanner() {
  const session = useSession();
  // what this browser says, asked once after mount (nothing is drawn on the server)
  const [seen, setSeen] = useState<{ away: boolean; hint: boolean } | null>(null);
  useEffect(() => {
    let away = false;
    try {
      away = sessionStorage.getItem(KEY) === "1";
    } catch {}
    setSeen({ away, hint: looksSignedIn() });
  }, []);

  if (!seen || seen.away || session.status === "in") return null;
  // (still finding out, and there are signs of an earlier session: wait rather than flash the line)
  if (session.status === "loading" && seen.hint) return null;
  // (a devnet build with no sign-in service has nothing to offer here: the line alone would be noise)
  const canSignIn = CLIENT_MODE !== "devnet" || PRIVY;
  if (!canSignIn) return null;

  return (
    <div className="border-b border-rule bg-raised">
      <div className="wrap flex items-center gap-4 py-2 text-[13px] leading-snug">
        <p className="min-w-0 flex-1 text-fg-2 sm:text-center">
          {CLIENT_MODE === "devnet" ? "Abhaya runs on Solana devnet with test USDC." : "Nothing here is real money: the market and your account are simulated in this browser."}{" "}
          <button type="button" onClick={requestSignIn} className="ulink font-medium text-fg">
            Sign in to start
          </button>
        </p>
        <button
          type="button"
          aria-label="Hide this line"
          onClick={() => {
            try {
              sessionStorage.setItem(KEY, "1");
            } catch {}
            setSeen({ ...seen, away: true });
          }}
          className="-m-2 shrink-0 p-2 text-fg-2 transition-colors duration-150 ease-out hover:text-fg"
        >
          <svg aria-hidden viewBox="0 0 12 12" className="size-[11px]" fill="none" stroke="currentColor" strokeWidth="1.3">
            <path d="M1.5 1.5l9 9M10.5 1.5l-9 9" />
          </svg>
        </button>
      </div>
    </div>
  );
}
