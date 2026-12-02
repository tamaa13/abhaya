import path from "node:path";
import type { NextConfig } from "next";

// The app imports source that lives beside web/ in the repo:
//   @abhaya/shared            bots/shared/src: the margin engine's float mirror, fair value, ladders, schedule
//   @abhaya/bots/keeper/plan  the keeper's listing rules (which outcome markets exist)
//   @abhaya/bots/mm/quotes    the market maker's quote function (what the book looks like)
// Turbopack only resolves files under its root, so the root is the repo. tsconfig.json carries the same aliases.
const repo = path.resolve(import.meta.dirname, "..");

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingRoot: repo,
  turbopack: {
    root: repo,
    // (relative alias targets resolve from this folder, not from the root)
    resolveAlias: {
      "@abhaya/shared": "../bots/shared/src/index.ts",
      "@abhaya/bots/keeper/plan": "../bots/src/keeper/plan.ts",
      "@abhaya/bots/mm/quotes": "../bots/src/mm/quotes.ts",
    },
  },
};

export default config;
