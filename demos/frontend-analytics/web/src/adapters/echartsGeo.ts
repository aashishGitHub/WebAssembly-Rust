/** Apache ECharts adapters for geospatial heatmap and cluster views. */
import type { EChartsOption } from "echarts";
import { CLUSTER_WIDTH, type Viewport } from "../kernels/geo.ts";

function axisLabels(min: number, max: number, count: number, suffix: string): string[] {
  const step = (max - min) / count;
  return Array.from({ length: count }, (_, index) => `${(min + step * (index + 0.5)).toFixed(1)}°${suffix}`);
}

/** Sparse `[col, row, count]` triples: zero cells are omitted to keep the option small. */
export function toHeatmapCells(counts: Uint32Array, viewport: Viewport): { cells: Array<[number, number, number]>; max: number } {
  if (counts.length !== viewport.cols * viewport.rows) {
    throw new Error("Heatmap counts do not match the viewport grid");
  }
  const cells: Array<[number, number, number]> = [];
  let max = 0;
  counts.forEach((count, cell) => {
    if (count > 0) {
      cells.push([cell % viewport.cols, Math.floor(cell / viewport.cols), count]);
      max = Math.max(max, count);
    }
  });
  return { cells, max };
}

export function toHeatmapOption(counts: Uint32Array, viewport: Viewport): EChartsOption {
  const { cells, max } = toHeatmapCells(counts, viewport);
  return {
    animation: false,
    tooltip: { position: "top" },
    grid: { left: 64, right: 24, top: 16, bottom: 72 },
    xAxis: { type: "category", data: axisLabels(viewport.minLon, viewport.maxLon, viewport.cols, "E"), splitArea: { show: true } },
    yAxis: { type: "category", data: axisLabels(viewport.minLat, viewport.maxLat, viewport.rows, "N"), splitArea: { show: true } },
    visualMap: {
      min: 0,
      // Log-like perception: cap the scale at the 1st max so a single dense city doesn't wash out the map.
      max: Math.max(1, max),
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      inRange: { color: ["#eff6ff", "#60a5fa", "#1d4ed8", "#172554"] },
    },
    series: [{ name: "Points", type: "heatmap", data: cells, progressive: 5000 }],
  };
}

export function toClusterOption(clusters: Float64Array, viewport: Viewport): EChartsOption {
  if (clusters.length % CLUSTER_WIDTH !== 0) {
    throw new Error("Cluster buffer length must be a multiple of three");
  }
  const data: Array<[number, number, number]> = [];
  let max = 1;
  for (let offset = 0; offset < clusters.length; offset += CLUSTER_WIDTH) {
    data.push([clusters[offset], clusters[offset + 1], clusters[offset + 2]]);
    max = Math.max(max, clusters[offset + 2]);
  }
  return {
    animation: false,
    tooltip: { trigger: "item" },
    grid: { left: 56, right: 24, top: 16, bottom: 40 },
    xAxis: { type: "value", min: viewport.minLon, max: viewport.maxLon, name: "lon" },
    yAxis: { type: "value", min: viewport.minLat, max: viewport.maxLat, name: "lat" },
    series: [
      {
        name: "Clusters",
        type: "scatter",
        data,
        // Area-proportional bubbles: radius grows with sqrt(count).
        symbolSize: (value: number[]) => 4 + 36 * Math.sqrt(value[2] / max),
        itemStyle: { color: "rgba(37, 99, 235, 0.55)", borderColor: "#1d4ed8" },
      },
    ],
  };
}
