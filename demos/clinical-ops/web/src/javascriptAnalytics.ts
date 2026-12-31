import {
  HEADER_WIDTH,
  ROW_WIDTH,
  SITE_COUNT,
  SITE_WIDTH,
  SUMMARY_LENGTH,
  WEEK_COUNT,
} from "./model.ts";
import type { Filters } from "./model.ts";

export function analyzeInJavaScript(
  rows: Uint32Array,
  filters: Filters,
): Uint32Array {
  const summary = new Uint32Array(SUMMARY_LENGTH);

  for (let offset = 0; offset < rows.length; offset += ROW_WIDTH) {
    const country = rows[offset + 2];
    const status = rows[offset + 3];
    if (
      (filters.country !== -1 && country !== filters.country) ||
      (filters.status !== -1 && status !== filters.status)
    ) {
      continue;
    }
    addRowToSummary(summary, rows, offset);
  }

  return summary;
}

/** Mirrors Rust `add_record`: folds one packed row into a summary. */
export function addRowToSummary(summary: Uint32Array, rows: Uint32Array, offset: number): void {
  const site = rows[offset + 1];
  const status = rows[offset + 3];
  const week = rows[offset + 4];
  const adherence = rows[offset + 5];

  summary[0] += 1;

  const siteOffset = HEADER_WIDTH + WEEK_COUNT + site * SITE_WIDTH;
  summary[siteOffset] = site;
  summary[siteOffset + 1] += 1;

  if (status === 2) {
    summary[2] += 1;
    summary[siteOffset + 3] += 1;
  }
  if (status === 1) {
    summary[3] += 1;
  }
  if (status === 3) {
    summary[4] += 1;
  }
  if (status === 1 || status === 3 || status === 4) {
    summary[1] += 1;
    summary[5] += adherence;
    summary[6] += 1;
    summary[HEADER_WIDTH + week] += 1;
    summary[siteOffset + 2] += 1;
    summary[siteOffset + 4] += adherence;
  }
}

/** "All" plus six countries × "all" plus five statuses. */
export const COUNTRY_SLOTS = 7;
export const STATUS_SLOTS = 6;

export function cacheSlot(filters: Filters): number {
  return (filters.country + 1) * STATUS_SLOTS + (filters.status + 1);
}

/**
 * Pre-aggregates all 42 filter combinations in one pass (each row updates four summaries).
 * Dashboard reads become O(1) lookups: ~25 KB of memory traded for an O(N) scan per filter click.
 */
export function buildSummaryCache(rows: Uint32Array): Uint32Array[] {
  const cache = Array.from({ length: COUNTRY_SLOTS * STATUS_SLOTS }, () => new Uint32Array(SUMMARY_LENGTH));
  for (let offset = 0; offset < rows.length; offset += ROW_WIDTH) {
    const country = rows[offset + 2];
    const status = rows[offset + 3];
    for (const countryFilter of [-1, country]) {
      for (const statusFilter of [-1, status]) {
        addRowToSummary(cache[cacheSlot({ country: countryFilter, status: statusFilter })], rows, offset);
      }
    }
  }
  return cache;
}

/**
 * Remembers the row positions for the current grid filter. A filter change costs one O(N)
 * scan; every scroll page afterwards is an O(page size) slice instead of a rescan.
 */
export class FilteredIndexPager {
  private key = "";
  private ids = new Uint32Array(0);
  private readonly rows: Uint32Array;

  constructor(rows: Uint32Array) {
    this.rows = rows;
  }

  page(filters: Filters, offset: number, limit: number): Uint32Array {
    const key = `${filters.country}:${filters.status}`;
    if (key !== this.key) {
      const ids: number[] = [];
      for (let position = 0; position * ROW_WIDTH < this.rows.length; position += 1) {
        const country = this.rows[position * ROW_WIDTH + 2];
        const status = this.rows[position * ROW_WIDTH + 3];
        if ((filters.country === -1 || country === filters.country) && (filters.status === -1 || status === filters.status)) {
          ids.push(position);
        }
      }
      this.ids = Uint32Array.from(ids);
      this.key = key;
    }
    const start = Math.min(offset, this.ids.length);
    const end = Math.min(start + limit, this.ids.length);
    const page = new Uint32Array((end - start) * ROW_WIDTH);
    for (let index = start; index < end; index += 1) {
      const source = this.ids[index] * ROW_WIDTH;
      page.set(this.rows.subarray(source, source + ROW_WIDTH), (index - start) * ROW_WIDTH);
    }
    return page;
  }
}

export function forecastInJavaScript(weekly: Uint32Array, horizon: number): Float64Array {
  const start = Math.max(0, weekly.length - 8);
  const window = weekly.slice(start);
  const count = window.length;
  const meanX = (count - 1) / 2;
  const meanY = window.reduce((sum, value) => sum + value, 0) / count;
  let numerator = 0;
  let denominator = 0;

  for (let index = 0; index < count; index += 1) {
    numerator += (index - meanX) * (window[index] - meanY);
    denominator += (index - meanX) ** 2;
  }

  const slope = denominator === 0 ? 0 : numerator / denominator;
  const result = new Float64Array(horizon);
  for (let step = 1; step <= horizon; step += 1) {
    const x = count - 1 + step;
    result[step - 1] = Math.max(0, meanY + slope * (x - meanX));
  }
  return result;
}

export function getPageInJavaScript(
  rows: Uint32Array,
  filters: Filters,
  offset: number,
  limit: number,
): Uint32Array {
  const page: number[] = [];
  let matched = 0;

  for (let index = 0; index < rows.length; index += ROW_WIDTH) {
    const country = rows[index + 2];
    const status = rows[index + 3];
    if (
      (filters.country !== -1 && country !== filters.country) ||
      (filters.status !== -1 && status !== filters.status)
    ) {
      continue;
    }
    if (matched >= offset && page.length < limit * ROW_WIDTH) {
      for (let column = 0; column < ROW_WIDTH; column += 1) {
        page.push(rows[index + column]);
      }
    }
    matched += 1;
    if (page.length === limit * ROW_WIDTH) {
      break;
    }
  }

  return Uint32Array.from(page);
}
