/** Scenario datasets and the engine interface shared by the JS and Wasm implementations. */
import {
  generateGeoPoints,
  generateLogs,
  generateOrders,
  generateSalesCsv,
  generateTelemetry,
  generateTicks,
} from "../kernels/generators.ts";
import type { Query, QueryResult, Scenario } from "./protocol.ts";

export type Dataset =
  | { scenario: "ticks"; ticks: Float64Array; orders: Float64Array }
  | { scenario: "telemetry"; xs: Float64Array; ys: Float64Array }
  | { scenario: "bi"; csv: string }
  | { scenario: "logs"; text: string; lines: string[] }
  | { scenario: "geo"; points: Float64Array };

/** Order-book size is independent of tick count: real books hold thousands, not millions, of levels. */
const ORDER_COUNT = 20_000;

export function generateDataset(scenario: Scenario, size: number, seed: number): Dataset {
  switch (scenario) {
    case "ticks":
      return { scenario, ticks: generateTicks(size, seed), orders: generateOrders(ORDER_COUNT, seed + 1) };
    case "telemetry":
      return { scenario, ...generateTelemetry(size, seed) };
    case "bi":
      return { scenario, csv: generateSalesCsv(size, seed) };
    case "logs": {
      const text = generateLogs(size, seed);
      return { scenario, text, lines: text.split("\n") };
    }
    case "geo":
      return { scenario, points: generateGeoPoints(size, seed) };
  }
}

export interface AnalyticsEngine {
  /** Builds engine-owned state (indexes, retained copies). Replaces any previous dataset. */
  load(dataset: Dataset): void;
  query(query: Query): QueryResult;
  /** Releases retained state; for Wasm this frees handles inside linear memory. */
  dispose(): void;
}

export function gather(source: Float64Array, indices: Uint32Array): Float64Array {
  const result = new Float64Array(indices.length);
  for (let index = 0; index < indices.length; index += 1) {
    result[index] = source[indices[index]];
  }
  return result;
}

export function resolveLines(lines: string[], ids: Uint32Array): string[] {
  return Array.from(ids, (id) => lines[id] ?? "");
}

export function scenarioMismatch(dataset: Dataset | undefined, query: Query): string | undefined {
  if (!dataset) {
    return "No dataset loaded";
  }
  return dataset.scenario === query.scenario ? undefined : `Loaded ${dataset.scenario} data but received a ${query.scenario} query`;
}
