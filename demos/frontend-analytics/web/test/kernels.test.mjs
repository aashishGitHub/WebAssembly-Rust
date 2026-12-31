import assert from "node:assert/strict";
import test from "node:test";
import { BAR_WIDTH, DEPTH_WIDTH, ohlcBars, orderBookDepth, validateTicks } from "../src/kernels/ticks.ts";
import { PERCENTILE_WIDTH, bucketPercentiles, lttbIndices, validateSeries } from "../src/kernels/telemetry.ts";
import { SalesData, hasMonthPrefix, isStrictDecimal, parseCsv } from "../src/kernels/csvPivot.ts";
import { LogIndex, intersectAll, splitPrefixTerm, tokenize } from "../src/kernels/logs.ts";
import { gridClusters, heatmapBins, validatePoints } from "../src/kernels/geo.ts";

// Fixtures and expectations intentionally match the Rust #[cfg(test)] modules so the two
// implementations are held to the same contract (differential testing by shared fixtures).

const TICKS = Float64Array.of(0, 100, 1, 500, 102, 3, 999, 99, 1, 1000, 101, 2, 3500, 103, 1);

test("ticks: buckets OHLC + VWAP and omits empty buckets", () => {
  const bars = ohlcBars(TICKS, 1000);
  assert.equal(bars.length, 3 * BAR_WIDTH);
  assert.deepEqual([...bars.subarray(0, 7)], [0, 100, 102, 99, 99, 5, 101]);
  assert.deepEqual([...bars.subarray(7, 14)], [1000, 101, 101, 101, 101, 2, 101]);
  assert.equal(bars[14], 3000);
});

test("ticks: rejects unsorted, non-finite, and invalid bucket input", () => {
  assert.throws(() => validateTicks(Float64Array.of(1, 10, 1, 0, 10, 1)), /sorted/);
  assert.throws(() => validateTicks(Float64Array.of(0, NaN, 1)), /finite/);
  assert.throws(() => ohlcBars(TICKS, 0), /positive/);
});

test("ticks: aggregates order-book depth by price level", () => {
  const orders = Float64Array.of(0, 99.98, 2, 0, 99.99, 1, 0, 99.99, 4, 1, 100.01, 3, 1, 100.02, 1);
  const depth = orderBookDepth(orders, 0.01, 10);
  assert.equal(depth.length, 4 * DEPTH_WIDTH);
  assert.equal(depth[2], 5);
  assert.equal(depth[3], 5);
  assert.equal(depth[7], 7);
  assert.equal(depth[8], 1);
  assert.equal(depth[11], 3);
  assert.equal(depth[15], 4);
});

test("telemetry: LTTB keeps endpoints and the most significant points", () => {
  const xs = Float64Array.from({ length: 10 }, (_, index) => index);
  const ys = Float64Array.of(0, 1, 0, 9, 0, 1, 0, -7, 0, 1);
  assert.deepEqual([...lttbIndices(xs, ys, 5)], [0, 2, 3, 7, 9]);
  assert.deepEqual([...lttbIndices(Float64Array.of(0, 1, 2), Float64Array.of(0, 1, 2), 10)], [0, 1, 2]);
  assert.throws(() => lttbIndices(xs, ys, 2), /at least 3/);
});

test("telemetry: nearest-rank percentiles and NaN for empty buckets", () => {
  const xs = Float64Array.from({ length: 100 }, (_, index) => index);
  const ys = Float64Array.from({ length: 100 }, (_, index) => index + 1);
  assert.deepEqual([...bucketPercentiles(xs, ys, 1)], [0, 100, 50, 95, 99]);

  const rows = bucketPercentiles(Float64Array.of(0, 10), Float64Array.of(1, 2), 4);
  assert.equal(rows[1], 1);
  assert.equal(rows[PERCENTILE_WIDTH + 1], 0);
  assert.ok(Number.isNaN(rows[PERCENTILE_WIDTH + 2]));
  assert.equal(rows[3 * PERCENTILE_WIDTH + 1], 1);
  assert.throws(() => validateSeries(Float64Array.of(1, 0), Float64Array.of(0, 0)), /non-decreasing/);
});

test("csv: parses quotes, escaped quotes, CRLF, and embedded newlines", () => {
  const parsed = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"multi\nline",2\n');
  assert.deepEqual(parsed.header, ["a", "b"]);
  assert.deepEqual(parsed.rows[0], { line: 2, fields: ["x, y", 'say "hi"'] });
  assert.deepEqual(parsed.rows[1], { line: 3, fields: ["multi\nline", "2"] });
  assert.equal(parsed.errorCount, 0);
});

test("csv: reports malformed records with line numbers", () => {
  const parsed = parseCsv('a,b\n1\n"open,2\n');
  assert.equal(parsed.rows.length, 0);
  assert.deepEqual(parsed.errors, ["line 2: expected 2 fields, found 1", "line 3: unterminated quoted field"]);
});

