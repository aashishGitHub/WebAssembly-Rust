# 01 — React Rendering and State in Data-Heavy UIs

React is good at *describing* UI, but it is not designed to diff 100,000 data points. This file covers how to keep React fast when the data is huge: what triggers a render, what to memoise, where state should live, and how to keep heavy data out of React's diffing.

**Prerequisites:** basic React hooks. [← Review](00-ui-review.md) · [Index](README.md) · [Next: Chart wrappers →](02-chart-and-canvas-wrappers.md)

---

## Beginner

### Q1. What causes a React component to re-render? ⭐
A component re-renders when its own state changes, when its parent re-renders (unless it's wrapped in `memo` and its props are equal), or when a context it reads changes. A re-render means the component function runs again; it doesn't necessarily touch the DOM. The cost becomes noticeable when the render does heavy work or creates many elements.

### Q2. Why shouldn't 100k rows or points go through React state as JSX?
React builds one element per item and diffs them all on every update, so a tick or a filter change becomes 100k allocations plus a reconciliation pass. Keep the raw data **outside** React: in a worker, a typed array, or the chart library. Give React only what's visible (a page of rows) or a handle (chart options).

### Q3. What does `key` do, and why is "index as key" risky in a sortable grid?
A `key` tells React which element is which between renders. If you use the array index, sorting reuses the DOM node and component state of row 0 for whatever ends up at position 0, so focus, expanded state and input values end up on the wrong row. Use a stable row ID. Deliberately *changing* a key remounts a component; this repo uses that to reset a grid when filters change.

### Q4. `useMemo` vs `useCallback` vs `memo`: what does each do?
`useMemo` caches a computed value, `useCallback` caches a function's identity, and `memo` skips re-rendering a component when its props are shallow-equal. They only help when an identity actually matters, for example as a prop of a memoised child, an effect dependency, or a chart `option` that triggers `setOption`.

## Mid level

### Q1. A chart wrapper calls `setOption` on every keystroke in an unrelated input. Why, and how do you fix it? ⭐
The parent builds the `option` object inline, so every render produces a new identity and the wrapper's `useEffect([option])` fires each time. Build the option with `useMemo` from the data it depends on, or move the unrelated input's state into a smaller child component so typing doesn't re-render the chart's parent.

```tsx
const option = useMemo(() => toCandleOption(candles), [candles]); // identity changes only with data
<EChart option={option} height={320} label="Price candles" />
```

### Q2. Where should each kind of state live?
| State | Home |
|-------|------|
| Raw dataset (MBs) | Worker / Wasm memory / typed array, never React state |
| Query (filters, sort, page) | React state, or the URL for shareable views |
| Derived view (visible rows, chart series) | React state set from worker responses |
| Ephemeral UI (hover, open menu) | Local component state |
| Cross-cutting (theme, locale) | Context, which changes rarely |

### Q3. How do you stop a fast filter from showing an older result after a newer one?
Use **latest-wins** handling. Increment a ticket for each request and ignore any response whose ticket is no longer current, as in this repo's `analysisTicket` and [useScenario.ts](../../demos/frontend-analytics/web/src/components/useScenario.ts). React 18's `useTransition`/`useDeferredValue` keep typing responsive, but they don't replace the staleness check for async results.

### Q4. When is `useSyncExternalStore` the right tool?
Use it when the source of truth lives *outside* React (a worker-backed store, a WebSocket feed, a Wasm engine) and several components subscribe to it. It gives consistent snapshots during concurrent rendering, so different components can't show different versions ("tearing"). Batch updates, for example once per animation frame, so a 50 Hz feed doesn't cause 50 renders a second.

### Q5. What does StrictMode's double-mount reveal in this code?
In development, effects run → clean up → run again, which exposes cleanup that is missing or wrong: a chart that was never disposed, a worker that was never terminated, a `ResizeObserver` that was never disconnected. The wrappers in this repo dispose and clean up in their effect cleanup, so they survive the double mount.

## Senior

### Q1. Design the state flow for a dashboard with filters, 5 charts and a 250k-row grid. ⭐
The **query state** (the filters) lives in React or the URL. One request goes to a worker, which returns **packed results per widget** (summaries, chart series, row count). The charts get memoised options from pure adapters, and the grid gets a row count plus a page fetcher, remounted by `key` when the query changes. Every response carries a ticket, and on error the derived view is cleared rather than left stale. This is the shape of [clinical-ops App.tsx](../../demos/clinical-ops/web/src/App.tsx).

### Q2. Context vs a store library (Redux/Zustand/Jotai) for data-heavy apps?
Context re-renders *every* consumer when its value changes, which is fine for theme or locale but bad for high-frequency data. Store libraries with selectors re-render only the components whose selected slice changed. For very high-frequency data, push the updates straight into the chart through its imperative API and keep React out of that path entirely.

### Q3. How do you profile and fix "the whole page re-renders on hover"?
Turn on "Highlight updates" in React DevTools and use the Profiler's "why did this render". Common fixes: move the hover state down into the component that uses it, memoise expensive children, split contexts, and pass stable callbacks. Measure before and after with the Profiler's commit durations and with INP.

### Q4. What breaks when a component mixes React-managed DOM and imperative DOM?
React may reorder or remove nodes that the library is drawing into, and the library may add nodes React doesn't know about. Give the library a dedicated container div that React never renders children into, create the library in an effect, and destroy it in the cleanup. This is the "thin wrapper" pattern in [EChart.tsx](../../demos/frontend-analytics/web/src/components/EChart.tsx).

## Architect

### Q1. What state-management standard would you set for many data-heavy teams?
1. Raw data never goes into React state.
2. Async results always carry a ticket or request ID.
3. Use one store pattern with selectors (pick one library).
4. URL state for shareable views.
5. Rendering-boundary components (chart, grid) only accept memoised inputs.

Enforce it with lint rules (`exhaustive-deps`), a shared `useWorkerQuery` hook, and code-review checklists.

### Q2. Server components / SSR for data-heavy dashboards?
Render the **shell** on the server (layout, filters, the first KPIs) so it appears fast. Charts and grids stay client-only, because they need canvas, workers and interaction. Don't serialise large datasets into HTML. Stream a small summary, and let the client fetch the bulk data in binary or columnar form.

## In this repo
- Latest-wins + paired results: [useScenario.ts](../../demos/frontend-analytics/web/src/components/useScenario.ts), clinical `analysisTicket` in [App.tsx](../../demos/clinical-ops/web/src/App.tsx)
- Remount-by-key to reset a grid: `LibrarySubjectGrid key=…` in [App.tsx](../../demos/clinical-ops/web/src/App.tsx)
- Memoised chart options: [BiPage.tsx](../../demos/frontend-analytics/web/src/pages/BiPage.tsx)

## Industry use cases
- **Trading blotter:** prices update at 50 Hz, so updates go through an imperative path or a batched external store rather than React state per tick.
- **BI explorer:** the filters live in the URL so analysts can share views, and the results come from a worker.

## Production scenarios
**P1. Typing in search lags by 300 ms.** *Cause:* every keystroke re-renders the page, which rebuilds chart options and re-filters 200k rows on the main thread. *Fix:* `useDeferredValue` for the query, filtering in a worker, and memoised options. *Prevention:* an INP budget enforced in CI with a Playwright trace.

**P2. A wrong row stays highlighted after sorting.** *Cause:* `key={index}`. *Fix:* a stable row ID as the key. *Prevention:* a lint rule plus a test that sorts and then checks the selection.

## Don't-miss checklist
- Keep raw data out of React. React renders only the visible slice and the handles.
- Use stable identities (`useMemo`/`useCallback`) for anything in a dependency list or passed as a prop to a memoised component.
- Async staleness needs tickets; transitions alone don't handle it.
- Effect cleanup must survive StrictMode's double mount.
