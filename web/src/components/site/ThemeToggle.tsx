"use client";
// Light or dark, for the landing and the docs (the app is always dark). The choice is kept in this browser; the
// script in app/layout.tsx applies it before first paint. Both icons are in the markup and CSS shows one, so the
// server and the browser render the same thing whatever the choice.

const KEY = "abhaya-theme";

export function ThemeToggle({ className }: { className?: string }) {
  const flip = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme !== "dark";
    if (dark) root.dataset.theme = "dark";
    else delete root.dataset.theme;
    try {
      localStorage.setItem(KEY, dark ? "dark" : "light");
    } catch {}
  };
  return (
    <button type="button" onClick={flip} aria-label="Switch between light and dark" title="Light or dark" className={`inline-flex size-9 items-center justify-center text-fg-2 transition-colors duration-150 ease-out hover:text-fg ${className ?? ""}`}>
      {/* a moon while it is light, a sun while it is dark */}
      <svg aria-hidden viewBox="0 0 16 16" className="size-4 dark:hidden" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
        <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" />
      </svg>
      <svg aria-hidden viewBox="0 0 16 16" className="hidden size-4 dark:block" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="square">
        <circle cx="8" cy="8" r="2.9" />
        <path d="M8 1.2v1.6M8 13.2v1.6M1.2 8h1.6M13.2 8h1.6M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M3.2 12.8l1.1-1.1M11.7 4.3l1.1-1.1" />
      </svg>
    </button>
  );
}
