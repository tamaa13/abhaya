import type { CSSProperties } from "react";
import { cx } from "@/lib/cx";

/** Words that rise letter by letter from behind their own baseline. `delay` in ms, before the first letter. */
export function Rise({ text, delay = 0, className, by = "letter" }: { text: string; delay?: number; className?: string; by?: "letter" | "word" }) {
  const words = text.split(" ");
  let n = 0;
  return (
    <span className={className} aria-label={text} role="text">
      {words.map((w, wi) => (
        <span key={wi} aria-hidden className="inline-block whitespace-nowrap">
          {by === "word" ? (
            <span className="rise" style={{ "--i": n++ * 3, "--d": `${delay}ms` } as CSSProperties}>
              <span>{w}</span>
            </span>
          ) : (
            w.split("").map((ch, ci) => (
              <span key={ci} className={cx("rise")} style={{ "--i": n++, "--d": `${delay}ms` } as CSSProperties}>
                <span>{ch}</span>
              </span>
            ))
          )}
          {wi < words.length - 1 && " "}
        </span>
      ))}
    </span>
  );
}
