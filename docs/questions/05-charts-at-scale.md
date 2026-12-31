# 05 — Charts at Scale

Charts are where frontend apps most visibly fall over with large data: a line chart with 2 million points, a candlestick chart rebuilt on every timeframe switch, or a heatmap of millions of GPS pings. The fix is rarely "draw faster" — it is "draw less": a screen is only ~2,000 pixels wide, so the job is to reduce data to what can be seen **without hiding what matters** (spikes, gaps, extremes). Rust/Wasm is a good fit for that reduction step (downsampling, bucketing, binning) especially inside a worker; it does **not** make the chart library's rendering faster. This file covers why charts choke, LTTB and min/max downsampling (with working Rust and TypeScript), library trade-offs between ECharts, uPlot and Recharts, OHLC bucketing, heatmap binning, streaming updates and the adapter pattern.

**Prerequisites:** [03 — Memory and data layout](03-memory-and-data-layout.md), [04 — Workers and concurrency](04-workers-and-concurrency.md); basic familiarity with at least one chart library.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Why does a chart with 1M points freeze the page? ⭐ Frequently asked

Three costs stack up:

1. **Per-point objects**: data like `[{x, y}, ...]` means 1M JS objects to allocate, GC and iterate.
2. **SVG DOM nodes**: SVG-based libraries create DOM elements (paths, circles, tooltips hit-areas). 1M nodes overwhelm layout and memory. Even one long `<path>` with 1M segments is slow to build as a string and to rasterise.
3. **Library processing**: scales, extents, stacking, tooltips and animations run per point.

Canvas-based libraries avoid DOM nodes, but still pay per-point processing. The pixel width limits what can be seen: 1M points on 1,500 px means ~667 points per pixel column.

### Q2. What is downsampling, and what must it preserve?

Downsampling reduces N points to M ≪ N points for display. A good downsampler preserves the **visual shape**: peaks, troughs, spikes and gaps. Naive "take every k-th point" (decimation) silently drops spikes — dangerous for telemetry alerts or price wicks. Averaging per bucket smooths away extremes. Better options: **min/max per pixel bucket** and **LTTB** (Largest-Triangle-Three-Buckets).

### Q3. What is min/max per pixel bucket?

Split the x-range into one bucket per pixel column; in each bucket keep the minimum and maximum points (in time order). Drawing a line through them reproduces the vertical extent of every column, so no spike is lost. Output size ≤ 2 × width (often plus first/last per bucket — the "M4" variant).

```rust
/// Returns indices of min and max points per bucket, in x order.
/// Assumes `x` is sorted ascending.
pub fn minmax_indices(x: &[f64], y: &[f64], buckets: usize) -> Vec<u32> {
    let n = x.len().min(y.len());
    if n == 0 || buckets == 0 {
        return Vec::new();
    }
    let (x0, x1) = (x[0], x[n - 1]);
    let span = x1 - x0;
    if !(span > 0.0) {
        return (0..n as u32).collect();
    }
    let mut out = Vec::with_capacity(buckets * 2);
    let mut i = 0;
    for b in 0..buckets {
        let end_x = x0 + span * (b + 1) as f64 / buckets as f64;
        let start = i;
        let (mut lo, mut hi) = (i, i);
        while i < n && (x[i] < end_x || b == buckets - 1) {
            if y[i] < y[lo] { lo = i; }
            if y[i] > y[hi] { hi = i; }
            i += 1;
        }
        if i == start {
            continue; // empty bucket (a gap in the data)
        }
        let (a, c) = if lo <= hi { (lo, hi) } else { (hi, lo) };
        out.push(a as u32);
        if c != a {
            out.push(c as u32);
        }
    }
    out
}
```

### Q4. What is LTTB, intuitively?

LTTB keeps the first and last points, splits the rest into `threshold - 2` buckets, and from each bucket picks the point that forms the **largest triangle** with the previously selected point and the average of the next bucket. Large triangles = visually significant points. It produces lines that look very close to the original with exactly `threshold` points. It is better than min/max for "shape at a glance", while min/max is better when you must guarantee that every extreme is visible.

