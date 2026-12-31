# UI Questions: Data-Heavy, Modern UI Systems

This question bank covers the **UI layer** of data-heavy front ends: canvas charts, virtualized grids, worker-backed state, and Wasm kernels behind React components. It starts with a review of this repository's own UI components, then has twelve topic files. Each file runs from **Beginner** to **Architect** level, followed by **industry use cases** and **production scenarios**.

[← Back to the repository README](../../README.md) · Related: [Question bank](../questions/README.md) · [Q05 Charts](../questions/05-charts-at-scale.md) · [Q06 Tables](../questions/06-tables-and-grids-at-scale.md) · [Q13 System design](../questions/13-frontend-system-design-architect.md)

---

## Start here

| # | File | Focus |
|---|------|-------|
| 00 | [UI review of this repo](00-ui-review.md) | The decisions behind each demo's UI, four findings that were fixed, and the remaining recommendations |
| 01 | [React rendering and state](01-react-rendering-and-state.md) | Re-renders, memoisation, keys, where state lives, transitions, external stores |
| 02 | [Chart and canvas wrappers](02-chart-and-canvas-wrappers.md) | Imperative libraries inside React: init, update, resize, dispose |
| 03 | [Grids and virtualization](03-grids-and-virtualization.md) | Virtual rows, paged data sources, page caches, row identity, sticky headers |
| 04 | [Workers and async UI](04-workers-and-async-ui.md) | Request IDs, latest-wins, cancellation, transfer vs copy, crash handling |
| 05 | [Accessibility](05-accessibility.md) | Text alternatives for canvas, grid semantics, keyboard, live regions, motion |
| 06 | [Performance and measurement](06-performance-and-measurement.md) | INP/LCP, long tasks, budgets, profiling, memory leaks |
| 07 | [Design system and theming](07-design-system-and-theming.md) | Tokens, CSS variables, dark mode for canvas, density, component APIs |
| 08 | [Testing UI](08-testing-ui.md) | Pure adapters, component tests, worker fakes, parity tests, visual regression |
| 09 | [Error, loading and empty states](09-error-loading-empty-states.md) | Skeletons, stale data, partial failure, retry, error boundaries |
| 10 | [Security in UI](10-security-in-ui.md) | XSS in tooltips/cells, CSP for Wasm, CSV injection, message validation |
| 11 | [i18n and formatting](11-i18n-and-formatting.md) | `Intl` numbers and dates, time zones, locale sorting, RTL |
| 12 | [Industry use cases](12-industry-use-cases.md) | Trading, observability, BI, healthcare, geo/logistics, media editing |

## How each topic file is organised

1. **Beginner**: vocabulary and the "why".
2. **Mid**: implementing it correctly.
3. **Senior**: trade-offs, failure modes, measurement.
4. **Architect**: standards across teams, build vs buy, governance.
5. **In this repo**: links to the real components that show the topic.
6. **Industry use cases** and **production scenarios** (symptom → cause → fix → prevention).
7. **Don't-miss checklist**: the points to say out loud in an interview.

⭐ marks the most frequently asked questions.

## Suggested study order

| Goal | Read |
|------|------|
| First data-heavy UI job (Beginner/Mid) | 00 → 01 → 02 → 03 → 09 → 05 |
| Senior frontend interview | All of the above, then 04 → 06 → 08 → 10 → 11 |
| Staff / architect interview | 00, then the Architect tiers of every file → 07 → 12 → [Q13](../questions/13-frontend-system-design-architect.md) |

## Demos referenced

- **frontend-analytics**: five scenarios (ticks, telemetry, BI pivot, logs, geo) with ECharts, uPlot and TanStack Table/Virtual over one worker. [App.tsx](../../demos/frontend-analytics/web/src/App.tsx)
- **clinical-ops**: a dashboard with KPIs, a hand-built SVG renderer *or* ECharts, and a worker-paged virtual grid. [App.tsx](../../demos/clinical-ops/web/src/App.tsx)
- **learning-image**: an image-processing lab with JS vs Wasm in a worker. [App.tsx](../../demos/learning-image/web/src/App.tsx)
