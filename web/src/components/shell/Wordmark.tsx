import { cx } from "@/lib/cx";

/** The name, set heavy and tight, behind its mark: one candle (a wick and a body), in ink. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-[7px] text-[19px] font-bold leading-none tracking-[-0.045em] text-fg", className)}>
      <svg aria-hidden viewBox="0 0 10 18" className="h-[17px] w-[9.5px] shrink-0" fill="currentColor">
        <rect x="4.25" y="0" width="1.5" height="18" />
        <rect x="0.75" y="4.5" width="8.5" height="9" />
      </svg>
      Abhaya
    </span>
  );
}
