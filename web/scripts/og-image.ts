// The link-preview image (src/app/opengraph-image.png, 1200 x 630), as an HTML page that scripts/og-image.py
// photographs. The landing's language: paper and ink, the Wordmark, the one-liner in the display face, one mono label,
// and the hero's motif from the same evidence (lib/evidence/oct10, through the landing's tape): SOL's five-minute
// candles on the evening of 10 Oct 2025 around the fall, the liquidation price without protection (dashed) that the
// wick goes through, and the one with protection (solid) that it never reaches.
//   pnpm exec tsx scripts/og-image.ts <out.html>     then     python3 scripts/og-image.py <out.html>
import { writeFileSync } from "node:fs";
import path from "node:path";
import { landingTape } from "../src/components/landing/tape";
import { night } from "../src/lib/evidence/oct10";

const t = landingTape(night("SOL"));
const font = (f: string) => `url("file://${path.resolve("src/fonts", f)}") format("woff2")`;

// the motif: from a little before the candle that first dips under the line to a little after the night's low
const from = Math.max(0, t.crash - 7);
const to = Math.min(t.five.length - 1, t.lowIndex + 6);
const bars = t.five.slice(from, to + 1);
const W = 404;
const H = 446;
const lo = t.covered - 6;
const hi = Math.max(...bars.map((b) => b[2])) + 2;
const y = (p: number) => ((hi - p) / (hi - lo)) * H;
const step = W / bars.length;
const body = Math.round(step * 0.56);
const candles = bars
  .map(([, o, h, l, c], i) => {
    const x = Math.round(i * step + step / 2);
    const up = c >= o;
    const top = y(Math.max(o, c));
    const ht = Math.max(2, Math.abs(y(o) - y(c)));
    return `<line x1="${x}" x2="${x}" y1="${y(h).toFixed(1)}" y2="${y(l).toFixed(1)}" stroke="#17171a" stroke-width="2"/><rect x="${x - body / 2}" y="${top.toFixed(1)}" width="${body}" height="${ht.toFixed(1)}" fill="${up ? "#f6f5f1" : "#17171a"}" stroke="#17171a" stroke-width="2"/>`;
  })
  .join("");
const motif = `<svg class="motif" viewBox="0 -2 ${W} ${H + 4}" width="${W}" height="${H + 4}">
  <line x1="0" x2="${W}" y1="${y(t.bare).toFixed(1)}" y2="${y(t.bare).toFixed(1)}" stroke="#17171a" stroke-width="2" stroke-dasharray="7 6"/>
  <line x1="0" x2="${W}" y1="${y(t.covered).toFixed(1)}" y2="${y(t.covered).toFixed(1)}" stroke="#17171a" stroke-width="2"/>
  ${candles}
</svg>`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=erode@400&display=block">
<style>
@font-face { font-family: "Apfel"; src: ${font("ApfelGrotezk-Fett.woff2")}; font-weight: 700; }
html, body { margin: 0; width: 1200px; height: 630px; background: #f6f5f1; color: #17171a; }
.frame { position: relative; width: 1200px; height: 630px; overflow: hidden; }
.mark { position: absolute; left: 72px; top: 66px; display: flex; align-items: center; gap: 14px; font: 700 46px/1 "Apfel"; letter-spacing: -0.045em; }
.mark svg { width: 23px; height: 41px; }
h1 { position: absolute; left: 72px; bottom: 132px; width: 640px; margin: 0; font: 400 78px/1.04 "Erode"; letter-spacing: -0.022em; }
.label { position: absolute; left: 72px; bottom: 66px; font: 400 18px/1 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(23, 23, 26, 0.68); }
.motif { position: absolute; right: 72px; top: 92px; }
</style></head><body><div class="frame">
<div class="mark"><svg viewBox="0 0 10 18" fill="#17171a"><rect x="4.25" y="0" width="1.5" height="18"/><rect x="0.75" y="4.5" width="8.5" height="9"/></svg>Abhaya</div>
<h1>Perps that don&rsquo;t get liquidated by a sudden wick.</h1>
<div class="label">Perps with protection, one margin account &middot; Solana</div>
${motif}
</div></body></html>`;

writeFileSync(process.argv[2], html);
console.log("wrote", process.argv[2], `(candles ${bars.length}, from the ${from}th five-minute candle; lines ${t.bare.toFixed(2)} and ${t.covered.toFixed(2)})`);
