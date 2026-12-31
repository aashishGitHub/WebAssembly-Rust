# 06 — Performance and Measurement

"It feels slow" isn't something you can act on. This file covers the metrics, tools and budgets that turn that complaint into specific fixes for data-heavy UIs. Benchmarking Wasm kernels themselves is covered in [Q08 Performance and benchmarking](../questions/08-performance-and-benchmarking.md).

**Prerequisites:** [01](01-react-rendering-and-state.md), [04](04-workers-and-async-ui.md). [← Accessibility](05-accessibility.md) · [Index](README.md) · [Next: Design system →](07-design-system-and-theming.md)

---

## Beginner

### Q1. What are the Core Web Vitals, and which one matters most for dashboards? ⭐
**LCP** (Largest Contentful Paint) measures load speed, **CLS** (Cumulative Layout Shift) measures visual stability, and **INP** (Interaction to Next Paint) measures responsiveness. For data-heavy apps, **INP** usually matters most, because filters, sorting and scrolling must respond quickly. Aim for INP ≤ 200 ms at the 75th percentile.

### Q2. What is a long task?
Any main-thread task longer than 50 ms. During it the page can't respond to input. Typical causes in dashboards are JSON parsing, aggregation, large React renders and chart setup.

### Q3. Why is a 16 ms budget mentioned so often?
At 60 Hz the browser has about 16.7 ms per frame to run JS, style, layout and paint. Scrolling and animation need every frame to fit, so do heavy work in a worker or spread it across frames.

### Q4. What's in the "rendering pipeline"?
JS → style → layout → paint → composite. Animating `transform`/`opacity` only needs compositing, which is cheap. Changing `top`/`height` triggers layout, which is expensive. That's why virtual rows move with `translateY`.

## Mid level

### Q1. Instrument a filter change from click to chart painted. ⭐
```ts
performance.mark("filter:start");
const result = await request({ type: "dashboard", filters });
performance.mark("worker:done");
setSummary(result);
requestAnimationFrame(() => setTimeout(() => {      // after the next paint
  performance.mark("paint:done");
  performance.measure("filter→paint", "filter:start", "paint:done");
}));
```
Report it with `PerformanceObserver`, and in production sample the 75th and 95th percentiles. Separate the *worker compute*, *transfer* and *render* stages, as the demos show in their timing chips.

### Q2. Find what is slow with DevTools.
In the Performance panel, record the interaction and look for red long tasks. The bottom-up view shows the heaviest functions, and the React Profiler shows the slowest components. Look for "Recalculate style" and "Layout" storms, which come from reading layout in a loop. Use CPU throttling at 4–6× to simulate typical user laptops.

### Q3. Bundle performance for chart-heavy apps?
Lazy-load each page or scenario, tree-shake ECharts, load Wasm in parallel with `instantiateStreaming` and cache it, keep the first route under about 150 KB of compressed JS, and check with a bundle analyzer. See the lazy pages in [frontend-analytics App.tsx](../../demos/frontend-analytics/web/src/App.tsx).

### Q4. How do you detect memory leaks?
Use heap snapshots: do the action 10× and compare. Look for growing chart instances, detached DOM, listeners and caches. A leak shows up as the heap staying high after garbage collection. Bound every cache (as `evictPages` does) and dispose everything in effect cleanups.

## Senior

### Q1. Set a performance budget for a data-heavy product. ⭐
| Metric | Budget |
|--------|--------|
| INP (p75) | ≤ 200 ms |
| Filter → chart painted (p95, 1M rows) | ≤ 300 ms |
| Scroll frame time | < 1% of frames over 16 ms |
| Initial JS (compressed) | ≤ 150 KB |
| Wasm module | ≤ 300 KB compressed, cached |
| Memory after 30 min of use | ≤ 1.2× the steady state |

Enforce it with Lighthouse CI or Playwright traces in CI, and RUM dashboards in production.

### Q2. Lab vs field data: why do both matter?
Lab data (Lighthouse, Playwright) is repeatable and catches regressions before merging. Field data (RUM via `web-vitals`) shows real devices, real data sizes and real extensions. The 75th percentile in the field is the truth, and lab data is the early warning.

### Q3. When is Wasm *not* the performance fix?
When the bottleneck is DOM or rendering (too many nodes, layout thrash), JSON parsing on the main thread, network, or very small inputs where the boundary-crossing overhead dominates. Profile first. See [Q11 When not to use Wasm](../questions/11-when-not-to-use-wasm.md).

### Q4. Scheduling work on the main thread?
Split it into chunks and yield with `scheduler.yield()` (where available) or `setTimeout(0)`. Use `requestIdleCallback` for low-priority prefetching, `startTransition` for non-urgent React updates, and `requestAnimationFrame` for visual updates only.

## Architect

### Q1. Make performance an org capability, not a hero effort.
Run shared RUM (with `web-vitals`, tagged by route, feature and data size). Keep per-team budgets with alerts, run CI performance tests on representative datasets, review performance in design docs, and publish a "performance cookbook" (patterns from this bank). Make a budget regression block merges the way a failing test does.

### Q2. Performance vs accessibility vs feature velocity?
They support each other more often than they conflict. Virtualization helps performance but needs ARIA work, and text alternatives cost little. When they do conflict, budget explicitly (for example, the hidden data table is only built for the top-N rows) rather than skipping accessibility.

## In this repo
- Timing chips for compute, transfer and render: [EngineBar.tsx](../../demos/frontend-analytics/web/src/components/EngineBar.tsx)
- Frame-gap meter: `frameGapMs` in [clinical App.tsx](../../demos/clinical-ops/web/src/App.tsx)
- JS vs Wasm compute and round-trip times: [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx)

## Industry use cases
- **Trading:** p99 tick-to-pixel latency under 50 ms.
- **Observability:** queries over 1B points, with interactive zoom under 200 ms by fetching pre-aggregated levels of detail.
- **Retail BI:** pivots over a 2M-row CSV in the browser, timed end to end.

## Production scenarios
**P1. INP regressed from 120 to 450 ms after a release.** *Cause:* a new tooltip formatter that runs `Intl.NumberFormat` construction per point per hover. *Fix:* cache the formatter instances. *Prevention:* an INP check in CI on the hover interaction.

**P2. A dashboard tab uses 2 GB after a day.** *Cause:* a chart instance is never disposed on tab switch. *Fix:* dispose in the cleanup. *Prevention:* a mount/unmount loop test with a heap check.

## Don't-miss checklist
- Know INP, LCP, CLS and long tasks, and what the 16 ms frame budget means.
- Measure each stage (compute, transfer, render) with marks.
- Budgets enforced in CI and RUM in production.
- Profile before choosing Wasm; the DOM is often the real bottleneck.
