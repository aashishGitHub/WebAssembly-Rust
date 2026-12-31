# 03 — Grids and Virtualization

Data grids are the most common data-heavy component, and also where performance, accessibility and correctness bugs pile up. This file covers the **UI side** of grids: virtual rendering, paged data sources, caches, identity and keyboard. Indexing, sorting and pivots are covered in [Q06 Tables at scale](../questions/06-tables-and-grids-at-scale.md).

**Prerequisites:** [01](01-react-rendering-and-state.md). [← Charts](02-chart-and-canvas-wrappers.md) · [Index](README.md) · [Next: Workers →](04-workers-and-async-ui.md)

---

## Beginner

### Q1. What is virtualization, and what does it cost? ⭐
Virtualization renders only the rows in view plus a small "overscan", and moves them with `transform` inside a spacer as tall as all the rows together. The DOM stays at about 50 rows whether there are 1,000 or 1,000,000. The costs: browser find (Ctrl+F) and printing only see the rendered rows, screen readers need `aria-rowcount`/`aria-rowindex`, and rows with variable height need measuring.

### Q2. Fixed vs variable row height?
A fixed height makes it easy to compute which rows are in view, and makes scrolling smooth. With variable heights you need measurement (TanStack Virtual's `measureElement`), so the content may jump as rows are measured. Data-dense grids usually use a fixed height and truncate cells, with a details panel for long text.

### Q3. Client-side vs server-style paging?
Client-side: all the data is in the browser and the grid slices it. Server-style: the grid asks for `offset/limit` pages from a data source. That source can be a real server **or a worker holding the data in Wasm**, as in this repo. Use server-style paging when the data is large or the filtering is expensive.

### Q4. Headless (TanStack) vs batteries-included (AG Grid)?
A headless library gives you state and logic (sorting, column models), and you render the markup. That means full control and a small bundle, but you build keyboard support and accessibility yourself. AG Grid gives you everything (editing, pinning, keyboard, ARIA), with a bigger bundle and its own way of doing things. Enterprise features need a licence.

## Mid level

### Q1. Build a worker-paged virtual grid: what are the moving parts? ⭐
1. A virtualizer with `count = rowCount` and a fixed `estimateSize`.
2. Work out the pages needed from the first and last visible index (`pagesForRange`).
3. Fetch the missing pages, **deduplicating in-flight requests** and **clearing the in-flight mark on failure** (`loadPageOnce`).
4. A bounded cache (`evictPages`) so scrolling through 250k rows doesn't grow memory.
5. A placeholder row while a page loads, and an error row with Retry when it fails.
6. Reset on query change by remounting with `key`.

See [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx) and [libraryAdapters.ts](../../demos/clinical-ops/web/src/libraryAdapters.ts). Finding F1 in [00](00-ui-review.md) is exactly step 3 going wrong.

### Q2. Why remount the grid with `key` when filters change, instead of clearing state?
Remounting resets the page cache, the in-flight set, the failed set and the scroll position **atomically**. Clearing them by hand in an effect leaves a render in between where page 3 of the *old* query sits under the *new* filters.

### Q3. How do you keep the header aligned and sticky?
Put the header row inside the scroll container with `position: sticky; top: 0`, and use the same CSS grid template for the header and the rows. If the header sits outside the scroll area, sync `scrollLeft` for horizontal scrolling. Tell the virtualizer about the header height (`scrollMargin`).

### Q4. Why must the selection be keyed by row ID, not visual index?
Sorting, filtering and paging change visual positions. If you store "row 12 is selected", after a sort it points at a different record. Store the IDs, and map them to the visible indexes when rendering.

## Senior

### Q1. Make a virtual grid keyboard-accessible. ⭐
Use `role="grid"`, `aria-rowcount` (the total, including the header), `aria-rowindex` on each row, and `role="gridcell"`/`columnheader` on cells. Use a **roving tabindex** so that only one cell is tabbable, with Arrow keys, Home/End and PageUp/PageDown moving focus. When the focused row scrolls out of the rendered range, keep the *logical* focus position and call `scrollToIndex` before focusing again. Announce the sort direction with `aria-sort`.

### Q2. Infinite scroll vs pagination vs virtual scroll for a 1M-row audit log?
For auditors, **virtual scrolling with a known total and jump-to-row** works best: the scrollbar is accurate and a position is easy to share. Infinite "load more" makes the scrollbar meaningless, hurts the Back button and makes finding a record harder. Numbered pagination is fine for compliance exports and printing. Put the query in the URL in every case.

### Q3. Which grid performance metrics do you budget?
Frame time while scrolling (fewer than 1% of frames over 16 ms), time from a filter change to the first page shown, DOM node count (about 50 rows), memory held by the cache, and INP when clicking a column header to sort. Profile with the Performance panel's scroll recording.

### Q4. Inline editing in a virtualized grid: what can go wrong?
The editor unmounts when its row scrolls out of view and loses the draft, so keep drafts in a store keyed by row ID. Optimistic updates can conflict with a refetched page, so version the rows. Validation errors need to remain visible and announced. Focus has to come back to the cell after committing.

## Architect

### Q1. Build vs buy a grid for 10 product teams?
Buy (AG Grid) when teams need editing, pinning, grouping and Excel export quickly, and the licence cost is lower than the engineering cost. Build on TanStack when you need full design control, a tiny bundle, or a custom data source such as Wasm paging. Whichever you choose, standardise the **data-source contract** (`getRows(query, range)`) so the engine can change later.

### Q2. What does a "grid standard" define?
The data-source interface, column definition schema (formatter, sort comparator, width, pin), accessibility requirements (keyboard map, ARIA), loading/error/empty rows, export rules (CSV injection escaping, see [10](10-security-in-ui.md)), and performance budgets.

## In this repo
- [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx): TanStack Virtual, worker paging, retry
- [LogsPage.tsx](../../demos/frontend-analytics/web/src/pages/LogsPage.tsx): TanStack Table + Virtual with search
- The custom `VirtualizedGrid` in [clinical App.tsx](../../demos/clinical-ops/web/src/App.tsx): hand-built for learning

## Industry use cases
- **Order books and blotters:** fixed-height rows, flashing cell updates, pinned price column.
- **Clinical subject lists:** paged and filtered, every row auditable, keyboard-first data entry.
- **Log explorers:** millions of lines, search highlighting, jump to timestamp.

## Production scenarios
**P1. Scrolling shows "Loading…" forever for one region.** *Cause:* a failed page left marked in flight (F1). *Fix:* clear it in `finally` and show an error row with Retry. *Prevention:* unit-test the paging helper's failure path.

**P2. Memory grows to 1.5 GB after scrolling a long log.** *Cause:* an unbounded page cache. *Fix:* LRU-style eviction around the visible range. *Prevention:* a memory check in the scroll performance test.

## Don't-miss checklist
- Virtualize, use fixed row heights, `aria-rowcount`/`aria-rowindex`.
- Deduplicate in-flight pages, recover from failure, bound the cache, reset on query change.
- Selection and focus are keyed by row ID.
- Define a keyboard model, or don't claim `role="grid"`.
