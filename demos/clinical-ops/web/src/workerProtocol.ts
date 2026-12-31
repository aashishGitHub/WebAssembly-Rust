import type { Filters } from "./model";

export type ProcessingMode = "javascript" | "wasm";

export type WorkerRequestPayload =
  | { type: "initialize"; size: number; seed: number }
  | { type: "dashboard"; mode: ProcessingMode; filters: Filters }
  | {
      type: "page";
      mode: ProcessingMode;
      filters: Filters;
      offset: number;
      limit: number;
    }
  | { type: "benchmark"; filters: Filters };

export type WorkerRequest = WorkerRequestPayload & { id: number };

export type WorkerResponse =
  | {
      id: number;
      type: "ready";
      recordCount: number;
      generationMs: number;
      wasmInitMs: number;
      wasmLoadMs: number;
    }
  | {
      id: number;
      type: "dashboard";
      mode: ProcessingMode;
      summary: Uint32Array;
      forecast: Float64Array;
      computeMs: number;
    }
  | { id: number; type: "page"; rows: Uint32Array }
  | {
      id: number;
      type: "benchmark";
      jsMedianMs: number;
      wasmMedianMs: number;
      wasmInitMs: number;
      parity: boolean;
      repetitions: number;
    }
  | { id: number; type: "error"; message: string };
