# 12 — Industry Use Cases

Interviewers often frame UI questions as "you join a team building X". This file goes through six industries. For each one it gives the defining UI constraints, the architecture that fits, the questions you should expect, and the topic files to revise. Each section links back to the topic files, so you can see how the ideas combine.

**Prerequisites:** the topic files 01–11. [← i18n](11-i18n-and-formatting.md) · [Index](README.md)

---

## 1. Trading and market data

**Constraints:** 1M+ ticks per minute, latency under 50 ms from tick to pixel, candles, order books, blotters, a "stale price" warning, and audit requirements.

**UI architecture:** the WebSocket feeds a worker, which handles decoding, OHLC bucketing and order-book depth (Wasm for the heavy kernels). The main thread gets batched updates once per animation frame. Charts use uPlot or ECharts with an imperative `setData`, and the order book is a fixed-height virtual grid with flashing cells. Show staleness when the feed lags.

**Expected questions**
- How do you render 50 updates per second without re-rendering React? ([01](01-react-rendering-and-state.md), [02](02-chart-and-canvas-wrappers.md))
- Which time zone do candles use: the exchange's or the user's? ([11](11-i18n-and-formatting.md))
- How do you show the user the price is stale? ([09](09-error-loading-empty-states.md))
- Senior: walk through the end-to-end design ([Q13 prompt 4](../questions/13-frontend-system-design-architect.md)).

**Demo:** [TicksPage.tsx](../../demos/frontend-analytics/web/src/pages/TicksPage.tsx)

## 2. Observability and monitoring

**Constraints:** billions of points on the server, 200 series on screen, zoom and pan, live tail, alerts, and outage dips that must stay visible.

**UI architecture:** levels of detail fetched from the server for each zoom level, min/max downsampling so short dips aren't lost, uPlot for many lines, shared crosshairs, a URL-encoded query and time range, and partial results when some clusters fail.

**Expected questions**
- Why can LTTB hide an outage, and what do you use instead? ([Q05](../questions/05-charts-at-scale.md))
- How do you keep 10 synced charts at 60 fps? ([06](06-performance-and-measurement.md))
- What happens when 1 of 4 data sources fails? ([09](09-error-loading-empty-states.md))

**Demo:** [TelemetryPage.tsx](../../demos/frontend-analytics/web/src/pages/TelemetryPage.tsx), [LogsPage.tsx](../../demos/frontend-analytics/web/src/pages/LogsPage.tsx)

## 3. BI and analytics (self-serve)

**Constraints:** user-uploaded CSVs (2M rows), pivots, drill-down, sharing, export to Excel, white-label theming.

**UI architecture:** parse and index in a worker (Wasm columnar), pivot via the worker, a virtualized pivot grid, ECharts for the chart types, design tokens per tenant, and a safe CSV export.

**Expected questions**
- Build or buy the pivot grid? ([03](03-grids-and-virtualization.md), [Q06](../questions/06-tables-and-grids-at-scale.md))
- Formula injection on export, and XSS in tooltips ([10](10-security-in-ui.md))
- Theming charts per tenant ([07](07-design-system-and-theming.md))

**Demo:** [BiPage.tsx](../../demos/frontend-analytics/web/src/pages/BiPage.tsx)

## 4. Healthcare and clinical operations

**Constraints:** regulated (HIPAA/GxP), auditable, accessible (procurement needs an ACR), never show wrong or stale data, PHI minimisation, sites across time zones.

**UI architecture:** de-identified or aggregated data in the client, a worker computing KPIs and paged subject lists, an accessible chart with a data table, a per-widget error state that clears stale numbers, and an audit log of exports.

**Expected questions**
- How do you guarantee a chart never shows the previous filter's data? ([09](09-error-loading-empty-states.md); F3 in [00](00-ui-review.md))
- How is a canvas chart accessible to an auditor using a screen reader? ([05](05-accessibility.md); F4)
- What PHI must never reach logs or error trackers? ([10](10-security-in-ui.md))
- How do you validate (test) the UI for a regulated release? ([08](08-testing-ui.md))

**Demo:** [clinical-ops App.tsx](../../demos/clinical-ops/web/src/App.tsx), [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx)

## 5. Geo, logistics and mobility

**Constraints:** 500k+ points, clustering on zoom, live vehicle positions, routes, ETAs in local zones, mobile devices.

**UI architecture:** WebGL maps (MapLibre or deck.gl), clustering in a worker or Wasm (grid or supercluster), a viewport-driven query, a sidebar list virtualized and in sync with the map, and a reduced-data mode on mobile.

**Expected questions**
- Clustering where: server, worker or GPU? ([04](04-workers-and-async-ui.md), [Q13 prompt 2](../questions/13-frontend-system-design-architect.md))
- Keeping the selection in sync between the map and the list ([01](01-react-rendering-and-state.md), [03](03-grids-and-virtualization.md))
- Performance on mid-range phones ([06](06-performance-and-measurement.md))

**Demo:** [GeoPage.tsx](../../demos/frontend-analytics/web/src/pages/GeoPage.tsx)

## 6. Media and image editing

**Constraints:** multi-MB pixel buffers, real-time slider previews, undo history, files must stay local (privacy), GPU vs CPU.

**UI architecture:** pixel kernels in a worker with Wasm/SIMD, transferable buffers, a low-resolution preview while dragging and full resolution on release, cancellation of superseded work, crash handling, and a histogram as an accessible summary.

**Expected questions**
- Transfer vs copy, and the detached-buffer bug ([04](04-workers-and-async-ui.md))
- What if the worker crashes mid-operation? (F2 in [00](00-ui-review.md))
- An undo stack for large images, considering memory ([06](06-performance-and-measurement.md))

**Demo:** [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx)

---

## Cross-industry comparison

| Concern | Trading | Observability | BI | Healthcare | Geo | Media |
|---------|---------|---------------|----|------------|-----|-------|
| Main renderer | uPlot/canvas | uPlot | ECharts + grid | ECharts/SVG + grid | WebGL | Canvas/WebGL |
| Worst failure | stale price | hidden outage | wrong total | wrong patient data shown | wrong location/ETA | lost work |
| Key state | stale indicator | partial results | query in URL | clear-on-error | viewport query | undo stack |
| Compliance | MiFID/SEC audit | — | tenant data rules | HIPAA/GxP, accessibility | privacy of location | local-only files |
| Wasm use | bucketing, depth | downsampling | parsing, pivot | KPI kernels | clustering | pixel filters |

## How to answer "you join team X" in an interview

1. Name the **worst failure** for that domain (the table row above).
2. Sketch the **data path**: source → worker/Wasm → adapter → renderer.
3. Pick the **renderer** by point count and interaction.
4. Cover the **states**: loading, stale, error, empty.
5. Cover **accessibility, security and i18n** for that domain.
6. State your **budgets** and how you'd measure them.

## Don't-miss checklist
- Every domain has a worst failure, so design against it first.
- The same building blocks appear in all six: worker, adapter, wrapper, virtual grid, states.
- Compliance (audit, accessibility, privacy) changes the architecture, not just the polish.
