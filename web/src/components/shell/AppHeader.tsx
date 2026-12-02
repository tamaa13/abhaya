"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/lib/cx";
import { AccountCluster } from "./AccountCluster";
import { Wordmark } from "./Wordmark";

const NAV = [
  { href: "/trade/sol", match: "/trade", label: "Trade" },
  // (the contracts behind Protect; it was "Predict", and /predict still leads here)
  { href: "/markets", match: "/markets", label: "Markets" },
  { href: "/portfolio", match: "/portfolio", label: "Portfolio" },
  { href: "/docs", match: "/docs", label: "Docs" },
];

/** The top of every app page: the name, the places, and your account. */
export function AppHeader() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-bg">
      <div className="wrap flex h-[var(--header-h)] items-center gap-5 sm:gap-10">
        <Link href="/" aria-label="Abhaya, home" className="-m-2 p-2">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]">
          <ul className="flex items-center gap-4 whitespace-nowrap py-2 text-[14px] tracking-[-0.005em] sm:gap-7">
            {NAV.map((n) => {
              const on = path.startsWith(n.match);
              return (
                // (on a phone the bar holds the three places of the app; the docs are a link on the landing and in its footer)
                <li key={n.href} className={n.match === "/docs" ? "max-sm:hidden" : undefined}>
                  <Link href={n.href} aria-current={on ? "page" : undefined} className={cx("nlink hover:text-fg", on ? "text-fg" : "text-fg-2")}>
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <AccountCluster />
      </div>
    </header>
  );
}
