"use client";
import type { ComponentType, ReactNode } from "react";

// Privy is only part of the devnet build with an app id configured. The condition is spelled out on the environment
// variables so the bundler drops the import, and the whole SDK, from the mock build.
const PrivySession: ComponentType<{ children: ReactNode }> | null =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  process.env.NEXT_PUBLIC_ABHAYA_CLIENT === "devnet" && process.env.NEXT_PUBLIC_PRIVY_APP_ID ? (require("./PrivySession") as typeof import("./PrivySession")).PrivySession : null;

export function Providers({ children }: { children: ReactNode }) {
  return PrivySession ? <PrivySession>{children}</PrivySession> : <>{children}</>;
}
