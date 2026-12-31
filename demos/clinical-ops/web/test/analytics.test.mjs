import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeInJavaScript,
  forecastInJavaScript,
  getPageInJavaScript,
} from "../src/javascriptAnalytics.ts";
import { generateSyntheticRecords } from "../src/syntheticData.ts";
import {
  getVirtualPageWindow,
  HEADER_WIDTH,
  PAGE_SIZE,
  ROW_WIDTH,
  SITE_COUNT,
  SITE_WIDTH,
  SUMMARY_LENGTH,
  VISIBLE_ROWS,
  WEEK_COUNT,
} from "../src/model.ts";

const sampleRows = Uint32Array.of(
  10_001, 2, 1, 1, 4, 90,
  10_002, 2, 1, 2, 4, 0,
  10_003, 3, 0, 3, 5, 80,
);

test("generates stable, well-formed synthetic rows from a fixed seed", () => {
  const first = generateSyntheticRecords(100, 1234);
  const second = generateSyntheticRecords(100, 1234);

  assert.equal(first.length, 100 * ROW_WIDTH);
  assert.deepEqual(first, second);
  for (let offset = 0; offset < first.length; offset += ROW_WIDTH) {
    assert.ok(first[offset + 1] < SITE_COUNT);
    assert.ok(first[offset + 2] < 6);
    assert.ok(first[offset + 3] < 5);
    assert.ok(first[offset + 4] < WEEK_COUNT);
    assert.ok(first[offset + 5] <= 100);
  }
});

test("aggregates header totals, weekly enrollment, and site metrics", () => {
  const summary = analyzeInJavaScript(sampleRows, { country: -1, status: -1 });
  const siteTwoOffset = HEADER_WIDTH + WEEK_COUNT + 2 * SITE_WIDTH;

  assert.equal(summary.length, SUMMARY_LENGTH);
  assert.deepEqual([...summary.slice(0, HEADER_WIDTH)], [3, 2, 1, 1, 1, 170, 2]);
  assert.equal(summary[HEADER_WIDTH + 4], 1);
  assert.equal(summary[HEADER_WIDTH + 5], 1);
  assert.deepEqual(
    [...summary.slice(siteTwoOffset, siteTwoOffset + SITE_WIDTH)],
    [2, 2, 1, 1, 90],
  );
});

test("applies country and status filters to the same aggregates and grid rows", () => {
  const filters = { country: 1, status: 2 };
  const summary = analyzeInJavaScript(sampleRows, filters);
  const page = getPageInJavaScript(sampleRows, filters, 0, 10);

  assert.equal(summary[0], 1);
  assert.equal(summary[1], 0);
  assert.equal(summary[2], 1);
  assert.deepEqual([...page], [...sampleRows.slice(ROW_WIDTH, ROW_WIDTH * 2)]);
});

test("projects a linear trend and handles a flat series", () => {
  assert.deepEqual(
    [...forecastInJavaScript(Uint32Array.of(1, 2, 3, 4), 2)],
    [5, 6],
  );
  assert.deepEqual(
    [...forecastInJavaScript(new Uint32Array(8).fill(5), 4)],
    [5, 5, 5, 5],
  );
});

test("virtualized page windows cover the viewport at every page boundary", () => {
  for (let firstVisibleRecord = 0; firstVisibleRecord < 2_000; firstVisibleRecord += 1) {
    const { offset, localStart } = getVirtualPageWindow(firstVisibleRecord);
    assert.equal(offset + localStart, firstVisibleRecord);
    assert.ok(localStart + VISIBLE_ROWS <= PAGE_SIZE);
  }
});

test("pre-aggregated cache equals a full scan for all 42 filter combinations", async () => {
  const { buildSummaryCache, cacheSlot } = await import("../src/javascriptAnalytics.ts");
  const rows = generateSyntheticRecords(5_000, 99);
  const cache = buildSummaryCache(rows);
  assert.equal(cache.length, 42);
  for (let country = -1; country < 6; country += 1) {
    for (let status = -1; status < 5; status += 1) {
      const filters = { country, status };
      assert.deepEqual(cache[cacheSlot(filters)], analyzeInJavaScript(rows, filters), `filters ${country}/${status}`);
    }
  }
});

