/** uPlot adapters for the telemetry scenario. */
import type uPlot from "uplot";
import { PERCENTILE_WIDTH } from "../kernels/telemetry.ts";

/** Gathers the LTTB-selected samples into uPlot's columnar `[xs, ys]` format. */
export function toUPlotSeries(xs: Float64Array, ys: Float64Array, indices: Uint32Array): uPlot.AlignedData {
  const sampledX = new Float64Array(indices.length);
  const sampledY = new Float64Array(indices.length);
  indices.forEach((sourceIndex, index) => {
    sampledX[index] = xs[sourceIndex];
    sampledY[index] = ys[sourceIndex];
  });
  return [sampledX, sampledY];
}

/** Percentile rows to `[x, p50, p95, p99]`; NaN (empty bucket) becomes `null` so uPlot draws a gap. */
export function toPercentileData(rows: Float64Array): uPlot.AlignedData {
  if (rows.length % PERCENTILE_WIDTH !== 0) {
    throw new Error("Percentile buffer length must be a multiple of five");
  }
  const count = rows.length / PERCENTILE_WIDTH;
  const x: number[] = [];
  const p50: Array<number | null> = [];
  const p95: Array<number | null> = [];
  const p99: Array<number | null> = [];
  const value = (n: number) => (Number.isNaN(n) ? null : n);
  for (let bucket = 0; bucket < count; bucket += 1) {
    const offset = bucket * PERCENTILE_WIDTH;
    x.push(rows[offset]);
    p50.push(value(rows[offset + 2]));
    p95.push(value(rows[offset + 3]));
    p99.push(value(rows[offset + 4]));
  }
  return [x, p50, p95, p99];
}

export function latencyOptions(width: number, height: number): uPlot.Options {
  return {
    width,
    height,
    scales: { x: { time: true } },
    axes: [{}, { label: "Latency (ms)" }],
    series: [{}, { label: "Latency (LTTB)", stroke: "#2563eb", width: 1 }],
    cursor: { drag: { x: true, y: false } },
  };
}

export function percentileOptions(width: number, height: number): uPlot.Options {
  return {
    width,
    height,
    scales: { x: { time: true } },
    axes: [{}, { label: "ms" }],
    series: [
      {},
      { label: "p50", stroke: "#16a34a", width: 1.5 },
      { label: "p95", stroke: "#f59e0b", width: 1.5 },
      { label: "p99", stroke: "#dc2626", width: 1.5, spanGaps: false },
    ],
  };
}
