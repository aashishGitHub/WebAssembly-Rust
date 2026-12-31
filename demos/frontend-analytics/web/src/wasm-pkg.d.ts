/**
 * Ambient typing for the generated `wasm-bindgen` package so `tsc` can check this project
 * before `wasm-pack` has run. The real `analytics_core.d.ts` produced by `npm run wasm:build`
 * sits next to the generated JS and takes precedence once it exists.
 */
declare module "*/wasm/pkg/analytics_core.js" {
  export default function init(moduleOrPath?: unknown): Promise<unknown>;

  export class TickStore {
    constructor(ticks: Float64Array);
    readonly length: number;
    ohlc(bucketMs: number): Float64Array;
    free(): void;
  }
  export function order_book_depth(orders: Float64Array, tickSize: number, levels: number): Float64Array;

  export class TelemetrySeries {
    constructor(xs: Float64Array, ys: Float64Array);
    readonly length: number;
    lttb(threshold: number): Uint32Array;
    percentiles(bucketCount: number): Float64Array;
    free(): void;
  }

  export class PivotResult {
    rowKeys(): unknown[];
    colKeys(): unknown[];
    values(): Float64Array;
    free(): void;
  }
  export class SalesTable {
    static fromCsv(text: string): SalesTable;
    readonly rowCount: number;
    readonly errorCount: number;
    errors(): unknown[];
    pivot(rowDimension: string, colDimension: string, measure: string): PivotResult;
    free(): void;
  }

  export class LogIndex {
    constructor(text: string);
    readonly lineCount: number;
    readonly tokenCount: number;
    search(query: string, limit: number): Uint32Array;
    free(): void;
  }

  export class GeoStore {
    constructor(points: Float64Array);
    readonly length: number;
    heatmap(minLon: number, minLat: number, maxLon: number, maxLat: number, cols: number, rows: number): Uint32Array;
    clusters(minLon: number, minLat: number, maxLon: number, maxLat: number, cols: number, rows: number): Float64Array;
    free(): void;
  }
}
