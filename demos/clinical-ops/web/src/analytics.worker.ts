import initWasm, {
  analyze_dashboard,
  cached_dashboard,
  forecast_enrollment,
  get_page,
  load_records,
} from "./wasm/pkg/clinical_core.js";
import {
  FilteredIndexPager,
  analyzeInJavaScript,
  buildSummaryCache,
  cacheSlot,
  forecastInJavaScript,
} from "./javascriptAnalytics";
import {
  HEADER_WIDTH,
  PAGE_SIZE,
  SUMMARY_LENGTH,
  WEEK_COUNT,
} from "./model";
import type { Filters } from "./model";
import { generateSyntheticRecords } from "./syntheticData";
import type {
  ProcessingMode,
  WorkerRequest,
  WorkerResponse,
} from "./workerProtocol";

// Only the worker members used here are typed: loading the `WebWorker` lib alongside `DOM`
// in one TypeScript project produces conflicting global declarations.
interface WorkerScope {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<WorkerRequest>) => void): void;
}

const worker = self as unknown as WorkerScope;
const allowedSizes = new Set([10_000, 100_000, 250_000]);
let rows: Uint32Array | undefined;
let jsSummaryCache: Uint32Array[] = [];
let jsPager: FilteredIndexPager | undefined;
let wasmPromise: Promise<void> | undefined;
let wasmInitMs = 0;

async function ensureWasm(): Promise<void> {
  if (!wasmPromise) {
    const startedAt = performance.now();
    wasmPromise = initWasm()
      .then(() => {
        wasmInitMs = performance.now() - startedAt;
      })
      .catch((error: unknown) => {
        // Let a later request retry if initialization failed transiently.
        wasmPromise = undefined;
        throw error;
      });
  }
  await wasmPromise;
}

async function initialize(request: WorkerRequest & { type: "initialize" }): Promise<void> {
  if (!allowedSizes.has(request.size)) {
    throw new Error("Choose one of the supported synthetic dataset sizes");
  }

  const generationStartedAt = performance.now();
  const generatedRows = generateSyntheticRecords(request.size, request.seed);
  const generationMs = performance.now() - generationStartedAt;

  await ensureWasm();
  const loadStartedAt = performance.now();
  const count = load_records(generatedRows);
  const wasmLoadMs = performance.now() - loadStartedAt;
  // Publish the JS dataset only after the Wasm copy has loaded successfully.
  rows = generatedRows;
  // Rust builds its equivalent cache inside load_records, so both engines pay this cost at load.
  jsSummaryCache = buildSummaryCache(generatedRows);
  jsPager = new FilteredIndexPager(generatedRows);

  const response: WorkerResponse = {
    id: request.id,
    type: "ready",
    recordCount: count,
    generationMs,
    wasmInitMs,
    wasmLoadMs,
  };
  worker.postMessage(response);
}

function calculate(mode: ProcessingMode, filters: Filters, source: "scan" | "cache" = "scan"): {
  summary: Uint32Array;
  forecast: Float64Array;
} {
  if (!rows) {
    throw new Error("Synthetic dataset has not been initialized");
  }

  // "scan" is the full O(N) kernel (used for the like-for-like benchmark);
  // "cache" is the O(1) pre-aggregated lookup the dashboard uses interactively.
  const summary =
    source === "cache"
      ? mode === "wasm"
        ? cached_dashboard(filters.country, filters.status)
        // Copy: the result buffer is transferred to the UI, which would detach the cached array.
        : jsSummaryCache[cacheSlot(filters)].slice()
      : mode === "wasm"
        ? analyze_dashboard(filters.country, filters.status)
        : analyzeInJavaScript(rows, filters);
  if (summary.length !== SUMMARY_LENGTH) {
    throw new Error("Analytics result did not match the expected schema");
  }

  const weekly = summary.slice(HEADER_WIDTH, HEADER_WIDTH + WEEK_COUNT);
  const forecast =
    mode === "wasm"
      ? forecast_enrollment(weekly, 4)
      : forecastInJavaScript(weekly, 4);
  return { summary, forecast };
}

