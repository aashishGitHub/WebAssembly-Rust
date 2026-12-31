/**
 * Analytics worker: owns datasets and both engines so heavy work never runs on the UI thread.
 * Requests are processed strictly in order; without the queue an `await` inside a load could
 * let a query observe the JS engine's new dataset while Wasm still holds the old one.
 */
import { generateDataset } from "./engines.ts";
import { JsEngine } from "./jsEngine.ts";
import { findMismatch, median } from "./parity.ts";
import { transferablesOf, validateRequest, type WorkerRequest, type WorkerResponse } from "./protocol.ts";
import { WasmEngine, ensureWasm } from "./wasmEngine.ts";

/**
 * Minimal worker-scope typing. Loading the `WebWorker` lib alongside `DOM` in one TS project
 * causes conflicting global declarations, so only the members used here are declared.
 */
interface WorkerScope {
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
}

const scope = self as unknown as WorkerScope;
const engines = { js: new JsEngine(), wasm: new WasmEngine() };
let queue: Promise<void> = Promise.resolve();

function post(response: WorkerResponse, transfer: Transferable[] = []): void {
  scope.postMessage(response, transfer);
}

function timed<T>(work: () => T): [T, number] {
  const startedAt = performance.now();
  const result = work();
  return [result, performance.now() - startedAt];
}

async function handle(request: WorkerRequest): Promise<void> {
  if (request.type === "load") {
    const [dataset, generateMs] = timed(() => generateDataset(request.scenario, request.size, request.seed));
    const wasmInitMs = await ensureWasm();
    const [, jsLoadMs] = timed(() => engines.js.load(dataset));
    const [, wasmLoadMs] = timed(() => engines.wasm.load(dataset));
    post({ id: request.id, type: "loaded", scenario: request.scenario, size: request.size, generateMs, jsLoadMs, wasmLoadMs, wasmInitMs });
    return;
  }

  await ensureWasm();
  if (request.type === "query") {
    const [result, computeMs] = timed(() => engines[request.engine].query(request.query));
    post({ id: request.id, type: "result", engine: request.engine, computeMs, result }, transferablesOf(result));
    return;
  }

  // Warm-up run doubles as the parity gate: timings for different answers are meaningless.
  const mismatch = findMismatch(engines.js.query(request.query), engines.wasm.query(request.query));
  if (mismatch) {
    post({ id: request.id, type: "benchmark", jsMedianMs: NaN, wasmMedianMs: NaN, parity: false, mismatch, repetitions: 0 });
    return;
  }
  const jsTimes: number[] = [];
  const wasmTimes: number[] = [];
  for (let repetition = 0; repetition < request.repetitions; repetition += 1) {
    // Alternate which engine runs first to cancel out cache/GC ordering bias.
    const order = repetition % 2 === 0 ? (["js", "wasm"] as const) : (["wasm", "js"] as const);
    for (const engine of order) {
      const [, ms] = timed(() => engines[engine].query(request.query));
      (engine === "js" ? jsTimes : wasmTimes).push(ms);
    }
  }
  post({
    id: request.id,
    type: "benchmark",
    jsMedianMs: median(jsTimes),
    wasmMedianMs: median(wasmTimes),
    parity: true,
    repetitions: request.repetitions,
  });
}

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  const raw = event.data as { id?: unknown };
  const id = typeof raw?.id === "number" ? raw.id : -1;
  queue = queue
    .then(() => handle(validateRequest(event.data)))
    .catch((error: unknown) => {
      post({ id, type: "error", message: error instanceof Error ? error.message : String(error) });
    });
});
