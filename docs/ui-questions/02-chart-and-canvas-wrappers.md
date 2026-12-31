# 02 — Chart and Canvas Wrappers

Production chart libraries (ECharts, uPlot, Highcharts, deck.gl) are **imperative**: you create them, push data in, and destroy them. React is **declarative**. A wrapper connects the two. Getting this wrapper right prevents memory leaks, flicker, stale series and blank charts.

**Prerequisites:** [01 React rendering](01-react-rendering-and-state.md). The algorithms (LTTB, min/max) are covered in [Q05 Charts at scale](../questions/05-charts-at-scale.md). [← React](01-react-rendering-and-state.md) · [Index](README.md) · [Next: Grids →](03-grids-and-virtualization.md)

---

## Beginner

### Q1. SVG vs Canvas vs WebGL for charts? ⭐
| | SVG | Canvas 2D | WebGL |
|--|-----|-----------|-------|
| Points before it feels slow | ~1–5k | ~100k–1M | millions |
| Accessibility | DOM nodes can be labelled | opaque; needs a text alternative | opaque |
| Styling and hit-testing | CSS and DOM events | you do it yourself (libraries help) | you do it yourself |
| Good for | small, interactive, printable charts | most dashboards | maps, point clouds, dense heatmaps |

This repo's clinical demo has both: a hand-built SVG renderer and ECharts on canvas.

### Q2. What are the four lifecycle steps of a chart wrapper?
**init** once when the component mounts → **update** with `setOption`/`setData` when the inputs change → **resize** when the container changes size → **dispose** when it unmounts. See [EChart.tsx](../../demos/frontend-analytics/web/src/components/EChart.tsx).

### Q3. Why use `ResizeObserver` instead of `window.resize`?
Containers change size without the window changing: sidebars collapse, grid layouts reflow, tabs become visible. `ResizeObserver` reports the container's real size. Disconnect it in the cleanup.

### Q4. Why tree-shake ECharts with `echarts.use([...])`?
The full ECharts bundle is large. Registering only the charts, components and renderer you actually use can shrink it a lot. The cost: a chart type you forgot to register fails at run time, so cover every chart type in a smoke test.

## Mid level

### Q1. Write a minimal, leak-free ECharts wrapper. ⭐
```tsx
export function EChart({ option, height, label }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts>();
  useEffect(() => {
    const instance = echarts.init(el.current!, undefined, { renderer: "canvas" });
    chart.current = instance;
    const ro = new ResizeObserver(() => instance.resize());
    ro.observe(el.current!);
    return () => { ro.disconnect(); instance.dispose(); chart.current = undefined; };
  }, []);
  useEffect(() => { chart.current?.setOption(option, { notMerge: true, lazyUpdate: true }); }, [option]);
  return <div ref={el} style={{ height }} role="img" aria-label={label} />;
}
```
Explain each line: init in an effect (the DOM must exist), dispose in the cleanup, `notMerge` so removed series really disappear, and `lazyUpdate` to batch updates into the next frame.

### Q2. `notMerge: true` vs merging: when does each one bite?
Merging (the default) keeps series and components that aren't in the new option. So after switching from 3 series to 2, the third one stays on screen as a "ghost". `notMerge: true` replaces everything, which is correct but also resets things like the zoom state. For live streaming, use `replaceMerge: ['series']` or update only the data arrays.

### Q3. Why should adapters be pure functions, separate from the component?
`packed Float64Array → EChartsOption` is pure logic. You can unit-test it in Node with no DOM, reuse it across libraries (ECharts vs uPlot), and check it against the JS reference. See [adapters/](../../demos/frontend-analytics/web/src/adapters/echartsCandles.ts) and [libraryAdapters.ts](../../demos/clinical-ops/web/src/libraryAdapters.ts).

### Q4. How do you stream updates at 50 Hz without re-rendering React?
Keep a ring buffer outside React. On each animation frame, call `uplot.setData(columns)` or the ECharts `appendData`/`setOption({ series: [{ data }] })`. React renders only the frame around the chart and the controls. Throttle to the display's refresh rate, never to the rate messages arrive. See [UPlotChart.tsx](../../demos/frontend-analytics/web/src/components/UPlotChart.tsx).