function median(values: number[]): number {
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0
    ? (ordered[middle - 1] + ordered[middle]) / 2
    : ordered[middle];
}

function resultsMatch(
  left: { summary: Uint32Array; forecast: Float64Array },
  right: { summary: Uint32Array; forecast: Float64Array },
): boolean {
  if (left.summary.length !== right.summary.length || left.forecast.length !== right.forecast.length) {
    return false;
  }
  for (let index = 0; index < left.summary.length; index += 1) {
    if (left.summary[index] !== right.summary[index]) {
      return false;
    }
  }
  for (let index = 0; index < left.forecast.length; index += 1) {
    if (Math.abs(left.forecast[index] - right.forecast[index]) > 0.0001) {
      return false;
    }
  }
  return true;
}

async function benchmark(
  request: WorkerRequest & { type: "benchmark" },
): Promise<void> {
  await ensureWasm();
  const repetitions = 7;
  const jsTimes: number[] = [];
  const wasmTimes: number[] = [];
  let parity = true;

  calculate("javascript", request.filters);
  calculate("wasm", request.filters);

  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    const jsStartedAt = performance.now();
    const jsResult = calculate("javascript", request.filters);
    jsTimes.push(performance.now() - jsStartedAt);

    const wasmStartedAt = performance.now();
    const wasmResult = calculate("wasm", request.filters);
    wasmTimes.push(performance.now() - wasmStartedAt);
    parity = parity && resultsMatch(jsResult, wasmResult);
  }

  const response: WorkerResponse = {
    id: request.id,
    type: "benchmark",
    jsMedianMs: median(jsTimes),
    wasmMedianMs: median(wasmTimes),
    wasmInitMs,
    parity,
    repetitions,
  };
  worker.postMessage(response);
}

worker.addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;

  try {
    if (request.type === "initialize") {
      await initialize(request);
      return;
    }

    if (request.type === "dashboard") {
      const startedAt = performance.now();
      const result = calculate(request.mode, request.filters, "cache");
      const response: WorkerResponse = {
        id: request.id,
        type: "dashboard",
        mode: request.mode,
        ...result,
        computeMs: performance.now() - startedAt,
      };
      const summaryBuffer = result.summary.buffer;
      const forecastBuffer = result.forecast.buffer;
      if (!(summaryBuffer instanceof ArrayBuffer) || !(forecastBuffer instanceof ArrayBuffer)) {
        throw new Error("Dashboard result buffers are not transferable");
      }
      worker.postMessage(response, [summaryBuffer, forecastBuffer]);
      return;
    }

    if (request.type === "page") {
      if (!rows || !jsPager) {
        throw new Error("Synthetic dataset has not been initialized");
      }
      if (request.limit < 1 || request.limit > PAGE_SIZE) {
        throw new Error("Grid page size is outside the supported range");
      }
      if (!Number.isInteger(request.offset) || request.offset < 0) {
        throw new Error("Grid page offset must be a non-negative integer");
      }

      // Both engines page from a per-filter row index (rebuilt only when filters change).
      const page =
        request.mode === "wasm"
          ? get_page(
              request.filters.country,
              request.filters.status,
              request.offset,
              request.limit,
            )
          : jsPager.page(request.filters, request.offset, request.limit);
      const response: WorkerResponse = {
        id: request.id,
        type: "page",
        rows: page,
      };
      if (!(page.buffer instanceof ArrayBuffer)) {
        throw new Error("Grid page buffer is not transferable");
      }
      worker.postMessage(response, [page.buffer]);
      return;
    }

    await benchmark(request);
  } catch (error) {
    const response: WorkerResponse = {
      id: request.id,
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    };
    worker.postMessage(response);
  }
});

export {};
