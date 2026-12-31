/** Result parity checks: a benchmark is only meaningful if both engines produce the same answer. */
import type { QueryResult } from "./protocol.ts";

const RELATIVE_TOLERANCE = 1e-9;

function sameNumber(left: number, right: number): boolean {
  if (Number.isNaN(left) || Number.isNaN(right)) {
    return Number.isNaN(left) && Number.isNaN(right);
  }
  return Math.abs(left - right) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(left), Math.abs(right));
}

function compareArrays(name: string, left: ArrayLike<number>, right: ArrayLike<number>): string | undefined {
  if (left.length !== right.length) {
    return `${name}: length ${left.length} vs ${right.length}`;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (!sameNumber(left[index], right[index])) {
      return `${name}[${index}]: ${left[index]} vs ${right[index]}`;
    }
  }
  return undefined;
}

function compareStrings(name: string, left: string[], right: string[]): string | undefined {
  if (left.length !== right.length) {
    return `${name}: length ${left.length} vs ${right.length}`;
  }
  const index = left.findIndex((value, position) => value !== right[position]);
  return index === -1 ? undefined : `${name}[${index}]: "${left[index]}" vs "${right[index]}"`;
}

/** Returns a human-readable description of the first difference, or `undefined` when equal. */
export function findMismatch(left: QueryResult, right: QueryResult): string | undefined {
  if (left.scenario !== right.scenario) {
    return `scenario: ${left.scenario} vs ${right.scenario}`;
  }
  switch (left.scenario) {
    case "ticks": {
      const other = right as typeof left;
      return compareArrays("bars", left.bars, other.bars) ?? compareArrays("depth", left.depth, other.depth);
    }
    case "telemetry": {
      const other = right as typeof left;
      return compareArrays("indices", left.indices, other.indices) ?? compareArrays("percentiles", left.percentiles, other.percentiles);
    }
    case "bi": {
      const other = right as typeof left;
      return (
        compareStrings("rowKeys", left.rowKeys, other.rowKeys) ??
        compareStrings("colKeys", left.colKeys, other.colKeys) ??
        compareArrays("values", left.values, other.values) ??
        (left.errorCount === other.errorCount ? undefined : `errorCount: ${left.errorCount} vs ${other.errorCount}`)
      );
    }
    case "logs": {
      const other = right as typeof left;
      return left.total !== other.total ? `total: ${left.total} vs ${other.total}` : compareArrays("ids", left.ids, other.ids);
    }
    case "geo": {
      const other = right as typeof left;
      return compareArrays("counts", left.counts, other.counts) ?? compareArrays("clusters", left.clusters, other.clusters);
    }
  }
}

export function median(values: number[]): number {
  if (values.length === 0) {
    return NaN;
  }
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0 ? (ordered[middle - 1] + ordered[middle]) / 2 : ordered[middle];
}
