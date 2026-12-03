import path from "node:path";
import type { NextConfig } from "next";

// The app imports source that lives beside web/ in the repo:
//   @abhaya/shared            bots/shared/src: the margin engine's float mirror, fair value, ladders, schedule
//   @abhaya/bots/keeper/plan  the keeper's listing rules (which outcome markets exist)
//   @abhaya/bots/mm/quotes    the market maker's quote function (what the book looks like)
//   @abhaya/program/idl(.json) program/client/src/idl: the program's IDL and its generated type
// Turbopack only resolves files under its root, so the root is the repo. tsconfig.json carries the same aliases.
// (Only the IDL is imported from the program client, not its index.ts: that file imports @solana/web3.js, which
// cannot be resolved from outside web/. The few PDA seeds and enum codes it also holds are in src/lib/chain/program.ts,
// with a test that fails if the two drift apart.)
const repo = path.resolve(import.meta.dirname, "..");

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // (a second dev server, say one on devnet beside the mock one, needs its own build folder)
  distDir: process.env.ABHAYA_DIST_DIR || ".next",
  outputFileTracingRoot: repo,
  // (the page that lists the outcome contracts was "Predict" until 3 Dec 2026; old links still arrive)
  async redirects() {
    return [
      { source: "/predict", destination: "/markets", permanent: false },
      { source: "/predict/:path*", destination: "/markets", permanent: false },
    ];
  },
  // (the hero's film is about 230 small frames that only change when the film is rendered again: let browsers keep them)
  async headers() {
    return [{ source: "/hero/film/:set/:frame", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] }];
  },
  turbopack: {
    root: repo,
    // (relative alias targets resolve from this folder, not from the root)
    resolveAlias: {
      "@abhaya/shared": "../bots/shared/src/index.ts",
      "@abhaya/bots/keeper/plan": "../bots/src/keeper/plan.ts",
      "@abhaya/bots/mm/quotes": "../bots/src/mm/quotes.ts",
      "@abhaya/program/idl.json": "../program/client/src/idl/abhaya.json",
      "@abhaya/program/idl": "../program/client/src/idl/abhaya.ts",
      // (@anchor-lang/core's browser build mentions Node's fs in a helper this app never calls)
      fs: { browser: "./src/lib/chain/empty.ts" },
    },
  },
};

export default config;