test("csv: strict numeric and date grammar matches the Rust implementation", () => {
  assert.ok(isStrictDecimal("12.50"));
  assert.ok(isStrictDecimal("-3"));
  for (const bad of ["", " 1", "1e3", "0x10", "inf", "1.", ".5", "NaN"]) {
    assert.equal(isStrictDecimal(bad), false, `${bad} should be rejected`);
  }
  assert.ok(hasMonthPrefix("2026-01-31"));
  for (const bad of ["2026-1", "26-01-01", "2026/01/01", "2026-0é", "２０２６-01"]) {
    assert.equal(hasMonthPrefix(bad), false, `${bad} should be rejected`);
  }
});

test("pivot: sorted dimension keys, row-major values, invalid rows skipped", () => {
  const csv = [
    "date,region,category,channel,units,revenue",
    "2026-01-03,West,Toys,Web,2,20.5",
    "2026-02-01,East,Toys,Store,1,10",
    "2026-01-09,West,Books,Web,3,30",
    "2026-01-10,West,Books,Web,x,1",
  ].join("\n");
  const data = SalesData.fromCsv(csv);
  assert.equal(data.rowCount, 3);
  assert.equal(data.errorCount, 1);
  const pivot = data.pivot("region", "category", "revenue");
  assert.deepEqual(pivot.rowKeys, ["East", "West"]);
  assert.deepEqual(pivot.colKeys, ["Books", "Toys"]);
  assert.deepEqual([...pivot.values], [0, 10, 30, 20.5]);
  const byMonth = data.pivot("month", "channel", "units");
  assert.deepEqual(byMonth.rowKeys, ["2026-01", "2026-02"]);
  assert.deepEqual([...byMonth.values], [0, 5, 1, 0]);
  assert.throws(() => data.pivot("country", "channel", "units"), /unknown dimension/);
  assert.throws(() => SalesData.fromCsv("date,region\n"), /missing required column "category"/);
});

const LOGS = [
  "INFO service=checkout latency_ms=120 msg=payment authorized",
  "ERROR service=checkout latency_ms=950 msg=payment declined\r",
  "WARN service=search latency_ms=410 msg=slow query",
  "ERROR service=search latency_ms=1200 msg=timeout",
].join("\n");

test("logs: ASCII tokenizer treats Unicode as a separator", () => {
  assert.deepEqual(tokenize("Payment-ÄPI x latency_ms=12"), ["payment", "pi", "latency_ms", "12"]);
  assert.deepEqual(tokenize("İstanbul"), ["stanbul"]);
});

test("logs: AND queries, prefixes, limits, and empty queries", () => {
  const index = new LogIndex(LOGS);
  assert.equal(index.lineCount, 4);
  assert.deepEqual([...index.search("error checkout", 10)], [1, 1]);
  assert.deepEqual([...index.search("ERROR", 1)], [2, 1]);
  assert.deepEqual([...index.search("pay*", 10)], [2, 0, 1]);
  assert.deepEqual([...index.search("service=search time*", 10)], [1, 3]);
  assert.deepEqual([...index.search("latency_ms=9*", 10)], [1, 1]);
  assert.deepEqual([...index.search("missing", 10)], [0]);
  assert.deepEqual([...index.search("", 2)], [4, 0, 1]);
  assert.deepEqual(intersectAll([[1, 3, 5, 7], [3, 4, 5], [0, 5, 9]]), [5]);
});

test("logs: prefix terms split into exact tokens plus a trailing fragment", () => {
  assert.deepEqual(splitPrefixTerm("latency_ms=9"), { exact: ["latency_ms"], prefix: "9" });
  assert.deepEqual(splitPrefixTerm("PAY"), { exact: [], prefix: "pay" });
  assert.deepEqual(splitPrefixTerm("status="), { exact: ["status"], prefix: "" });
});

const VIEW = { minLon: 0, minLat: 0, maxLon: 10, maxLat: 10, cols: 2, rows: 2 };

test("geo: bins points including max edges and skips invalid ones", () => {
  const points = Float64Array.of(1, 1, 9, 1, 10, 10, 5, 5, 11, 1, NaN, 1);
  assert.deepEqual([...heatmapBins(points, VIEW)], [1, 1, 0, 2]);
  assert.throws(() => heatmapBins(new Float64Array(0), { ...VIEW, maxLon: 0 }), /minimum/);
  assert.throws(() => gridClusters(new Float64Array(0), { ...VIEW, cols: 0 }), /cells/);
  assert.throws(() => validatePoints(Float64Array.of(1, 2, 3)), /multiple of two/);
});

test("geo: clusters by cell mean", () => {
  assert.deepEqual([...gridClusters(Float64Array.of(1, 1, 3, 3, 9, 9), VIEW)], [2, 2, 2, 9, 9, 1]);
});
