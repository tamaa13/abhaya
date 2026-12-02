import { cx } from "@/lib/cx";

const DIGITS = "0123456789";

/** A number whose digits roll to their new value, each in its own column. Give it formatted text ("72.38"). */
export function Odometer({ value, className, still = false }: { value: string; className?: string; still?: boolean }) {
  // (`still`: the value changes many times a second, as in a replay at speed, so the digits switch without rolling)
  // (keyed from the right, so the units column stays the units column when the number gains a digit)
  const chars = value.split("");
  return (
    <span className={cx("tabular inline-flex overflow-clip leading-none", className)} aria-label={value} role="text">
      {chars.map((c, i) => {
        const key = chars.length - i;
        const d = DIGITS.indexOf(c);
        if (d < 0)
          return (
            <span key={`s${key}`} aria-hidden>
              {c}
            </span>
          );
        return (
          <span key={`d${key}`} aria-hidden className="relative inline-block h-[1em] overflow-clip">
            <span className="invisible">{c}</span>
            <span className={cx("absolute left-0 top-0 flex flex-col", !still && "transition-transform duration-[700ms] ease-out")} style={{ transform: `translateY(${-d}em)` }}>
              {DIGITS.split("").map((n) => (
                <span key={n} className="h-[1em]">
                  {n}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
