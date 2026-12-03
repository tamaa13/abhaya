import type { Viewport } from "next";
import { ViewTransition, type ReactNode } from "react";
import { AppHeader } from "@/components/shell/AppHeader";
import { Providers } from "@/components/shell/Providers";
import { SignedOutBanner } from "@/components/shell/SignedOutBanner";
import { SignInModal } from "@/components/shell/SignInModal";
import { StatusBanner } from "@/components/shell/StatusBanner";

export const viewport: Viewport = { themeColor: "#1a1a1d", colorScheme: "dark" };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      {/* (the app is always dark: data-theme here, whatever the document's is) */}
      <div data-app data-theme="dark" data-ground="paper" className="flex min-h-dvh flex-col">
        {/* (the first thing on the page, above the header: it scrolls away, the header stays) */}
        <SignedOutBanner />
        <AppHeader />
        <StatusBanner />
        <ViewTransition enter="page-in" exit="page-out" default="none">
          <main className="flex-1">{children}</main>
        </ViewTransition>
        {/* (a sibling of the header and the page: while it is open they are inert) */}
        <SignInModal />
      </div>
    </Providers>
  );
}
