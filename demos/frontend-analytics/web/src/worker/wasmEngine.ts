/**
 * Rust/Wasm engine. Each scenario keeps one `wasm-bindgen` handle (TickStore, LogIndex, ...)
 * that owns its data inside Wasm linear memory. Handles are NOT garbage-collected promptly,
 * so `dispose()` calls `free()` explicitly whenever a dataset is replaced.
 */
import initWasm, {
  GeoStore,
  LogIndex,
  SalesTable,
  TelemetrySeries,
  TickStore,
  order_book_depth,
} from "../wasm/pkg/analytics_core.js";
import { gather, resolveLines, scenarioMismatch, type AnalyticsEngine, type Dataset } from "./engines.ts";
import type { Query, QueryResult } from "./protocol.ts";

let wasmReady: Promise<number> | undefined;

/** Initializes the module once; a failed attempt is cleared so a later call can retry. */
export function ensureWasm(): Promise<number> {
  if (!wasmReady) {
    const startedAt = performance.now();
    wasmReady = initWasm()
      .then(() => performance.now() - startedAt)
      .catch((error: unknown) => {
        wasmReady = undefined;
        throw error;
      });
  }
  return wasmReady;
}

type Handle = { free(): void };

export class WasmEngine implements AnalyticsEngine {
  private dataset: Dataset | undefined;
  private handle: Handle | undefined;

  load(dataset: Dataset): void {
    this.dispose();
    // Each constructor copies the input into Wasm memory once; later queries reuse it.
    this.handle =
      dataset.scenario === "ticks"
        ? new TickStore(dataset.ticks)
        : dataset.scenario === "telemetry"
          ? new TelemetrySeries(dataset.xs, dataset.ys)
          : dataset.scenario === "bi"
            ? SalesTable.fromCsv(dataset.csv)
            : dataset.scenario === "logs"
              ? new LogIndex(dataset.text)
              : new GeoStore(dataset.points);
    this.dataset = dataset;
  }

  query(query: Query): QueryResult {
    const problem = scenarioMismatch(this.dataset, query);
    if (problem) {
      throw new Error(problem);
    }
    const dataset = this.dataset as Dataset;
    const handle = this.handle;

    if (query.scenario === "ticks" && dataset.scenario === "ticks" && handle instanceof TickStore) {
      return {
        scenario: "ticks",
        bars: handle.ohlc(query.bucketMs),
        depth: order_book_depth(dataset.orders, query.tickSize, query.levels),
      };
    }
    if (query.scenario === "telemetry" && dataset.scenario === "telemetry" && handle instanceof TelemetrySeries) {
      const indices = handle.lttb(query.threshold);
      return {
        scenario: "telemetry",
        indices,
        xs: gather(dataset.xs, indices),
        ys: gather(dataset.ys, indices),
        percentiles: handle.percentiles(query.buckets),
        sourceLength: handle.length,
      };
    }
    if (query.scenario === "bi" && handle instanceof SalesTable) {
      const pivot = handle.pivot(query.rowDimension, query.colDimension, query.measure);
      try {
        return {
          scenario: "bi",
          rowKeys: pivot.rowKeys() as string[],
          colKeys: pivot.colKeys() as string[],
          values: pivot.values(),
          rowCount: handle.rowCount,
          errorCount: handle.errorCount,
          errors: (handle.errors() as string[]).slice(0, 20),
        };
      } finally {
        // Short-lived result handles must be freed too, or each pivot leaks Wasm memory.
        pivot.free();
      }
    }
    if (query.scenario === "logs" && dataset.scenario === "logs" && handle instanceof LogIndex) {
      const packed = handle.search(query.query, query.limit);
      const ids = packed.slice(1);
      return { scenario: "logs", total: packed[0], ids, lines: resolveLines(dataset.lines, ids) };
    }
    if (query.scenario === "geo" && handle instanceof GeoStore) {
      const args = [query.minLon, query.minLat, query.maxLon, query.maxLat, query.cols, query.rows] as const;
      return { scenario: "geo", counts: handle.heatmap(...args), clusters: handle.clusters(...args) };
    }
    throw new Error(`Unsupported query for ${dataset.scenario}`);
  }

  dispose(): void {
    this.handle?.free();
    this.handle = undefined;
    this.dataset = undefined;
  }
}