### Q5. Canvas vs SVG: which should you choose for large data?

| | SVG | Canvas |
|---|-----|--------|
| Rendering | DOM nodes, retained | immediate pixels |
| Good for | < a few thousand marks, accessibility, CSS styling, crisp export | tens of thousands to millions of marks |
| Interaction | native DOM events per element | manual hit-testing by the library |
| Memory | grows with marks | roughly fixed (pixel buffer) |

ECharts uses canvas by default (SVG renderer optional). uPlot is canvas. Recharts is SVG.

### Q6. Compare ECharts, uPlot and Recharts for a large-data dashboard. ⭐ Frequently asked

| Library | Rendering | Strengths | Sweet spot |
|---------|-----------|-----------|------------|
| **ECharts** | Canvas (or SVG) | huge feature set: candlestick, heatmap, dataZoom, large mode, built-in `sampling: 'lttb'` for line series | rich dashboards; 10k–1M points with sampling/large mode |
| **uPlot** | Canvas | tiny and extremely fast for time series; columnar data format `[xs, ys1, ys2]` | dense time series, 100k–millions of points, few chart types |
| **Recharts** | SVG (React components) | idiomatic React, composable, easy styling | small data: hundreds to a few thousand points |

Interview-quality nuance: if you only need one line chart of 1M points, ECharts' built-in `sampling: 'lttb'` or uPlot may solve it **without Wasm at all**. Wasm becomes valuable when the reduction is custom (OHLC, multi-series min/max, heatmap binning), shared across charts, or must run in a worker on data already held in Wasm.

### Q7. Why should chart input be columnar typed arrays where possible?

Columnar `Float64Array`s are compact (8 B/value, no object headers), cheap to transfer between workers, and map directly to uPlot's `[xs, ys]` format and ECharts' `dataset`/`encode`. Arrays of objects cost tens of bytes per point and GC pressure.

---

## Mid level

### Q1. Implement LTTB in Rust. ⭐ Frequently asked

```rust
/// Largest-Triangle-Three-Buckets. Returns selected indices (ascending).
/// `x` must be sorted ascending. If `threshold >= n` or `threshold < 3`,
/// all indices are returned (downsampling would not be meaningful).
pub fn lttb_indices(x: &[f64], y: &[f64], threshold: usize) -> Vec<u32> {
    let n = x.len().min(y.len());
    if threshold >= n || threshold < 3 {
        return (0..n as u32).collect();
    }
    let mut out = Vec::with_capacity(threshold);
    let every = (n - 2) as f64 / (threshold - 2) as f64;
    let mut a = 0usize;
    out.push(0u32);

    for i in 0..threshold - 2 {
        // Average of the *next* bucket.
        let avg_start = ((i + 1) as f64 * every) as usize + 1;
        let avg_end = (((i + 2) as f64 * every) as usize + 1).min(n);
        let len = (avg_end - avg_start) as f64;
        let (mut avg_x, mut avg_y) = (0.0, 0.0);
        for j in avg_start..avg_end {
            avg_x += x[j];
            avg_y += y[j];
        }
        avg_x /= len;
        avg_y /= len;

        // Pick the point in the current bucket with the largest triangle.
        let start = (i as f64 * every) as usize + 1;
        let end = ((i + 1) as f64 * every) as usize + 1;
        let (ax, ay) = (x[a], y[a]);
        let mut max_area = -1.0;
        let mut next = start;
        for j in start..end {
            let area = ((ax - avg_x) * (y[j] - ay) - (ax - x[j]) * (avg_y - ay)).abs();
            if area > max_area {
                max_area = area;
                next = j;
            }
        }
        out.push(next as u32);
        a = next;
    }
    out.push((n - 1) as u32);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_endpoints_and_size() {
        let x: Vec<f64> = (0..1000).map(|i| i as f64).collect();
        let y: Vec<f64> = x.iter().map(|v| (v / 10.0).sin()).collect();
        let idx = lttb_indices(&x, &y, 100);
        assert_eq!(idx.len(), 100);
        assert_eq!(idx[0], 0);
        assert_eq!(*idx.last().unwrap(), 999);
        assert!(idx.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn keeps_a_single_spike() {
        let x: Vec<f64> = (0..10_000).map(|i| i as f64).collect();
        let mut y = vec![0.0; 10_000];
        y[5_000] = 100.0;
        let idx = lttb_indices(&x, &y, 200);
        assert!(idx.contains(&5_000));
    }
}
```

