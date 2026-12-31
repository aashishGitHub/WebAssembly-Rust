/**
 * Apache ECharts adapters for the market-data scenario.
 * Only types are imported, so these functions are unit-testable without installing ECharts.
 */
import type { EChartsOption } from "echarts";
import { BAR_WIDTH } from "../kernels/ticks.ts";

export interface CandleSeries {
  categories: string[];
  /** ECharts candlestick order is [open, close, lowest, highest] — not OHLC. */
  candles: Array<[number, number, number, number]>;
  volumes: Array<{ value: number; itemStyle: { color: string } }>;
  vwap: number[];
}

const UP_COLOR = "#16a34a";
const DOWN_COLOR = "#dc2626";

export function formatBucketLabel(timeMs: number, bucketMs: number): string {
  const iso = new Date(timeMs).toISOString();
  return bucketMs >= 86_400_000 ? iso.slice(0, 10) : bucketMs >= 60_000 ? iso.slice(11, 16) : iso.slice(11, 19);
}

/** Converts packed `[start, open, high, low, close, volume, vwap]` rows into chart series. */
export function toCandleSeries(bars: Float64Array, bucketMs: number): CandleSeries {
  if (bars.length % BAR_WIDTH !== 0) {
    throw new Error("Bar buffer length must be a multiple of seven");
  }
  const series: CandleSeries = { categories: [], candles: [], volumes: [], vwap: [] };
  for (let offset = 0; offset < bars.length; offset += BAR_WIDTH) {
    const [start, open, high, low, close, volume, vwap] = bars.subarray(offset, offset + BAR_WIDTH);
    series.categories.push(formatBucketLabel(start, bucketMs));
    series.candles.push([open, close, low, high]);
    series.volumes.push({ value: volume, itemStyle: { color: close >= open ? UP_COLOR : DOWN_COLOR } });
    series.vwap.push(Number(vwap.toFixed(4)));
  }
  return series;
}

/** Two-grid layout (price + volume) sharing one zoom, as used by trading front ends. */
export function toCandlestickOption(bars: Float64Array, bucketMs: number): EChartsOption {
  const { categories, candles, volumes, vwap } = toCandleSeries(bars, bucketMs);
  return {
    animation: false,
    legend: { data: ["Price", "VWAP"], top: 0 },
    tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    grid: [
      { left: 56, right: 24, top: 32, height: "58%" },
      { left: 56, right: 24, top: "76%", height: "14%" },
    ],
    xAxis: [
      { type: "category", data: categories, boundaryGap: true, axisLine: { onZero: false } },
      { type: "category", data: categories, gridIndex: 1, axisLabel: { show: false } },
    ],
    yAxis: [
      { scale: true, splitArea: { show: true } },
      { scale: true, gridIndex: 1, splitNumber: 2 },
    ],
    dataZoom: [
      { type: "inside", xAxisIndex: [0, 1], start: Math.max(0, 100 - (200 / Math.max(1, categories.length)) * 100), end: 100 },
      { type: "slider", xAxisIndex: [0, 1], bottom: 4 },
    ],
    series: [
      {
        name: "Price",
        type: "candlestick",
        data: candles,
        // Large mode switches ECharts to a faster batched renderer for thousands of candles.
        large: true,
        largeThreshold: 2000,
        itemStyle: { color: UP_COLOR, color0: DOWN_COLOR, borderColor: UP_COLOR, borderColor0: DOWN_COLOR },
      },
      { name: "VWAP", type: "line", data: vwap, showSymbol: false, lineStyle: { width: 1.5 } },
      { name: "Volume", type: "bar", xAxisIndex: 1, yAxisIndex: 1, data: volumes, large: true },
    ],
  };
}
