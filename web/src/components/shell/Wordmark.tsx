import { cx } from "@/lib/cx";

/** The name, set heavy and tight. (A drawn mark joins it once the hero concept is picked.) */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cx("text-[19px] font-bold leading-none tracking-[-0.045em] text-fg", className)}>Abhaya</span>;
}