Returning **indices** (a `Uint32Array` in JS) lets you gather any number of columns (x, y, tooltip ids) without re-running the algorithm. The triangle area is left un-halved because only comparisons matter.

### Q2. Implement the same LTTB in TypeScript (for parity tests and small data).

```ts
export function lttbIndices(x: ArrayLike<number>, y: ArrayLike<number>, threshold: number): Uint32Array {
  const n = Math.min(x.length, y.length);
  if (threshold >= n || threshold < 3) {
    return Uint32Array.from({ length: n }, (_, i) => i);
  }
  const out = new Uint32Array(threshold);
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  let k = 0;
  out[k++] = 0;

  for (let i = 0; i < threshold - 2; i++) {
    const avgStart = Math.floor((i + 1) * every) + 1;
    const avgEnd = Math.min(Math.floor((i + 2) * every) + 1, n);
    let avgX = 0;
    let avgY = 0;
    for (let j = avgStart; j < avgEnd; j++) {
      avgX += x[j];
      avgY += y[j];
    }
    const len = avgEnd - avgStart;
    avgX /= len;
    avgY /= len;

    const start = Math.floor(i * every) + 1;
    const end = Math.floor((i + 1) * every) + 1;
    const ax = x[a];
    const ay = y[a];
    let maxArea = -1;
    let next = start;
    for (let j = start; j < end; j++) {
      const area = Math.abs((ax - avgX) * (y[j] - ay) - (ax - x[j]) * (avgY - ay));
      if (area > maxArea) {
        maxArea = area;
        next = j;
      }
    }
    out[k++] = next;
    a = next;
  }
  out[k++] = n - 1;
  return out;
}
```

Both versions use the same float operations in the same order, so on the same `f64` input they should select **identical indices** — ideal for differential tests (file 09). JS engines are already fast at this kind of typed-array loop; measure before assuming the Wasm version wins. The Wasm advantage usually comes from data already living in Wasm and from running many series at once.

### Q3. How do you choose the target number of points?

Base it on rendered pixels, not on data size: `threshold ≈ plotWidthCssPx × devicePixelRatio` for LTTB, or `buckets = plotWidthCssPx` for min/max (≈ 2 points per column). More points than physical pixels add cost with no visual gain. Recompute on resize and zoom (zooming into a range = downsample only that range, from the full-resolution source).

### Q4. Bucket ticks into OHLC candles with gap handling.

```rust
/// Input: sorted timestamps (ms) and prices. Output: packed [t, o, h, l, c, volume] per candle.
/// Empty buckets are skipped (no fake flat candles).
pub fn ohlcv(ts: &[f64], price: &[f64], qty: &[f64], bucket_ms: f64) -> Vec<f64> {
    let n = ts.len().min(price.len()).min(qty.len());
    let mut out = Vec::new();
    if n == 0 || !(bucket_ms > 0.0) {
        return out;
    }
    let mut i = 0;
    while i < n {
        let start = (ts[i] / bucket_ms).floor() * bucket_ms;
        let end = start + bucket_ms;
        let (o, mut h, mut l, mut c, mut v) = (price[i], price[i], price[i], price[i], qty[i]);
        i += 1;
        while i < n && ts[i] < end {
            h = h.max(price[i]);
            l = l.min(price[i]);
            c = price[i];
            v += qty[i];
            i += 1;
        }
        out.extend_from_slice(&[start, o, h, l, c, v]);
    }
    out
}
```