### Q5. How do you make a canvas chart accessible?
Give the container `role="img"` and an `aria-label` that summarises it. Also provide the data as a **text alternative**, for example a visually hidden table, a "View as table" toggle, or key statistics shown as text. Use the keyboard-accessible options of the chart library, such as ECharts' `aria` decal patterns for colour-blind users. In this repo the clinical `EChart` now renders a hidden summary table (finding F4 in [00](00-ui-review.md)).

## Senior

### Q1. ECharts vs uPlot vs Recharts vs deck.gl: choose for 4 products. ⭐
| Product | Choice | Why |
|---------|--------|-----|
| Ops dashboard, many chart types | ECharts | wide range of charts, built-in `dataZoom`, canvas |
| Telemetry with 1M points, many lines | uPlot | tiny, extremely fast for time series, typed-array columns |
| Marketing site, a handful of points | Recharts / SVG | React-native API, SVG is accessible |
| Map with 500k points | deck.gl / MapLibre | WebGL, GPU picking |

### Q2. Should chart rendering move to a worker with `OffscreenCanvas`?
It can when the main thread is busy and the chart is very heavy. The costs: input events have to be forwarded from the main thread, tooltips and DOM overlays get harder, and library support varies. Usually it's simpler to move **compute** to the worker first and keep rendering on the main thread. Revisit only if profiling shows *paint* is the long task.

### Q3. Debug a chart memory leak when switching tabs.
Take heap snapshots before and after switching tabs 10 times, and look for growing `ECharts` instances or detached canvases. Common causes: `dispose` missing from the cleanup, a global event listener (`window.resize`) that's never removed, closures holding the data, or the instance stored in a module-level map. Fix the cleanup and add a test that mounts and unmounts many times and checks `echarts.getInstanceByDom` is gone.

### Q4. How do you handle HiDPI screens and blurry canvas?
Set the canvas's backing size to `cssSize × devicePixelRatio` and scale the context. Libraries do this, but custom canvas code (like the image lab) has to do it too. Cap the DPR on huge screens to save memory.

## Architect

### Q1. Should the org standardise on one chart library?
Standardise the **wrapper contract** (props: data, label, summary, theme, onSelect; lifecycle; accessibility), and allow two libraries: one general-purpose (ECharts) and one for high-performance time series (uPlot). Share the adapters and themes. Building a team's own charting library is rarely worth it.

### Q2. What goes in a chart platform package?
The wrappers (the same lifecycle for each library), theme tokens mapped to library themes, the accessibility table component, formatters (numbers/dates through `Intl`), downsampling helpers, a performance budget with tests, and a gallery or Storybook with visual regression.

## In this repo
- [EChart.tsx](../../demos/frontend-analytics/web/src/components/EChart.tsx) and [UPlotChart.tsx](../../demos/frontend-analytics/web/src/components/UPlotChart.tsx): the wrapper lifecycle
- [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx): wrapper + hidden data table
- Hand-built SVG charts (`EnrollmentChart`, `SiteChart`) in [clinical App.tsx](../../demos/clinical-ops/web/src/App.tsx)

## Industry use cases
- **Trading:** candlesticks plus volume, with `dataZoom` and a crosshair over 2M ticks that are downsampled to the pixel width.
- **Observability:** 200 series at 1-second resolution in uPlot, with live tail at 1 Hz.
- **Healthcare:** enrolment trend charts that need an accessible table for audits.

## Production scenarios
**P1. Old series still visible after a filter change.** *Cause:* `setOption` merging. *Fix:* `notMerge` or `replaceMerge`. *Prevention:* an adapter test that checks the series count.

**P2. A chart is blank in a hidden tab.** *Cause:* it was initialised while the tab had `display:none`, so it got 0×0. *Fix:* rely on `ResizeObserver` to resize once it becomes visible, or initialise lazily when it's shown.

## Don't-miss checklist
- Init / update / resize / dispose, with cleanup that survives StrictMode.
- Use memoised options and pure, tested adapters.
- Choose the renderer by point count and interaction needs.
- Every canvas has a text alternative.
