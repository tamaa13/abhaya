// The line under the chart names what is on it: the candle size shown, the source that answered, and where the
// newest candle's price comes from. Never a fixed sentence.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chartLegend, dayNote } from "./legend";

const ok = (source: string, kind: "candles" | "prices" = "candles") => ({ status: "ok" as const, source, kind });

test("candles from an exchange, live candle from the chain's oracle (the devnet build)", () => {
  assert.equal(chartLegend("15m", ok("Coinbase"), "chain"), "15-minute candles from Coinbase · live candle from the Pyth price the program reads, on devnet");
  assert.equal(chartLegend("1m", ok("Binance (public data mirror)"), "chain"), "1-minute candles from Binance (public data mirror) · live candle from the Pyth price the program reads, on devnet");
  assert.equal(chartLegend("4h", ok("Binance"), "chain"), "4-hour candles from Binance · live candle from the Pyth price the program reads, on devnet");
  // a daily candle is a UTC day, whatever the reader's zone: it says so
  assert.equal(chartLegend("1D", ok("Coinbase"), "chain"), "Daily candles (UTC days) from Coinbase · live candle from the Pyth price the program reads, on devnet");
});

test("the mock build's live price is Coinbase's, or the devnet oracle when Coinbase did not answer: the line says which", () => {
  assert.equal(chartLegend("1h", ok("Coinbase"), "coinbase"), "1-hour candles from Coinbase · live candle from Coinbase's last price");
  assert.equal(chartLegend("1h", ok("Coinbase"), "oracle"), "1-hour candles from Coinbase · live candle from the Pyth price on devnet (Coinbase did not answer)");
  // nothing live read yet: nothing is claimed about it
  assert.equal(chartLegend("5m", ok("Coinbase"), null), "5-minute candles from Coinbase");
});

test("prices are not candles: when only a price feed answered, the line does not call them trades", () => {
  assert.equal(chartLegend("5m", ok("CoinGecko", "prices"), "chain"), "5-minute candles drawn from CoinGecko's prices (prices, not trades: no true highs and lows) · live candle from the Pyth price the program reads, on devnet");
});

test("no history, or not yet: it says that, and still says where the live candle comes from", () => {
  assert.equal(chartLegend("15m", { status: "none", source: null, kind: null }, "chain"), "Price history is unavailable right now: the chart starts from when this page was opened · live candle from the Pyth price the program reads, on devnet");
  // (on their way: the plot itself shows that, so the line only names the candles)
  assert.equal(chartLegend("15m", { status: "loading", source: null, kind: null }, null), "15-minute candles");
});

test("the 24-hour figures say what they are made of, and that the program does not keep them", () => {
  assert.equal(dayNote("Coinbase", "chain"), "Worked out here from the last 24 hours of five-minute candles from Coinbase and the Pyth price the program reads. Not a figure the program keeps.");
  assert.equal(dayNote(null, null), "Worked out here from the last 24 hours of five-minute candles and the live price. Not a figure the program keeps.");
});