Practical details: align buckets to exchange/session boundaries and time zones (a "1D" candle is not always UTC midnight); decide whether to emit empty candles; ensure input is sorted. For 2M ticks this is a single linear pass — fast in JS too, but in Wasm inside the worker that already holds the ticks you avoid moving 2M ticks at all.

### Q5. Map packed candles to ECharts and uPlot (the adapter pattern).

Keep Wasm output library-agnostic (packed arrays); write thin adapters per chart library.

```ts
const STRIDE = 6; // [t, o, h, l, c, v]

export function toEChartsCandles(packed: Float64Array) {
  const n = packed.length / STRIDE;
  const times = new Array<number>(n);
  const values = new Array<[number, number, number, number]>(n);
  for (let i = 0; i < n; i++) {
    const p = i * STRIDE;
    times[i] = packed[p];
    // ECharts candlestick order is [open, close, lowest, highest]
    values[i] = [packed[p + 1], packed[p + 4], packed[p + 3], packed[p + 2]];
  }
  return {
    xAxis: { type: "category", data: times.map((t) => new Date(t).toISOString()) },
    yAxis: { scale: true },
    series: [{ type: "candlestick", data: values }],
  };
}

export function toUPlotLine(xsMs: Float64Array, ys: Float64Array): [number[], number[]] {
  // uPlot time scales default to Unix *seconds*
  return [Array.from(xsMs, (t) => t / 1000), Array.from(ys)];
}
```

Gotchas the adapter centralises: ECharts candlestick value order (open, close, low, high), uPlot's seconds-based time, NaN/null for gaps, and creating per-candle objects only for the few hundred visible candles — never per tick. (uPlot also accepts typed arrays for series data in many cases; plain arrays are the safest documented form.)

### Q6. How do you bin points into a heatmap (time × value or lat × lon)?

Choose a grid (`rows × cols`) matching the rendered size, map each point to a cell, and count (or sum). See the geospatial `bin_points` function in [file 04](04-workers-and-concurrency.md). For ECharts heatmap, convert non-zero cells to `[col, row, count]` triples; skip zeros to keep the option small. Use a log or quantile colour scale because counts are usually heavy-tailed.

```ts
export function gridToEChartsHeatmap(grid: Uint32Array, cols: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== 0) out.push([i % cols, Math.floor(i / cols), grid[i]]);
  }
  return out;
}
```

### Q7. Debugging: after switching to downsampled data, a monitoring chart no longer shows short outage dips. Why?

The downsampler is not extreme-preserving (e.g. averaging, decimation, or LTTB with too few points that picked a neighbour). Fix: use min/max per pixel bucket for alerting/telemetry charts; increase the threshold to match pixel width; render gaps as `null` so outages show as breaks, not interpolated lines. Add a regression test with a synthetic one-sample dip.

---

## Senior

### Q1. A product manager reports the trading dashboard freezes when switching timeframe on 2M ticks. Design the end-to-end fix. ⭐ Frequently asked

1. **Measure** the click → paint path: data transfer, aggregation, adapter, `setOption`, render.
2. **Architecture**:
   - Ticks loaded once into a worker-held Wasm `TickStore` (columnar `f64`).
   - Timeframe switch sends `{bucketMs, fromMs, toMs, ticket}`.
   - Worker returns packed OHLCV for the visible range only (a few hundred to a few thousand candles), transferred.
   - Main thread adapter builds the ECharts option for that small array; `chart.setOption(opt, { replaceMerge: ["series"] })` or `notMerge` as appropriate, animation disabled for large updates.
   - Precompute common timeframes (1m, 5m, 1h) in the background after load; cache by `bucketMs`.
3. **Verify**: p50/p95 interaction latency, long-task count, memory, on a throttled CPU.
4. **Trade-offs**: caching costs memory; precomputation delays initial readiness; explain both.

