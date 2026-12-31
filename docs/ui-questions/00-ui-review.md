# 00 — UI Review of This Repository

This review covers the UI layer of the three demos: what was decided, why it is a good decision for data-heavy UIs, what was wrong, and what was fixed. Use it as a worked example. In interviews, "walk me through a UI you reviewed" is a very common opener.

[← Index](README.md) · [Next: React rendering and state →](01-react-rendering-and-state.md)

---

## 1. Inventory

| Demo | Components / pages | UI libraries |
|------|--------------------|--------------|
| frontend-analytics | [App.tsx](../../demos/frontend-analytics/web/src/App.tsx) (lazy tabs), [TicksPage](../../demos/frontend-analytics/web/src/pages/TicksPage.tsx), [TelemetryPage](../../demos/frontend-analytics/web/src/pages/TelemetryPage.tsx), [BiPage](../../demos/frontend-analytics/web/src/pages/BiPage.tsx), [LogsPage](../../demos/frontend-analytics/web/src/pages/LogsPage.tsx), [GeoPage](../../demos/frontend-analytics/web/src/pages/GeoPage.tsx), [EChart](../../demos/frontend-analytics/web/src/components/EChart.tsx), [UPlotChart](../../demos/frontend-analytics/web/src/components/UPlotChart.tsx), [EngineBar](../../demos/frontend-analytics/web/src/components/EngineBar.tsx), [useScenario](../../demos/frontend-analytics/web/src/components/useScenario.ts) | React 18, ECharts 5 (tree-shaken), uPlot, TanStack Table + Virtual |
| clinical-ops | [App.tsx](../../demos/clinical-ops/web/src/App.tsx) (filters, KPIs, SVG charts, custom virtual grid), [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx) (ECharts + TanStack Virtual grid), [libraryAdapters.ts](../../demos/clinical-ops/web/src/libraryAdapters.ts) | React 18, ECharts 5, TanStack Virtual |
| learning-image | [App.tsx](../../demos/learning-image/web/src/App.tsx) (canvas in/out, controls, histogram), [image.worker.ts](../../demos/learning-image/web/src/image.worker.ts) | React 18 only, plus the Canvas 2D API |

## 2. Decisions worth defending

| Decision | Where | Why it's right for data-heavy UI | Trade-off |
|----------|-------|----------------------------------|-----------|
| **Compute in a worker, render on the main thread** | [worker/client.ts](../../demos/frontend-analytics/web/src/worker/client.ts), clinical `analytics.worker.ts` | Aggregation over 100k–2M rows never blocks input, so INP stays low | Messages are async, so every response needs an ID and a staleness check |
| **Request IDs + latest-wins tickets** | [client.ts](../../demos/frontend-analytics/web/src/worker/client.ts), [useScenario.ts](../../demos/frontend-analytics/web/src/components/useScenario.ts), clinical `analysisTicket` | Fast filter clicks never show an older result over a newer one | Dropped results are wasted work, so cancellation is the next step |
| **Runtime validation of worker messages, capped sizes** | [protocol.ts](../../demos/frontend-analytics/web/src/worker/protocol.ts) | The worker boundary is a trust boundary, and caps prevent out-of-memory errors from bad input | A little code to keep in step with the types |
| **Thin imperative chart wrappers** | [EChart.tsx](../../demos/frontend-analytics/web/src/components/EChart.tsx), [UPlotChart.tsx](../../demos/frontend-analytics/web/src/components/UPlotChart.tsx) | Init once, `setOption` on change, `ResizeObserver`, dispose on unmount. React never diffs 100k points | You have to handle cleanup and StrictMode double-mounting yourself |
| **`notMerge: true` on option updates** | EChart wrappers | Replacing the series wholesale avoids "ghost" series after a timeframe or filter change | Slightly more work per update than merging |
| **Tree-shaken ECharts registration** | `echarts.use([...])` | Only the chart types you use are bundled | Forgetting to register a chart type is a runtime error |
| **Adapters as pure functions** | [adapters/](../../demos/frontend-analytics/web/src/adapters/echartsCandles.ts), [libraryAdapters.ts](../../demos/clinical-ops/web/src/libraryAdapters.ts) | Packed typed arrays → library options, unit-tested in Node without a browser | An extra layer, but it's where the bugs would otherwise hide |
| **Virtualized rows + worker paging + bounded page cache** | [LogsPage.tsx](../../demos/frontend-analytics/web/src/pages/LogsPage.tsx), [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx) | DOM size stays constant at 250k rows, and memory is capped by `evictPages` | Search-in-page (Ctrl+F) and printing only see the visible rows |
| **Remount the grid with `key` when filters change** | clinical `LibrarySubjectGrid key=…` | Resets scroll and cache together, so old pages are never paired with new filters | Loses the scroll position (intended) |
| **Two renderers (learning SVG vs production library)** | clinical `renderer` toggle | Teaches the trade-off: SVG is accessible and simple, canvas libraries scale | Two code paths to maintain |
| **Lazy-loaded pages** | frontend-analytics `App.tsx` | Smaller first load; each scenario brings its own libraries | The first tab switch shows a loading state |
| **CSS variables, visible focus, reduced motion** | each demo's `styles.css` | Consistent theming and baseline accessibility with no runtime cost | Canvas charts don't read CSS variables automatically (see [07](07-design-system-and-theming.md)) |
| **No `innerHTML`** | all reviewed UI files | Removes the XSS risk from user-controlled CSV and log text | Rich formatting in tooltips needs care (see [10](10-security-in-ui.md)) |

