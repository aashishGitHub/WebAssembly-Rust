/**
 * Pure adapters for the "production libraries" view of the clinical dashboard.
 * Types only are imported, so these functions run under Node's test runner without ECharts.
 */
import type { EChartsOption } from "echarts";
import type { SiteMetric } from "./model.ts";

export function toTrendOption(weekly: number[], forecast: Float64Array): EChartsOption {
  const labels = [...weekly.map((_, index) => `W${index + 1}`), ...Array.from(forecast, (_, index) => `W${weekly.length + index + 1}`)];
  // The forecast series starts at the last actual point so the dashed line connects visually.
  const forecastSeries: Array<number | null> = [
    ...weekly.slice(0, -1).map(() => null),
    weekly[weekly.length - 1] ?? null,
    ...Array.from(forecast, (value) => Math.round(value * 10) / 10),
  ];
  return {
    animation: false,
    tooltip: { trigger: "axis" },
    legend: { data: ["Actual", "Trend estimate"], top: 0 },
    grid: { left: 48, right: 16, top: 32, bottom: 32 },
    xAxis: { type: "category", data: labels, boundaryGap: false },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      { name: "Actual", type: "line", data: [...weekly], showSymbol: false, areaStyle: { opacity: 0.12 } },
      { name: "Trend estimate", type: "line", data: forecastSeries, showSymbol: false, lineStyle: { type: "dashed" }, connectNulls: false },
    ],
  };
}

export function toSiteBarOption(sites: SiteMetric[], top = 8): EChartsOption {
  const ranked = [...sites].sort((left, right) => right.enrolled - left.enrolled || left.site - right.site).slice(0, top).reverse();
  return {
    animation: false,
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 64, right: 24, top: 8, bottom: 24 },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", data: ranked.map((site) => `Site ${String(site.site + 1).padStart(2, "0")}`) },
    series: [{ name: "Enrolled", type: "bar", data: ranked.map((site) => site.enrolled), barMaxWidth: 18 }],
  };
}

/** Page numbers needed to render virtual rows `[firstIndex, lastIndex]` inclusive. */
export function pagesForRange(firstIndex: number, lastIndex: number, pageSize: number): number[] {
  if (lastIndex < firstIndex || firstIndex < 0) {
    return [];
  }
  const pages: number[] = [];
  for (let page = Math.floor(firstIndex / pageSize); page <= Math.floor(lastIndex / pageSize); page += 1) {
    pages.push(page);
  }
  return pages;
}

/**
 * Starts `load` unless `page` is already in flight. The in-flight mark is cleared whether the
 * load succeeds or fails, so a failed page can be retried instead of being blocked forever.
 * Returns undefined when a request for the page is already running.
 */
export function loadPageOnce<T>(inFlight: Set<number>, page: number, load: () => Promise<T>): Promise<T> | undefined {
  if (inFlight.has(page)) {
    return undefined;
  }
  inFlight.add(page);
  // The executor also turns a synchronous throw from `load` into a rejection.
  return new Promise<T>((resolve) => resolve(load())).finally(() => inFlight.delete(page));
}

/** Rows for the screen-reader table that accompanies the trend canvas chart. */
export function toTrendSummaryRows(weekly: number[], forecast: Float64Array): Array<[string, string]> {
  return [
    ...weekly.map((value, index): [string, string] => [`Week ${index + 1}`, `${value} enrolled`]),
    ...Array.from(forecast, (value, index): [string, string] => [
      `Week ${weekly.length + index + 1}`,
      `${Math.round(value * 10) / 10} estimated`,
    ]),
  ];
}

/** Rows for the screen-reader table that accompanies the site bar chart (same ranking as the chart). */
export function toSiteSummaryRows(sites: SiteMetric[], top = 8): Array<[string, string]> {
  return [...sites]
    .sort((left, right) => right.enrolled - left.enrolled || left.site - right.site)
    .slice(0, top)
    .map((site) => [`Site ${String(site.site + 1).padStart(2, "0")}`, `${site.enrolled} enrolled`]);
}

/**
 * Bounded page cache: keeps the pages currently needed plus the most recently inserted others,
 * so scrolling through 250k rows never holds more than `maxPages` pages in memory.
 */
export function evictPages<T>(cache: Map<number, T>, needed: number[], maxPages: number): Map<number, T> {
  if (cache.size <= maxPages) {
    return cache;
  }
  const keep = new Set(needed);
  const next = new Map<number, T>();
  const others = [...cache.keys()].filter((page) => !keep.has(page));
  const budget = Math.max(0, maxPages - keep.size);
  const retained = new Set(others.slice(-budget));
  for (const [page, value] of cache) {
    if (keep.has(page) || retained.has(page)) {
      next.set(page, value);
    }
  }
  return next;
}