### Q2. LTTB vs min/max vs ECharts built-in sampling — which do you choose and why? ⭐ Frequently asked

- **min/max (M4)**: guarantees extremes per pixel; best for monitoring, alerting, price wicks; output up to 2–4× width.
- **LTTB**: best visual similarity per point budget; can miss narrow extremes when the budget is small; not parallel-mergeable across arbitrary splits.
- **ECharts `sampling: 'lttb'`** (line series): zero extra code; runs on the main thread inside the library at render; good default when data already sits in the chart.
- **Custom Wasm**: when reduction must happen in a worker, across many series, on data held in Wasm, or with custom semantics (OHLC, weighted, gap-aware).

State that you would validate visually (overlay original vs reduced at several zooms) and numerically (max deviation per pixel column).

### Q3. How do you handle streaming/incremental updates (e.g. telemetry at 50 Hz across 200 sensors)?

- Keep a **ring buffer** per sensor in Wasm (fixed capacity, no growth → no detached views).
- Maintain **incremental aggregates**: update the current bucket's min/max/sum as samples arrive; only the last bucket changes.
- **Batch UI updates** with `requestAnimationFrame` (render at most once per frame, or throttle to e.g. 10 Hz for dense dashboards).
- Chart APIs: uPlot `setData` with new column arrays is cheap; ECharts supports `setOption` merges and `appendData` for some large series types; avoid re-creating the chart instance.

```rust
pub struct Ring {
    buf: Vec<f64>,
    head: usize,
    len: usize,
}

impl Ring {
    pub fn new(cap: usize) -> Self {
        Ring { buf: vec![0.0; cap.max(1)], head: 0, len: 0 }
    }
    pub fn push(&mut self, v: f64) {
        let cap = self.buf.len();
        self.buf[(self.head + self.len) % cap] = v;
        if self.len < cap {
            self.len += 1;
        } else {
            self.head = (self.head + 1) % cap;
        }
    }
    pub fn iter(&self) -> impl Iterator<Item = f64> + '_ {
        let cap = self.buf.len();
        (0..self.len).map(move |i| self.buf[(self.head + i) % cap])
    }
}
```

### Q4. What are the failure modes when charts consume Wasm-backed data?

- **Stale views**: passing a `Float64Array` view of Wasm memory to a chart that retains it; after `memory.grow` the chart reads a detached buffer → blank chart. Pass copies.
- **Unit mismatches**: ms vs seconds (uPlot), UTC vs local time axes.
- **Gaps**: zero-filled buckets drawn as real values; use `null`/`NaN` and configure the library to break lines.
- **Precision**: `f32` timestamps lose seconds.
- **Ordering**: unsorted input breaks bucketing and min/max assumptions; sort or validate on load.
- **Over-rendering**: animations and tooltips on thousands of marks; disable animation for large series.

### Q5. Should you render the chart in a worker with `OffscreenCanvas`?

