import assert from "node:assert/strict";
import test from "node:test";
import { toCandleSeries, toCandlestickOption, formatBucketLabel } from "../src/adapters/echartsCandles.ts";
import { toOrderBookRows, spread, orderBookColumns } from "../src/adapters/orderBookTable.ts";
import { toUPlotSeries, toPercentileData, latencyOptions } from "../src/adapters/uplotTelemetry.ts";
import { toPivotGrid, toStackedBars } from "../src/adapters/pivotViews.ts";
import { parseLogLine, highlightSegments, logColumns } from "../src/adapters/logTable.ts";
import { toHeatmapCells, toHeatmapOption, toClusterOption } from "../src/adapters/echartsGeo.ts";
import { ohlcBars } from "../src/kernels/ticks.ts";

test("ECharts candles use [open, close, low, high] order, not OHLC", () => {
  const bars = ohlcBars(Float64Array.of(0, 100, 1, 10, 105, 1, 20, 95, 1, 30, 98, 1), 60_000);
  const series = toCandleSeries(bars, 60_000);
  assert.deepEqual(series.candles, [[100, 98, 95, 105]]);
  assert.equal(series.volumes[0].itemStyle.color, "#dc2626", "close < open is a down candle");
  assert.equal(series.categories[0], "00:00");
});

test("candlestick option links price and volume grids under one zoom", () => {
  const option = toCandlestickOption(ohlcBars(Float64Array.of(0, 10, 1, 60_000, 11, 2), 60_000), 60_000);
  assert.equal(option.series.length, 3);
  assert.equal(option.series[0].type, "candlestick");
  assert.equal(option.series[2].xAxisIndex, 1);
  assert.deepEqual(option.dataZoom[0].xAxisIndex, [0, 1]);
  assert.throws(() => toCandleSeries(new Float64Array(6), 1000), /multiple of seven/);
});

test("bucket labels adapt to the timeframe", () => {
  const time = Date.UTC(2026, 0, 5, 14, 30, 15);
  assert.equal(formatBucketLabel(time, 1000), "14:30:15");
  assert.equal(formatBucketLabel(time, 300_000), "14:30");
  assert.equal(formatBucketLabel(time, 86_400_000), "2026-01-05");
});

test("order book rows put asks above bids with the spread in the middle", () => {
  const depth = Float64Array.of(0, 99.99, 5, 5, 0, 99.98, 2, 7, 1, 100.01, 3, 3, 1, 100.02, 1, 4);
  const rows = toOrderBookRows(depth);
  assert.deepEqual(rows.map((row) => row.price), [100.02, 100.01, 99.99, 99.98]);
  assert.equal(rows[3].depthPercent, 100);
  assert.equal(spread(rows), 0.02);
  assert.deepEqual(orderBookColumns.map((column) => column.accessorKey), ["price", "size", "cumulative"]);
  assert.equal(orderBookColumns[0].cell({ getValue: () => 99.5 }), "99.50");
});

test("uPlot adapters gather LTTB samples and turn NaN into null gaps", () => {
  const [x, y] = toUPlotSeries(Float64Array.of(10, 11, 12, 13), Float64Array.of(1, 2, 3, 4), Uint32Array.of(0, 3));
  assert.deepEqual([...x], [10, 13]);
  assert.deepEqual([...y], [1, 4]);
  const data = toPercentileData(Float64Array.of(0, 2, 5, 9, 9, 5, 0, NaN, NaN, NaN));
  assert.deepEqual(data, [[0, 5], [5, null], [9, null], [9, null]]);
  assert.equal(latencyOptions(800, 300).scales.x.time, true);
});

const PIVOT = {
  rowKeys: ["APAC", "EMEA"],
  colKeys: ["Beauty, Health", "v1.2"],
  values: Float64Array.of(10, 20, 30, 40.5),
};

test("AG Grid pivot model uses generated field ids so dots/commas in keys are safe", () => {
  const model = toPivotGrid(PIVOT, "region", "revenue");
  assert.deepEqual(model.columnDefs.map((column) => column.field), ["key", "c0", "c1", "total"]);
  assert.equal(model.columnDefs[2].headerName, "v1.2");
  assert.deepEqual(model.rowData[1], { key: "EMEA", c0: 30, c1: 40.5, total: 70.5 });
  assert.deepEqual(model.pinnedBottomRowData[0], { key: "Total", c0: 40, c1: 60.5, total: 100.5 });
  assert.equal(model.columnDefs[1].valueFormatter({ value: 1234.4 }), "$1,234");
});

test("Recharts stacked bars use safe data keys with readable names", () => {
  const model = toStackedBars(PIVOT);
  assert.deepEqual(model.series.map((series) => [series.dataKey, series.name]), [["s0", "Beauty, Health"], ["s1", "v1.2"]]);
  assert.deepEqual(model.data[0], { name: "APAC", s0: 10, s1: 20 });
});

test("log rows parse structured lines and highlight indexed terms", () => {
  const row = parseLogLine(7, "2026-01-05T14:30:00.000Z ERROR service=payments latency_ms=900 msg=\"payment declined\"");
  assert.equal(row.level, "ERROR");
  assert.equal(row.service, "payments");
  assert.equal(parseLogLine(1, "garbage").message, "garbage");

  const segments = highlightSegments("service=payments msg=declined", "PAY* declined");
  assert.deepEqual(segments.filter((s) => s.match).map((s) => s.text), ["payments", "declined"]);
  assert.equal(segments.map((s) => s.text).join(""), "service=payments msg=declined");
  assert.deepEqual(highlightSegments("abc", ""), [{ text: "abc", match: false }]);
  assert.equal(logColumns.length, 4);
});

const VIEW = { minLon: 0, minLat: 0, maxLon: 10, maxLat: 10, cols: 2, rows: 2 };

test("geo heatmap emits sparse [col, row, count] cells and a matching visual scale", () => {
  const { cells, max } = toHeatmapCells(Uint32Array.of(1, 0, 0, 7), VIEW);
  assert.deepEqual(cells, [[0, 0, 1], [1, 1, 7]]);
  assert.equal(max, 7);
  const option = toHeatmapOption(Uint32Array.of(0, 0, 0, 0), VIEW);
  assert.equal(option.visualMap.max, 1, "an empty viewport still produces a valid scale");
  assert.deepEqual(option.xAxis.data, ["2.5°E", "7.5°E"]);
  assert.throws(() => toHeatmapCells(new Uint32Array(3), VIEW), /viewport grid/);
});

test("cluster bubbles scale by sqrt(count)", () => {
  const option = toClusterOption(Float64Array.of(1, 1, 1, 5, 5, 4), VIEW);
  const size = option.series[0].symbolSize;
  assert.equal(size([5, 5, 4]), 40);
  assert.equal(size([1, 1, 1]), 22);
});
