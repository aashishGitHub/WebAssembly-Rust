export const ROW_WIDTH = 6;
export const HEADER_WIDTH = 7;
export const WEEK_COUNT = 26;
export const SITE_COUNT = 24;
export const SITE_WIDTH = 5;
export const SUMMARY_LENGTH = HEADER_WIDTH + WEEK_COUNT + SITE_COUNT * SITE_WIDTH;
export const PAGE_SIZE = 200;
export const ROW_HEIGHT = 38;
export const VIEWPORT_HEIGHT = 418;
export const VISIBLE_ROWS = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + 2;
export const PAGE_STRIDE = PAGE_SIZE - VISIBLE_ROWS + 1;

// Overlapping page windows ensure every visible viewport fits within one bounded fetch.
export function getVirtualPageWindow(firstVisibleRecord: number): {
  offset: number;
  localStart: number;
} {
  const firstRecord = Math.max(0, Math.floor(firstVisibleRecord));
  const offset = Math.floor(firstRecord / PAGE_STRIDE) * PAGE_STRIDE;
  return { offset, localStart: firstRecord - offset };
}

export const COUNTRIES = [
  "North America",
  "Western Europe",
  "Northern Europe",
  "East Asia",
  "South America",
  "Oceania",
] as const;

export const STATUSES = [
  "Screened",
  "Enrolled",
  "Screen failed",
  "Completed",
  "Withdrawn",
] as const;

export interface Filters {
  country: number;
  status: number;
}

export interface SiteMetric {
  site: number;
  screened: number;
  enrolled: number;
  screenFailed: number;
  adherenceTotal: number;
}

export interface DashboardSummary {
  screened: number;
  enrolled: number;
  screenFailed: number;
  active: number;
  completed: number;
  adherenceTotal: number;
  adherenceCount: number;
  weekly: number[];
  sites: SiteMetric[];
}

export interface SubjectRow {
  subjectId: number;
  site: number;
  country: number;
  status: number;
  week: number;
  adherence: number;
}