It can move rendering off the main thread entirely, which helps when rendering — not data prep — is the bottleneck. Trade-offs: the library must support it (uPlot and ECharts are DOM-coupled for events/tooltips; you'd need custom interaction forwarding), accessibility and tooltips get harder, and debugging is more complex. Usually, reducing points to pixel resolution solves the problem first; consider OffscreenCanvas for custom canvas/WebGL renderers.

### Q6. How do you guarantee the downsampled chart is "correct enough" for a regulated or financial context?

- Define acceptance criteria: every candle's high/low preserved exactly; min/max per pixel column equals the raw data's.
- Differential tests: Wasm output vs a slow, obviously-correct TS reference on seeded random and adversarial data (spikes, gaps, duplicates, NaN).
- Show data provenance in the UI ("showing 2,000 of 2,000,000 points, min/max per pixel") and offer zoom to full resolution.
- Never use downsampled data for calculations (totals, P&L) — only for display.

---

## Architect

### Q1. Should the organisation standardise on one chart library?

Standardising reduces bundle duplication, design inconsistency and support load, but one library rarely fits all needs. A pragmatic standard: **one default** (e.g. ECharts for breadth of chart types), **one approved high-density option** (e.g. uPlot for dense time series), and Recharts only where data is small and React composition matters. All charts consume data through the **adapter layer** so the library can be swapped without touching Wasm kernels or data contracts.

### Q2. Build vs buy for downsampling and aggregation.

- **Buy/use built-in** when the chart library offers it and data already lives in the chart (ECharts `sampling: 'lttb'`, `large` mode, `progressive` rendering).
- **Build in TS** when the logic is simple and data is moderate.
- **Build in Rust/Wasm** when reduction is custom (OHLC, multi-series M4, geo binning), shared across many charts, runs in a worker on data held in Wasm, or must match a backend implementation exactly (shared Rust crate on server and client).

Document which path each chart type uses and why.

### Q3. Define an org-wide rendering budget for charts.

Examples of measurable rules: points sent to a chart ≤ ~2–4× plot pixel width; chart update on interaction within one frame budget on the reference device for p75 users; no animations for series beyond a size threshold; heatmap cells ≤ visible pixel grid. Measure with RUM (INP and custom marks around `setOption`) and with CI benchmarks on synthetic data.

### Q4. Where should aggregation live: backend, Wasm, or JS?

| Layer | Best when |
|-------|-----------|
| Backend / database | huge history, shared results, access control, consistent totals |
| Pre-aggregated tiles (server) | standard zoom levels, many users viewing the same data |
| Wasm in a worker | interactive re-bucketing of a downloaded working set, offline use, privacy (data stays on device) |
| JS | small data, simple transforms |

A common architecture: server provides pre-aggregated levels; the client fetches raw detail for the zoomed window and re-buckets it in Wasm.

### Q5. How do you share one aggregation implementation between backend and frontend?

Put the kernel in a pure Rust crate (no `wasm-bindgen`), compile it natively for the backend service and to Wasm for the browser. Same code → identical bucketing semantics (time zone rules, gap handling). Costs: the backend team must accept a Rust component (or call it via FFI), and both deployments must be upgraded together when semantics change — version the semantics explicitly.

### Q6. How do you keep chart behaviour consistent across many teams?

A shared chart package: adapters, theme, number/date formatting, gap rules, downsampling defaults, and accessibility (data table fallback, ARIA labels, keyboard navigation for key interactions). Teams compose charts from it; deviations require review. Visual regression tests (screenshots on synthetic fixtures) in the shared package catch unintended changes.

---

## Production scenarios

### P1. Dashboard freezes after the dataset grows 10×

**Situation:** A monitoring customer onboarded more sensors; the main dashboard freezes several seconds on load; INP and long-task metrics regressed for that tenant only.

**First 15 minutes:** Compare point counts sent to the chart before/after; profile load: data prep vs `setOption` vs render; check whether downsampling is applied per series and scales with series count.

**Root-cause candidates:** Full-resolution data passed to the chart; downsampling target computed per series but summed across hundreds of series; animations enabled; aggregation on main thread.

**Fix and prevention:** Downsample per series to pixel width in the worker; cap visible series (legend paging); disable animation for big series; add a per-tenant data-size dashboard and CI benchmark at 10× scale.

**What interviewers listen for:** Scaling reasoning in two dimensions (points × series), and measuring each stage.

### P2. Price spikes missing from the chart

**Situation:** Traders report that a flash crash visible in the trade blotter does not appear on the intraday chart.

**First 15 minutes:** Check downsampling method and threshold at the default zoom; compare raw min/max in that window with the plotted data.

**Root-cause candidates:** LTTB with too few points; averaging; decimation; candle bucketing using close price only for a line chart.

**Fix and prevention:** Use min/max (or candles with high/low) for price data; test with a synthetic single-tick spike; document "extreme-preserving" as a requirement for financial and alerting charts.

**What interviewers listen for:** Correctness of visual reduction as a product requirement, not just performance.

### P3. Candles shifted by one hour for some users

**Situation:** Users in certain regions see daily candles starting at 01:00 or 23:00; issue appears after a daylight-saving change.

**First 15 minutes:** Check how bucket boundaries are computed (UTC floor vs exchange-local session); check chart axis time zone settings.

**Root-cause candidates:** Bucketing in UTC while display is local; DST transitions creating 23/25-hour days; mismatch between Wasm bucketing and chart axis formatting.

**Fix and prevention:** Compute session boundaries explicitly (precomputed boundary list from JS `Intl`/backend, passed into Wasm); test across DST transitions; a single time zone policy documented in the chart package.

**What interviewers listen for:** Awareness that time bucketing is a domain problem; keeping time zone logic out of tight kernels by passing boundaries.

### P4. p99 chart update latency regressed after enabling SIMD

**Situation:** After shipping a SIMD build of the aggregation module, median latency improved but p99 got worse for some users.

**First 15 minutes:** Segment RUM by browser/device; check whether the SIMD build failed feature detection and fell back (or double-loaded both builds); check module size and compile time on cold loads.

**Root-cause candidates:** Larger module → longer compile on low-end devices; feature detection loading both variants; cold-start dominated p99.

**Fix and prevention:** Separate cold vs warm metrics; cache compiled modules (streaming compile + HTTP caching); load only one variant via feature detection; set budgets on both median and p99.

**What interviewers listen for:** Not trusting averages; segmenting metrics; understanding cold-start costs.

### P5. Chart memory leak when switching tabs repeatedly

**Situation:** Memory grows each time users switch between dashboard tabs; heap snapshots show many detached canvases and chart instances.

**First 15 minutes:** Check chart instance disposal (`echarts.dispose`/`chart.dispose()`, `uPlot.destroy()`) on unmount; check listeners and ResizeObservers.

**Root-cause candidates:** Chart instances not disposed; Wasm result handles retained by closures.

**Fix and prevention:** Dispose charts and free handles in effect cleanups; a mount/unmount soak test asserting heap stays flat; lint rule for chart lifecycle in the shared chart package.

**What interviewers listen for:** Lifecycle ownership spanning both JS libraries and Wasm handles.

---

## Practice exercises

1. **M4 downsampler.** Extend `minmax_indices` to also include the first and last point of each bucket (M4), de-duplicated and in ascending order.
   *Outline:* track `first = start`, `last = i - 1`, `lo`, `hi`; collect the four into a small array, sort, dedupe, push. Test that output ≤ 4 × buckets and includes global min/max.

2. **Parity test LTTB.** Generate seeded random walks of 10k points and assert Rust and TS `lttbIndices` return identical indices for thresholds 3, 50, 500, 9,999.
   *Outline:* same seed (e.g. mulberry32 in TS; port the same generator to Rust, or generate in TS and save fixtures as JSON); compare `Uint32Array`s element-wise; include an all-equal-y case (ties pick the first index in both versions because of `>`).

3. **Timeframe cache.** Implement a worker-side cache for OHLCV keyed by `bucketMs` with an LRU limit of 5 entries.
   *Outline:* `Map<number, Float64Array>`; on hit, delete and re-insert to refresh order; on insert when size > 5 delete `map.keys().next().value`; invalidate on dataset reload; return `.slice()` copies when transferring so the cache keeps its buffer.

## Further reading

- [ECharts documentation](https://echarts.apache.org/) — handbook sections on dataset, large data and candlestick/heatmap series
- [uPlot](https://github.com/leeoniya/uPlot)
- [Recharts](https://recharts.org/)
- [MDN: Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API)
- [MDN: OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas)
- [Sveinn Steinarsson, "Downsampling Time Series for Visual Representation" (LTTB thesis)](https://skemman.is/handle/1946/15343)
- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- Repository: [frontend-analytics demo](../../demos/frontend-analytics/README.md), [project-based senior interview](../08-project-based-senior-interview.md)

[← Back to the question bank index](README.md)
