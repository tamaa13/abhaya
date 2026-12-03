// The history sources with canned answers: what each is asked, and what its answer becomes. (Coinbase cannot be
// reached from the machine this was written on, so its path is checked here against the shape its API documents:
// rows of [time s, low, high, open, close, volume], newest first, at most 300 a request.)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle } from "@/lib/prices/timeframes";
import { WANT, candleSources, fromLine, usable } from "./candles";

const H = 3600_000;
const NOW = Date.UTC(2026, 11, 3, 3, 30);

/** a fake upstream: remembers what it was asked and answers from a function */
function upstream(answer: (url: string) => unknown) {
  const asked: string[] = [];
  const get = async (url: string) => {
    asked.push(url);
    return answer(url);
  };
  return { asked, sources: candleSources(get, () => NOW) };
}
const named = (s: ReturnType<typeof candleSources>, name: string) => [...s.exchanges, ...s.feeds].find((x) => x.name === name)!;

test("Coinbase: the newest page is asked plainly, an older one by its exact span, and rows become candles oldest first", async () => {
  const rows = [
    [1796268600, 70.9, 71.3, 71.0, 71.2, 1500],
    [1796267700, 70.8, 71.1, 70.9, 71.0, 1200],
  ];
  const up = upstream(() => rows);
  const cb = named(up.sources, "Coinbase");
  const latest = await cb.read("SOL", "15m", null);
  assert.equal(up.asked[0], "https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=900");
  // [time ms, open, high, low, close], oldest first
  assert.deepEqual(latest, [
    [1796267700000, 70.9, 71.1, 70.8, 71.0],
    [1796268600000, 71.0, 71.3, 70.9, 71.2],
  ]);
  const before = Date.UTC(2026, 10, 30);
  await cb.read("BTC", "1D", before);
  const u = new URL(up.asked[1]);
  assert.equal(u.pathname, "/products/BTC-USD/candles");
  assert.equal(u.searchParams.get("granularity"), "86400");
  // 300 days ending just before the time asked: never more than Coinbase gives in one answer
  assert.equal(u.searchParams.get("end"), new Date(before - 1000).toISOString());
  assert.equal(u.searchParams.get("start"), new Date(before - WANT * 86400_000).toISOString());
});

test("Coinbase has no 4-hour candles: two pages of its hourly ones are grouped, and a 4-hour candle cut short is left out", async () => {
  // hours from 02:00 UTC on, so the first 4-hour candle (00:00) would lack its first two hours
  const start = Date.UTC(2026, 11, 1, 2);
  const hour = (k: number): number[] => [(start + k * H) / 1000, 100 + k - 1, 100 + k + 2, 100 + k, 100 + k + 1, 10];
  const newer = Array.from({ length: 6 }, (_, k) => hour(6 + k)).reverse();
  const older = Array.from({ length: 6 }, (_, k) => hour(k)).reverse();
  const up = upstream((url) => (url.includes("start=") ? older : newer));
  const out = (await named(up.sources, "Coinbase").read("SOL", "4h", null)) as Candle[];
  assert.equal(up.asked.length, 2);
  assert.ok(up.asked.every((u) => u.includes("granularity=3600")));
  // the second page ends where the first began
  assert.equal(new URL(up.asked[1]).searchParams.get("end"), new Date(start + 6 * H - 1000).toISOString());
  // 02:00–13:00 holds two whole 4-hour candles (04:00 and 08:00) and the start of a third (12:00)
  assert.deepEqual(out.map((c) => new Date(c[0]).getUTCHours()), [4, 8, 12]);
  // 04:00: hours 2..5 of the run
  assert.deepEqual(out[0], [start + 2 * H, 102, 100 + 5 + 2, 100 + 2 - 1, 100 + 5 + 1]);
});

