/**
 * Typed, runtime-validated contract between the UI thread and the analytics worker.
 * Messages cross a trust boundary (structured clone), so the worker validates every field
 * instead of trusting TypeScript types alone.
 */

export const SCENARIOS = ["ticks", "telemetry", "bi", "logs", "geo"] as const;
export type Scenario = (typeof SCENARIOS)[number];
export type Engine = "js" | "wasm";

/** Bounded dataset sizes keep memory predictable on low-end devices. */
export const DATASET_SIZES: Record<Scenario, readonly number[]> = {
  ticks: [100_000, 1_000_000, 3_000_000],
  telemetry: [100_000, 1_000_000, 5_000_000],
  bi: [50_000, 500_000, 2_000_000],
  logs: [50_000, 250_000, 1_000_000],
  geo: [100_000, 500_000, 2_000_000],
};

export interface TicksQuery { scenario: "ticks"; bucketMs: number; tickSize: number; levels: number }
export interface TelemetryQuery { scenario: "telemetry"; threshold: number; buckets: number }
export interface BiQuery { scenario: "bi"; rowDimension: string; colDimension: string; measure: string }
export interface LogsQuery { scenario: "logs"; query: string; limit: number }
export interface GeoQuery {
  scenario: "geo";
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  cols: number;
  rows: number;
}
export type Query = TicksQuery | TelemetryQuery | BiQuery | LogsQuery | GeoQuery;

export type QueryResult =
  | { scenario: "ticks"; bars: Float64Array; depth: Float64Array }
  | { scenario: "telemetry"; indices: Uint32Array; xs: Float64Array; ys: Float64Array; percentiles: Float64Array; sourceLength: number }
  | { scenario: "bi"; rowKeys: string[]; colKeys: string[]; values: Float64Array; rowCount: number; errorCount: number; errors: string[] }
  | { scenario: "logs"; total: number; ids: Uint32Array; lines: string[] }
  | { scenario: "geo"; counts: Uint32Array; clusters: Float64Array };

export type WorkerRequestPayload =
  | { type: "load"; scenario: Scenario; size: number; seed: number }
  | { type: "query"; engine: Engine; query: Query }
  | { type: "benchmark"; query: Query; repetitions: number };
export type WorkerRequest = WorkerRequestPayload & { id: number };

export type WorkerResponse =
  | { id: number; type: "loaded"; scenario: Scenario; size: number; generateMs: number; jsLoadMs: number; wasmLoadMs: number; wasmInitMs: number }
  | { id: number; type: "result"; engine: Engine; computeMs: number; result: QueryResult }
  | { id: number; type: "benchmark"; jsMedianMs: number; wasmMedianMs: number; parity: boolean; mismatch?: string; repetitions: number }
  | { id: number; type: "error"; message: string };

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

function integer(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function finite(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
  return value;
}

function text(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.length > maxLength) {
    throw new Error(`${name} must be a string of at most ${maxLength} characters`);
  }
  return value;
}

function scenario(value: unknown): Scenario {
  if (!SCENARIOS.includes(value as Scenario)) {
    throw new Error(`Unknown scenario "${String(value)}"`);
  }
  return value as Scenario;
}

export function validateQuery(value: unknown): Query {
  if (!isRecord(value)) {
    throw new Error("Query must be an object");
  }
  switch (scenario(value.scenario)) {
    case "ticks": {
      const bucketMs = finite(value.bucketMs, "bucketMs");
      const tickSize = finite(value.tickSize, "tickSize");
      if (bucketMs <= 0 || tickSize <= 0) {
        throw new Error("bucketMs and tickSize must be positive");
      }
      return { scenario: "ticks", bucketMs, tickSize, levels: integer(value.levels, "levels", 1, 500) };
    }
    case "telemetry":
      return {
        scenario: "telemetry",
        threshold: integer(value.threshold, "threshold", 3, 100_000),
        buckets: integer(value.buckets, "buckets", 1, 10_000),
      };
    case "bi":
      return {
        scenario: "bi",
        rowDimension: text(value.rowDimension, "rowDimension", 32),
        colDimension: text(value.colDimension, "colDimension", 32),
        measure: text(value.measure, "measure", 32),
      };
    case "logs":
      return { scenario: "logs", query: text(value.query, "query", 512), limit: integer(value.limit, "limit", 1, 10_000) };
    case "geo":
      return {
        scenario: "geo",
        minLon: finite(value.minLon, "minLon"),
        minLat: finite(value.minLat, "minLat"),
        maxLon: finite(value.maxLon, "maxLon"),
        maxLat: finite(value.maxLat, "maxLat"),
        cols: integer(value.cols, "cols", 1, 1000),
        rows: integer(value.rows, "rows", 1, 1000),
      };
  }
}

export function validateRequest(value: unknown): WorkerRequest {
  if (!isRecord(value)) {
    throw new Error("Request must be an object");
  }
  const id = integer(value.id, "id", 0, Number.MAX_SAFE_INTEGER);
  switch (value.type) {
    case "load": {
      const name = scenario(value.scenario);
      const size = integer(value.size, "size", 1, Number.MAX_SAFE_INTEGER);
      if (!DATASET_SIZES[name].includes(size)) {
        throw new Error(`Unsupported ${name} dataset size ${size}`);
      }
      return { id, type: "load", scenario: name, size, seed: integer(value.seed, "seed", 0, 0xffffffff) };
    }
    case "query":
      if (value.engine !== "js" && value.engine !== "wasm") {
        throw new Error("engine must be 'js' or 'wasm'");
      }
      return { id, type: "query", engine: value.engine, query: validateQuery(value.query) };
    case "benchmark":
      return { id, type: "benchmark", query: validateQuery(value.query), repetitions: integer(value.repetitions, "repetitions", 1, 50) };
    default:
      throw new Error(`Unknown request type "${String(value.type)}"`);
  }
}

/** Buffers listed here are moved (zero-copy) to the UI thread instead of structured-cloned. */
export function transferablesOf(result: QueryResult): ArrayBuffer[] {
  const views: ArrayBufferView[] =
    result.scenario === "ticks"
      ? [result.bars, result.depth]
      : result.scenario === "telemetry"
        ? [result.indices, result.xs, result.ys, result.percentiles]
        : result.scenario === "bi"
          ? [result.values]
          : result.scenario === "logs"
            ? [result.ids]
            : [result.counts, result.clusters];
  const buffers = new Set<ArrayBuffer>();
  for (const view of views) {
    // Views over Wasm memory or a shared buffer must not be transferred; engines copy first.
    if (view.buffer instanceof ArrayBuffer && view.byteLength === view.buffer.byteLength) {
      buffers.add(view.buffer);
    }
  }
  return [...buffers];
}
