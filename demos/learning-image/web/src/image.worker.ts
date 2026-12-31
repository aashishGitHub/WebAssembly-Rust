import initWasm, {
  box_blur,
  brightness_contrast,
  grayscale_and_histogram,
} from "./wasm/pkg/image_core.js";
import { boxBlur, brightnessContrast, grayscaleAndHistogram } from "./imageAlgorithms.ts";

/** Which lesson to run. Lessons 2–3 carry their own parameters. */
export type Operation =
  | { kind: "grayscale" }
  | { kind: "brightness-contrast"; brightness: number; contrast: number }
  | { kind: "box-blur"; radius: number };

interface ProcessRequest {
  id: number;
  mode: "javascript" | "wasm";
  operation: Operation;
  width: number;
  height: number;
  pixels: ArrayBuffer;
}

interface ProcessResult {
  id: number;
  mode: ProcessRequest["mode"];
  pixels: ArrayBuffer;
  histogram: Uint32Array;
  computeMs: number;
  wasmInitMs: number;
}

interface ProcessError {
  id: number;
  error: string;
}

// Only the worker members used here are typed: loading the `WebWorker` lib alongside `DOM`
// in one TypeScript project produces conflicting global declarations.
interface WorkerScope {
  postMessage(message: ProcessResult | ProcessError, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<ProcessRequest>) => void): void;
}

const worker = self as unknown as WorkerScope;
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

function runOperation(request: ProcessRequest, pixels: Uint8Array): Uint32Array {
  const { operation, width, height } = request;
  const wasm = request.mode === "wasm";
  switch (operation.kind) {
    case "grayscale":
      return wasm ? grayscale_and_histogram(pixels) : grayscaleAndHistogram(pixels);
    case "brightness-contrast":
      return wasm
        ? brightness_contrast(pixels, operation.brightness, operation.contrast)
        : brightnessContrast(pixels, operation.brightness, operation.contrast);
    case "box-blur":
      return wasm ? box_blur(pixels, width, height, operation.radius) : boxBlur(pixels, width, height, operation.radius);
  }
}

worker.addEventListener("message", async (event: MessageEvent<ProcessRequest>) => {
  const request = event.data;

  try {
    if (request.pixels.byteLength % 4 !== 0) {
      throw new Error("RGBA input length must be divisible by four");
    }

    const pixels = new Uint8Array(request.pixels);
    let histogram: Uint32Array;
    let initMs = 0;

    if (request.mode === "wasm") {
      const wasInitialized = wasmPromise !== undefined;
      await ensureWasm();
      if (!wasInitialized) {
        initMs = wasmInitMs;
      }
    }

    const startedAt = performance.now();
    histogram = runOperation(request, pixels);

    const result: ProcessResult = {
      id: request.id,
      mode: request.mode,
      pixels: pixels.buffer,
      histogram,
      computeMs: performance.now() - startedAt,
      wasmInitMs: initMs,
    };
    const histogramBuffer = result.histogram.buffer;
    if (!(histogramBuffer instanceof ArrayBuffer)) {
      throw new Error("Histogram result is not transferable");
    }
    worker.postMessage(result, [result.pixels, histogramBuffer]);
  } catch (error) {
    const result: ProcessError = {
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    };
    worker.postMessage(result);
  }
});

export {};
