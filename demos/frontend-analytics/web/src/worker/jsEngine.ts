/** JavaScript engine: the baseline and parity oracle for the Wasm engine. */
import { SalesData } from "../kernels/csvPivot.ts";
import { gridClusters, heatmapBins, validatePoints } from "../kernels/geo.ts";
import { LogIndex } from "../kernels/logs.ts";
import { bucketPercentiles, lttbIndices, validateSeries } from "../kernels/telemetry.ts";
import { ohlcBars, orderBookDepth, validateTicks } from "../kernels/ticks.ts";
import { gather, resolveLines, scenarioMismatch, type AnalyticsEngine, type Dataset } from "./engines.ts";
import type { Query, QueryResult } from "./protocol.ts";

export class JsEngine implements AnalyticsEngine {
  private dataset: Dataset | undefined;
  private sales: SalesData | undefined;
  private logIndex: LogIndex | undefined;

  load(dataset: Dataset): void {
    this.dispose();
    if (dataset.scenario === "ticks") {
      validateTicks(dataset.ticks);
    } else if (dataset.scenario === "telemetry") {
      validateSeries(dataset.xs, dataset.ys);
    } else if (dataset.scenario === "bi") {
      this.sales = SalesData.fromCsv(dataset.csv);
    } else if (dataset.scenario === "logs") {
      this.logIndex = new LogIndex(dataset.text);
    } else {
      validatePoints(dataset.points);
    }
    this.dataset = dataset;
  }

  query(query: Query): QueryResult {
    const problem = scenarioMismatch(this.dataset, query);
    if (problem) {
      throw new Error(problem);
    }
    const dataset = this.dataset as Dataset;

    if (query.scenario === "ticks" && dataset.scenario === "ticks") {
      return {
        scenario: "ticks",
        bars: ohlcBars(dataset.ticks, query.bucketMs),
        depth: orderBookDepth(dataset.orders, query.tickSize, query.levels),
      };
    }
    if (query.scenario === "telemetry" && dataset.scenario === "telemetry") {
      const indices = lttbIndices(dataset.xs, dataset.ys, query.threshold);
      return {
        scenario: "telemetry",
        indices,
        xs: gather(dataset.xs, indices),
        ys: gather(dataset.ys, indices),
        percentiles: bucketPercentiles(dataset.xs, dataset.ys, query.buckets),
        sourceLength: dataset.xs.length,
      };
    }
    if (query.scenario === "bi" && this.sales) {
      const pivot = this.sales.pivot(query.rowDimension, query.colDimension, query.measure);
      return {
        scenario: "bi",
        ...pivot,
        rowCount: this.sales.rowCount,
        errorCount: this.sales.errorCount,
        errors: this.sales.errors.slice(0, 20),
      };
    }
    if (query.scenario === "logs" && dataset.scenario === "logs" && this.logIndex) {
      const packed = this.logIndex.search(query.query, query.limit);
      const ids = packed.slice(1);
      return { scenario: "logs", total: packed[0], ids, lines: resolveLines(dataset.lines, ids) };
    }
    if (query.scenario === "geo" && dataset.scenario === "geo") {
      return {
        scenario: "geo",
        counts: heatmapBins(dataset.points, query),
        clusters: gridClusters(dataset.points, query),
      };
    }
    throw new Error(`Unsupported query for ${dataset.scenario}`);
  }

  dispose(): void {
    this.dataset = undefined;
    this.sales = undefined;
    this.logIndex = undefined;
  }
}