## 3. Findings and fixes

| # | Severity | Finding | Fix (done) |
|---|----------|---------|------------|
| F1 | High | **A failed page fetch blocked that page forever.** In `LibrarySubjectGrid`, the in-flight mark was cleared only when the fetch succeeded. A rejected fetch left the page marked "in flight", so it was never fetched again, and the rejection went unhandled. | Added the pure helper [`loadPageOnce`](../../demos/clinical-ops/web/src/libraryAdapters.ts), which clears the mark in `finally`. Failed pages show **"Couldn't load these rows. Retry"**, the error goes to the status bar through `onError`, and the change is unit-tested. |
| F1b | High (found while fixing F1) | The effect's per-run `active` flag dropped in-flight pages whenever the effect re-ran during scrolling. | Replaced it with a component-level `mounted` ref. Filter changes already remount the grid via `key`, so per-run cancellation wasn't needed. |
| F2 | High | **A crashed image worker left the UI busy forever.** There was no `error`/`messageerror` listener on the worker, so pending promises never settled. | [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx) now terminates the worker, rejects every pending request with a clear message, and clears the worker reference. `run()`'s `finally` then resets `busy`. |
| F3 | Medium | **Stale metrics after an error.** When the dashboard query failed, the KPIs and charts still showed the *previous* filters' numbers under the *new* filter selection. That's misleading in a clinical context. | On error the summary and forecast are cleared, so the KPIs show "—" and the charts show their placeholder, while the error message explains why. |
| F4 | Medium | **The canvas chart had no text alternative** in the clinical library renderer (an `aria-label` only). | `EChart` takes an optional `summary` and renders a visually hidden `<table>` (`.sr-only`) built by `toTrendSummaryRows` / `toSiteSummaryRows`, which use the same ranking as the chart and are tested. |

**Lesson from F1b:** a "cancel stale work" flag must match the real staleness boundary. Here that boundary was *filters* (handled by `key`), not *each effect run*.

## 4. Remaining recommendations (not changed)

| Area | Recommendation | Why |
|------|----------------|-----|
| Cancellation | Send a `cancel` message to the worker for superseded requests, or split long kernels into chunks that check a cancel flag | Latest-wins hides stale results but still spends CPU on them |
| Grid accessibility | Add arrow-key cell navigation (a roving `tabindex`) and `role="gridcell"` on the custom grids | `role="grid"` promises keyboard behaviour that isn't fully implemented |
| Theming charts | Read CSS variables into the ECharts/uPlot theme and re-apply when the colour scheme changes | Avoids dark-mode charts with light backgrounds |
| Formatting | Centralise `Intl.NumberFormat`/`DateTimeFormat` instances: clinical uses `en-US`, analytics uses the browser default | Consistent output and fewer allocations |
| Error boundaries | Wrap each lazy page in an error boundary with a "reload this panel" action | A chart library throwing on a bad option shouldn't blank the whole app |
| Observability | Record `performance.mark`/`measure` around worker round-trips and long tasks, and sample them in production | You can't keep a performance budget you don't measure |

## 5. How to talk about this review in an interview

1. Start with the **user-visible risk**: frozen UI, wrong data shown, inaccessible chart.
2. Name the **mechanism**: an in-flight flag not cleared on rejection, a missing worker `error` handler.
3. Give the **fix and the test** that proves it.
4. Finish with the **prevention**: pure helpers that are easy to test, and a checklist item for every async UI ("what happens on failure, on stale data, and on unmount?").

**Don't-miss checklist**

- For every async call: success, failure, stale response, and component unmount.
- For every canvas: a text alternative and resize/dispose handling.
- For every worker: request IDs, validation, crash handling, and termination.
- For every error: never leave old data looking current.