test("filtered-index pager returns the same pages as a rescan, including past the end", async () => {
  const { FilteredIndexPager } = await import("../src/javascriptAnalytics.ts");
  const rows = generateSyntheticRecords(5_000, 99);
  const pager = new FilteredIndexPager(rows);
  for (const filters of [{ country: -1, status: -1 }, { country: 2, status: 1 }, { country: 5, status: 4 }]) {
    for (const offset of [0, 37, 200, 4_990, 10_000]) {
      assert.deepEqual(pager.page(filters, offset, 200), getPageInJavaScript(rows, filters, offset, 200));
    }
  }
});

test("library adapters: trend joins forecast to the last actual point; sites rank by enrolment", async () => {
  const { toTrendOption, toSiteBarOption } = await import("../src/libraryAdapters.ts");
  const trend = toTrendOption([1, 2, 3], Float64Array.of(4.04, 5));
  assert.deepEqual(trend.xAxis.data, ["W1", "W2", "W3", "W4", "W5"]);
  assert.deepEqual(trend.series[1].data, [null, null, 3, 4, 5]);

  const sites = [0, 1, 2].map((site) => ({ site, screened: 0, enrolled: [5, 9, 5][site], screenFailed: 0, adherenceTotal: 0 }));
  const bars = toSiteBarOption(sites, 2);
  // Horizontal bar charts draw the first category at the bottom, so the ranking is reversed.
  assert.deepEqual(bars.yAxis.data, ["Site 01", "Site 02"]);
  assert.deepEqual(bars.series[0].data, [5, 9]);
});

test("library grid paging helpers: page ranges and bounded cache eviction", async () => {
  const { pagesForRange, evictPages } = await import("../src/libraryAdapters.ts");
  assert.deepEqual(pagesForRange(190, 215, 200), [0, 1]);
  assert.deepEqual(pagesForRange(5, 4, 200), []);

  const cache = new Map([[1, "a"], [2, "b"], [3, "c"], [4, "d"], [9, "needed"]]);
  const trimmed = evictPages(cache, [9], 3);
  assert.deepEqual([...trimmed.keys()], [3, 4, 9], "keeps needed pages plus the most recent others");
  assert.equal(evictPages(cache, [9], 10), cache, "under budget: unchanged");
});

test("loadPageOnce dedupes in-flight pages and clears the mark after a failure so retry works", async () => {
  const { loadPageOnce } = await import("../src/libraryAdapters.ts");
  const inFlight = new Set();
  let calls = 0;
  const failing = () => {
    calls += 1;
    return Promise.reject(new Error("worker busy"));
  };

  const first = loadPageOnce(inFlight, 4, failing);
  assert.equal(loadPageOnce(inFlight, 4, failing), undefined, "second request while in flight is skipped");
  await assert.rejects(first, /worker busy/);
  assert.equal(inFlight.has(4), false, "failure clears the in-flight mark");

  const retry = loadPageOnce(inFlight, 4, () => Promise.resolve(["row"]));
  assert.deepEqual(await retry, ["row"]);
  assert.equal(calls, 1);
  assert.equal(inFlight.size, 0);

  const throwing = loadPageOnce(inFlight, 5, () => {
    throw new Error("sync throw");
  });
  await assert.rejects(throwing, /sync throw/);
  assert.equal(inFlight.has(5), false, "a synchronous throw also clears the mark");
});

test("chart text alternatives match the chart data", async () => {
  const { toTrendSummaryRows, toSiteSummaryRows } = await import("../src/libraryAdapters.ts");
  assert.deepEqual(toTrendSummaryRows([3, 5], new Float64Array([6.04])), [
    ["Week 1", "3 enrolled"],
    ["Week 2", "5 enrolled"],
    ["Week 3", "6 estimated"],
  ]);
  const site = (id, enrolled) => ({ site: id, screened: 0, enrolled, screenFailed: 0, adherenceTotal: 0 });
  assert.deepEqual(toSiteSummaryRows([site(0, 2), site(1, 9), site(2, 9)], 2), [
    ["Site 02", "9 enrolled"],
    ["Site 03", "9 enrolled"],
  ]);
});