test("Binance: every candle size is its own, and an older page ends just before the time asked", async () => {
  const k = [[1796268600000, "71.00", "71.30", "70.90", "71.20", "1", 0, "0", 0, "0", "0", "0"]];
  const up = upstream(() => k);
  const mirror = named(up.sources, "Binance (public data mirror)");
  assert.deepEqual(await mirror.read("SOL", "4h", null), [[1796268600000, 71, 71.3, 70.9, 71.2]]);
  assert.equal(up.asked[0], "https://data-api.binance.vision/api/v3/klines?symbol=SOLUSDT&interval=4h&limit=300");
  await named(up.sources, "Binance").read("BTC", "1D", 1796000000000);
  assert.equal(up.asked[1], "https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=300&endTime=1795999999999");
});

test("the price feeds give prices, not candles: each candle is drawn from the prices in it and opens where the last closed", async () => {
  const t = Date.UTC(2026, 11, 3, 1);
  assert.deepEqual(
    fromLine(
      [
        [t + 60_000, 70],
        [t + 9 * 60_000, 70.5],
        [t + 16 * 60_000, 71],
        [t + 31 * 60_000, 0], // not a price
      ],
      15,
    ),
    [
      [t, 70, 70.5, 70, 70.5],
      [t + 15 * 60_000, 70.5, 71, 70.5, 71],
    ],
  );
  const up = upstream((url) => (url.includes("coingecko.com") ? { prices: [[t, 70]] } : { coins: { "coingecko:solana": { prices: [{ timestamp: t / 1000, price: 70 }] } } }));
  const cg = named(up.sources, "CoinGecko");
  const ll = named(up.sources, "DefiLlama");
  // neither has 1-minute prices; CoinGecko has no older pages
  assert.equal(await cg.read("SOL", "1m", null), null);
  assert.equal(await ll.read("SOL", "1m", null), null);
  assert.equal(await cg.read("SOL", "1h", 1796000000000), null);
  assert.equal(up.asked.length, 0);
  await cg.read("SOL", "4h", null);
  assert.equal(up.asked[0], "https://api.coingecko.com/api/v3/coins/solana/market_chart?vs_currency=usd&days=30");
  await ll.read("SOL", "15m", null);
  assert.equal(up.asked[1], `https://coins.llama.fi/chart/coingecko:solana?end=${Math.floor((NOW - 1) / 1000)}&span=300&period=15m`);
  await ll.read("SOL", "1D", 1796000000000);
  assert.equal(up.asked[2], "https://coins.llama.fi/chart/coingecko:solana?end=1795999999&span=300&period=1d");
});

test("an answer is used only if it is fit: a newest page must have a run of candles and reach the present", () => {
  const run = (n: number, last: number, step: number): Candle[] => Array.from({ length: n }, (_, k) => [last - (n - 1 - k) * step, 70, 71, 69, 70] as Candle);
  const m15 = 15 * 60_000;
  const good = run(300, NOW - m15, m15);
  assert.equal(usable(good, "15m", null, NOW).length, 300);
  // too few, or it stops well before now: refused, so the next source is asked
  assert.throws(() => usable(run(20, NOW - m15, m15), "15m", null, NOW), /only 20 recent candles/);
  assert.throws(() => usable(run(300, NOW - 3 * H, m15), "15m", null, NOW), /only 300 recent candles/);
  // a daily series whose newest candle is today's is not stale because the day is long
  assert.equal(usable(run(200, Date.UTC(2026, 11, 3), 86400_000), "1D", null, NOW).length, 200);
  // malformed rows, the future and anything at or past `before` are dropped; at most a page is kept
  const messy: Candle[] = [...run(5, NOW - m15, m15), [NOW + H, 1, 1, 1, 1], [NOW - H, NaN, 1, 1, 1], [NOW - 2 * H, 1, 1, 1, 0]];
  assert.equal(usable(messy, "15m", NOW - 2 * m15, NOW).length, 3);
  assert.equal(usable(run(400, NOW - 10 * H, m15), "15m", NOW, NOW).length, 300);
  // an older page may be empty: the history starts there
  assert.deepEqual(usable([], "1D", 1590000000000, NOW), []);
});
