# 13 — Frontend System Design for Architects: Data-Heavy UIs with Rust/Wasm

Frontend system design prompts with full model answers for data-heavy products: dashboards, explorers, pivots, maps, editors, and shared SDKs. Each answer uses the same framework so that you practise *leading* the conversation, which is what separates senior candidates from mid-level ones.

**How to use:** Set a timer, answer the prompt out loud using the framework below, then compare. Interviewers care less about the "right" stack than about clear requirements, explicit trade-offs, and numbers. Sections are grouped **Mid → Senior → Architect**.

← Back to the [questions index](./README.md) · Related: [project-based senior interview](../08-project-based-senior-interview.md), [frontend-analytics demo](../../demos/frontend-analytics/), [learning-image demo](../../demos/learning-image/README.md), [clinical-ops demo](../../demos/clinical-ops/README.md)

---

## The framework (say it out loud at the start)

```text
1. Requirements      functional, non-functional (latency, scale, devices), out of scope
2. Architecture      boxes: UI shell, state, workers, Wasm engine, server, CDN
3. Data model        shapes on the wire, in memory (columnar?), in the UI
4. Interface / API   server API, worker protocol, component props, Wasm exports
5. Performance       budgets, where compute runs, rendering tech, virtualization
6. Reliability       failure modes, fallbacks, retries, offline, kill switches
7. Security          CSP, XSS, authz, data minimization, supply chain
8. Accessibility     keyboard, screen readers, non-visual alternatives for canvas
9. Observability     RUM, custom marks, error tracking, parity monitors
10. Rollout          flags, shadow mode, canary, rollback, migration
```

**Tip:** Spend roughly the first fifth of the interview on requirements and numbers. "1M ticks/minute" is about 17k events/second. A 60 Hz screen can show at most 60 frames per second, and a chart about 1–2k pixels wide can show at most about that many distinct x-positions. Use that gap.

---

## Decision tables (reuse them in every answer)

### Where does compute run: JS vs Wasm vs server

| Factor | Plain JS (in worker) | Rust/Wasm (in worker) | Server / warehouse |
|---|---|---|---|
| Data size that fits | Up to what the device holds comfortably | Same memory limits; denser layouts (columnar, no per-object overhead) help | Unbounded |
| Hot loops over numeric arrays | Good with typed arrays; JIT may vary | Predictable and often faster; SIMD available | Fast, plus network latency |
| Lots of small calls / DOM work | Best | Boundary-crossing overhead; no DOM access without JS | N/A |
| Startup cost | Low | Download + compile (stream it) | Network round trip per query |
| Privacy / offline | Data stays on device | Data stays on device | Data leaves the device |
| Team cost | Everyone knows JS | Rust skills, toolchain, two-language debugging | Backend ownership |
| Choose when | Default; profile first | Profiled CPU-bound kernel, code reuse with native/server Rust, or determinism needs | Data too large, shared across users, or needs authority |

**Rule to say:** *Wasm makes a kernel faster; a worker keeps the main thread free. You usually want both, and only after measuring.*

### Worker vs main thread

| Work | Main thread | Worker |
|---|---|---|
| DOM, layout, React render | ✅ (only place) | ❌ |
| Parse / aggregate / sort / search over large data | ❌ causes long tasks and hurts INP | ✅ |
| Short (< a few ms) transforms tied to the frame | ✅ | Overhead of messaging may dominate |
| Canvas drawing | ✅ or via `OffscreenCanvas` in a worker | ✅ with `OffscreenCanvas` |

### SVG vs Canvas vs WebGL

| | SVG | Canvas 2D | WebGL / WebGPU |
|---|---|---|---|
| Element count sweet spot | Hundreds to low thousands of marks | Tens of thousands to hundreds of thousands | Hundreds of thousands to millions |
| Accessibility | DOM nodes can carry ARIA | Needs a parallel accessible layer | Needs a parallel accessible layer |
| Hit-testing | Free (DOM events) | Manual (spatial index) | Manual / GPU picking |
| Crisp zoom / print | Yes | Re-render at DPR | Re-render |
| Memory | Lower for small charts (ECharts notes this for mobile) | Backing store = width × height × DPR² × 4 bytes | GPU buffers |

### TanStack Table/Virtual vs AG Grid

| | TanStack Table + Virtual | AG Grid |
|---|---|---|
| Model | Headless: you own markup, styles, a11y | Batteries-included component |
| Virtualization | `Virtualizer` for rows/columns; you render | Built-in row and column DOM virtualisation |
| Enterprise features (pivot, grouping UI, Excel export, server-side row model) | Build yourself | Available (some in paid tier) |
| Bundle / control | Small, flexible | Larger, less custom work |
| Choose when | Custom design system, unusual layouts, Wasm-driven data windows | Spreadsheet-like power features quickly, standard UX |

### ECharts vs uPlot vs Recharts

| | Apache ECharts | uPlot | Recharts |
|---|---|---|---|
| Renderer | Canvas (default) or SVG | Canvas | SVG (React components) |
| Strength | Breadth of chart types, large-data modes, maps | Very small and fast time series | Idiomatic React, composable |
| Large data | Good with canvas and progressive/large modes | Excellent for time series | Weakest at very large point counts; isolate frequently changing parts to limit re-renders |
| Choose when | Many chart types, dashboards | Streaming time series, tick charts | Moderate data, React-centric teams |

---

# Mid level

## Prompt 1 — Log search-as-you-type over 200k lines in the browser [Mid]

**Requirements.** Users paste or load a log file (up to ~200k lines, ~50 MB) and type a query. Results update as they type. Support substring, case-insensitive, and simple field filters (`level:error`). Non-functional: keystroke-to-visual-feedback stays responsive (INP "good" is ≤ 200 ms at p75); results within ~100 ms for typical queries. Out of scope: server-side index, multi-GB files.

**Architecture.**

```text
[Input box] --debounced query--> [Search Worker: Rust/Wasm index]
     |                                  | Uint32Array of matching line ids (transferred)
     v                                  v
[React list, TanStack Virtual] <-- [Line store: offsets into one big UTF-8 buffer]
```

**Data model.** Store one `Uint8Array` of the file plus a `Uint32Array` of line start offsets in the worker. Optionally keep a lowercase copy for case-insensitive search, or a trigram index built in idle time. Results are a `Uint32Array` of line ids, not strings.

**Interface.**

```ts
type Req = { id: number; kind: 'load'; file: ArrayBuffer } | { id: number; kind: 'query'; q: string; limit: number };
type Res = { id: number; kind: 'result'; ids: Uint32Array; total: number; truncated: boolean };
```

**Performance.** Use latest-wins semantics: each query carries an id, and the UI ignores stale results. Show the first N results quickly, then the rest. Virtualize the list. Fetch line text on demand for the visible rows (`getLines(ids)`). Use Wasm only if profiling shows the JS scan is the bottleneck. Byte-level `memchr`-style search in Rust is a good fit, but a plain `indexOf` in a worker may already be enough.

**Reliability.** Cancel by id. Restart the worker on crash. Cap results.
**Security.** Render lines as text only (logs often contain HTML or JS payloads).
**Accessibility.** Use `role="search"`, a live region announcing "N results", and keyboard navigation in the list. The virtualized list keeps `aria-setsize`/`aria-posinset` correct.
**Observability.** Add marks for `query→results` and `results→paint`.
**Rollout.** Put the Wasm engine behind a flag, with the JS engine as the fallback and parity tests on fixtures.

## Prompt 2 — A map with 500k points [Mid]

**Requirements.** Show 500k geo points (assets, incidents) with pan and zoom, clustering or binning, hover details, and filters. Desktop first; mobile must not crash.

**Architecture.** Use a tiled basemap plus a WebGL point layer. Spatial binning or clustering runs in a worker (Rust/Wasm: grid binning or hex binning per zoom level). At low zoom, show aggregated bins. At high zoom, show raw points for the viewport only.

```text
[Map (WebGL)] <-- per-viewport buffers (Float32Array x,y + Uint8 colors) -- [Worker: spatial index + binning (Wasm)]
       ^ hover(x,y) -> worker nearest-neighbour query -> tooltip
```

**Data model.** Use columnar `Float64Array` lon/lat in the worker. Project to `Float32Array` screen-space or Web Mercator for the GPU. Use a spatial index (KD-tree or grid) for hit-testing.
**Interface.** `setViewport(bbox, zoom) → { mode: 'bins'|'points', buffer }` and `pick(x, y) → id | null`.
**Performance.** Never create 500k DOM nodes or SVG circles. Rebuild bins only when the zoom bucket changes. Throttle viewport messages to animation frames.
**Reliability.** Fall back to server-side tiles (vector tiles) if WebGL isn't available.
**Security.** Location data may be sensitive. Apply authz filtering server-side; don't ship points the user can't see.
**Accessibility.** Provide a list or table view of the same filtered data and keyboard pan/zoom. Summaries ("1,204 incidents in view; densest area: …").
**Observability.** Track frame times during pan, `bin_ms`, and GPU context loss events.
**Rollout.** Use a flag and a canary with large tenants.

## Prompt 3 — Virtualized, editable grid with 100k rows [Mid]

**Requirements.** Sort, filter, inline edit, keyboard navigation, copy/paste, and saving to the server with optimistic updates.

**Architecture and decision.** Choose AG Grid if you need spreadsheet features fast. Choose TanStack Table + Virtual if you have a custom design system. Sort and filter on the client in a worker for 100k rows; switch to a server-side row model beyond what the device holds.

**Data model.** Store rows by id and keep views as index arrays (`Uint32Array` sorted order) so edits don't copy the dataset. Track edits as a patch map `{rowId → {col → value}}` with a status (`pending | saved | failed`).
**Interface.** `PATCH /rows/:id` with `If-Match` (ETag) for optimistic concurrency. Return a 409 with the server value on conflict.
**Performance.** Use fixed row heights, memoized cell renderers, and no layout reads during scroll.
**Reliability.** Retry with backoff. Show failed-edit badges. Edits survive reload (IndexedDB queue).
**Security.** Use server-side validation and output-encode the cells.
**Accessibility.** Follow the ARIA grid pattern: `role="grid"`, one tab stop with a roving `tabindex`, arrow/Home/End/PageUp/PageDown keys, Enter/F2 to edit, Escape to cancel. With virtualization, set `aria-rowcount` and `aria-rowindex` so screen readers know the real size.
**Observability.** Track edit save latency, conflict rate, and scroll frame times.
**Rollout.** Flag the edit feature per tenant.

---

# Senior level

## Prompt 4 — Trading dashboard with 1M ticks/minute [Senior]

**Requirements.**
- Functional: live price chart per symbol (candles and line), order book depth, a blotter grid, and alerts. Users watch 10–50 symbols.
- Non-functional: about 17k ticks/s aggregate at peak. Visual freshness ≤ 250 ms. No main-thread long tasks during bursts. Correct OHLC (open/high/low/close) aggregates. Recover from disconnects without gaps.
- Out of scope: order entry (separate system).

**Architecture.**

```text
 WebSocket (binary, per-symbol subscriptions)
        |
 [Ingest Worker] -- decode (Wasm: fixed-width binary -> columns)
        |  ring buffers per symbol; OHLC bucketing; min/max decimation per pixel column
        |  one snapshot per animation frame (transferable Float64Array)
        v
 [Main thread] rAF loop -> uPlot / canvas charts ; blotter grid (virtualized) ; alerts UI
        ^
 [Server] snapshot + sequence numbers for gap recovery; historical candles via REST
```

**Data model.** On the wire: binary frames `{symbolId u32, seq u64, ts i64, px f64, qty f64}` (or a compact schema). In the worker: per-symbol columnar ring buffers and a current-bucket OHLC. To the UI: per chart, a `Float64Array` of `[t, o, h, l, c]` interleaved or as separate columns, already cut to the visible range.

**Interface.**

```ts
// main -> worker
type Sub = { kind: 'subscribe'; symbols: string[]; resolutionMs: number; widthPx: number };
// worker -> main (once per frame at most)
type Frame = { kind: 'frame'; symbol: string; candles: Float64Array; lastSeq: bigint };
```

**Performance.**
- Coalesce: the worker keeps "latest state" and the main thread pulls or receives one frame per rAF. Drop intermediate frames.
- Decimate: you can't draw more distinct x-positions than pixels, so send min/max per pixel column (M4-style). This preserves visual extremes.
- Rendering: uPlot or Canvas for time series. Keep React state out of the tick path; React renders the chrome only.
- Wasm role: binary decode and aggregation kernels. Measure them against a JS `DataView` implementation first.

**Reliability.** Use sequence numbers. On a gap, request a snapshot and replay. Reconnect with exponential backoff and jitter. Show a visible "stale" badge if the last tick is older than a threshold. Worker supervision restarts the engine.
**Security.** Use auth tokens over WSS with short expiry. Don't put tokens in URLs. CSP with `'wasm-unsafe-eval'`.
**Accessibility.** Provide a non-visual price table with rate-limited `aria-live="polite"` announcements (never every tick). Use color-plus-shape for up/down (not only red/green), and support keyboard symbol switching.
**Observability.** Track tick-to-paint latency (stamp server time, measure at paint), dropped frames, gap count, and worker restarts. Emit RUM by device class.
**Rollout.** Run the new aggregation engine in shadow mode, comparing OHLC with the server's candles, then ramp by desk.

**Pitfalls to name.** Sending every tick to React. JSON parsing on the main thread. SVG charts at this volume. Using `f32` for prices.

## Prompt 5 — Observability explorer over billions of points [Senior]

**Requirements.** Engineers query metrics and traces over a time range, group by dimensions, zoom, and compare. The raw data is billions of points. Query → chart should take a few seconds at worst and interactive zoom should feel instant.

**Key decision: server aggregation vs client Wasm.**

| Question | Server aggregation | Client Wasm |
|---|---|---|
| Raw data size | Billions: must aggregate server-side | Only the aggregated window (≤ millions) |
| Zoom within the loaded window | Round trip each time | Instant re-bucketing locally |
| Shared caching across users | Yes | No |
| Cost | Server compute per query | User's CPU (free to you, but varies by device) |

**Answer: hybrid.** The server returns pre-aggregated series at a resolution of about 2–4× the chart pixel width. Each bucket carries min, max, sum, and count, so the client can re-aggregate correctly. A worker with a Wasm kernel re-buckets, computes derived series (rate, percentile approximations from sketches), and handles local zoom. Going deeper than the loaded resolution triggers a new server query.

```text
[Query builder] -> [API: /query?expr&start&end&step] -> [TSDB / warehouse rollups]
                        | Arrow IPC or compact binary columns
                 [Worker + Wasm: merge, re-bucket, derived series]
                        | Float64Array per series (transfer)
                 [Charts: uPlot/ECharts canvas] + [Legend/grid of series]
```

**Data model.** Use a columnar format (for example Apache Arrow IPC) to avoid JSON parse costs. Buckets carry `min, max, sum, count`, which can be merged (average = sum/count). Percentiles need mergeable sketches (t-digest or DDSketch), not averages of percentiles.
**Interface.** Use cancellable queries (`AbortController`), and send the step explicitly so caching works.
**Performance.** Use progressive rendering (coarse first, refine), an LRU cache of windows in the worker, and canvas charts.
**Reliability.** Partial results with explicit "incomplete" markers, timeouts, and a query cost guard.
**Security.** Tenant isolation is enforced on the server; the client only hides UI.
**Accessibility.** Provide a data-table toggle, a keyboard crosshair, and summary text (min/max/last).
**Observability.** Monitor the observability tool itself: query latency percentiles, bytes per query, client re-bucket ms.
**Rollout.** Flag per team. Run a parity check of client re-aggregation against the server at the same step.

## Prompt 6 — BI pivot over a 2M-row CSV in the browser [Senior]

**Requirements.** Users drop a CSV (2M rows × 20 cols, a few hundred MB) and build pivots (rows, columns, measures: sum, avg, count distinct) with filters. The data may not leave the device (privacy). Target devices are business laptops.

**Feasibility math first.** 2M × 20 cells, about 40M values. As `f64` columns that's about 320 MB worst case. Dictionary-encode strings (`u32` codes) and use narrower types where possible. JS objects per row would be several times larger, so columnar storage is mandatory. Say plainly that phones are out of scope or limited.

**Architecture.**

```text
File -> [Parse Worker (Wasm streaming CSV parser, chunked)] -> columnar store in Wasm memory
                                         |
              pivot spec (JSON) -> [Pivot kernel (Wasm): group-by hash, aggregates]
                                         | result cube (small) -> main thread
                                  [Pivot grid: AG Grid or TanStack + Virtual]
```

**Data model.** Columns: `Vec<f64>` or `Vec<i64>` for numbers, `Vec<u32>` dictionary codes plus a string table, and a null bitmap. The pivot result is a small cube with row keys × column keys × measures.

**Interface (Rust exports).**

```rust
#[wasm_bindgen]
impl Dataset {
    /// Returns the number of rows parsed from this chunk.
    pub fn append_chunk(&mut self, bytes: &[u8]) -> Result<u32, JsError> { /* ... */ }
    /// Returns the schema plus a type-inference report.
    pub fn finish(&mut self) -> Result<JsValue, JsError> { /* ... */ }
    pub fn pivot(&self, spec_json: &str) -> Result<PivotResult, JsError> { /* ... */ }
}
```

**Performance.** Stream the parse in chunks and post progress. Read the file with `file.stream()` so you never hold a duplicate. Group-by uses hash maps on dictionary codes. Count distinct uses HyperLogLog when approximate is acceptable (label it!). Cache pivots by spec hash.
**Reliability.** Type inference with user confirmation (the locale decimal separator!). Malformed rows are reported rather than silently dropped. An OOM guard estimates memory before parsing and suggests sampling.
**Security.** Data stays local: no third-party scripts on this route, strict CSP. Prevent CSV formula injection on export (`=`, `+`, `-`, `@` prefixes).
**Accessibility.** The pivot grid follows the ARIA grid pattern with row and column headers announced. Drag-and-drop field wells have keyboard alternatives.
**Observability.** Track `parse_mb_per_s`, `pivot_ms`, and memory high-water marks by device memory class.
**Rollout.** Beta flag, golden-file parity against a reference implementation (for example, the same pivot in a warehouse SQL query).

## Prompt 7 — Browser image editor (filters, layers, undo) [Senior]

**Requirements.** Open images up to ~50 MP and apply filters (blur, levels, convolution), layers, undo/redo, and export. Smooth brush interaction.

**Architecture.** Keep a canvas or WebGL compositor on the main thread (or `OffscreenCanvas` in a worker). Filter kernels in Rust/Wasm run in a worker pool and process tiles (for example 256×256) in parallel. Use SIMD where it helps. Use threads (SharedArrayBuffer) only if the site can be cross-origin isolated. Photoshop on the web and Figma are public examples of compiled native engines running in the browser.

```text
[UI + tools] -> commands -> [Document model (layers, history)]
                     | tiles (ImageData buffers, transferred)
               [Worker pool: Wasm filters per tile] -> tiles back -> [Compositor (WebGL)]
```

**Data model.** Layers are arrays of tiles. Undo stores commands plus tile-level snapshots (copy-on-write of dirty tiles only), never full-image copies per step.
**Interface.** Use a command pattern: `apply({ filter, params, layerId, region })`, returning progress events and the ability to cancel.
**Performance.** Show a low-resolution preview during slider drags and render at full resolution on release. Transfer buffers, don't clone them. Cap memory per document.
**Reliability.** Autosave the project to OPFS or IndexedDB. Recover after a crash.
**Security.** Decode untrusted image formats inside the Wasm sandbox in a worker, which limits the blast radius of parser bugs.
**Accessibility.** Tools reachable by keyboard, labelled sliders with numeric inputs, and alt text prompts on export.
**Observability.** Track filter ms per megapixel and memory by device.
**Rollout.** New filters behind flags; visual-diff golden tests per filter.

## Prompt 8 — Offline-first analytics PWA [Senior]

**Requirements.** Field users (spotty connectivity) view dashboards and capture records offline. Sync when online. Dashboards compute locally over the last 90 days of the user's data.

**Architecture.**

```text
[Service Worker] app shell + hashed assets (incl. .wasm) precached
[IndexedDB / OPFS] local data store (columnar chunks) + outbox of mutations
[Worker + Wasm] local aggregation for dashboards
[Sync engine] delta pull (since cursor), push outbox, conflict resolution
```

**Data model.** Records carry `id` (UUID created on the client), `version`, and `updatedAt`. The outbox holds ordered mutations. Use a cursor-based delta sync.
**Interface.** `GET /changes?since=cursor` and `POST /mutations` (idempotent through mutation ids).
**Performance.** Precache only what's needed. Lazy-load the Wasm engine. Recompute aggregates incrementally when data changes.
**Reliability.** Conflict policy per field (last-writer-wins, or server-authoritative with user review). Retry with backoff. Background Sync where available, otherwise sync on app open.
**Security.** Data at rest on the device: minimize what you store, clear it on logout, and consider encrypting sensitive fields with WebCrypto (with honest limits: the key is also on the device).
**Accessibility.** Announce offline and sync status, and make conflict resolution UI keyboard accessible.
**Observability.** Track sync success rate, outbox depth, and time since last sync, and buffer events while offline.
**Rollout.** SW versioning with a "reload to update" prompt and a kill-switch SW.

---

# Architect level

## Prompt 9 — Shared Wasm analytics SDK used by 10 product teams [Architect]

**Requirements.**
- Functional: one Rust analytics core (parse, aggregate, downsample, search) shipped as an npm package with TypeScript types, used by 10 teams across different apps and bundlers.
- Non-functional: no breaking changes without notice. Predictable size and performance. Security patches reach every consumer fast. Teams can't be blocked by the platform team.
- Out of scope: each team's UI.

**Architecture.**

```text
 rust-core (crate, no wasm-bindgen types)  <- pure logic, unit/property tests, also usable server-side
        |
 rust-wasm-bindings (thin #[wasm_bindgen] layer, stable ABI surface)
        |
 @org/analytics-wasm (npm): .wasm + glue + TS types + worker host + JS fallback
        |
 @org/analytics (TS facade): async, worker-backed API; the ONLY thing teams import
        |
 Team A app | Team B app | ... (pinned semver ranges, Renovate PRs)
```

**Data model and ABI stability.**
- Expose a **narrow, data-oriented API**: typed arrays in, typed arrays out, plus JSON or versioned schema configs. Avoid exposing many Rust structs as JS classes, which ties consumers to the glue's lifetime and `.free()` semantics.
- Hide `wasm-bindgen` glue behind the TS facade so glue changes are never breaking for consumers.
- Version the worker message protocol (`v: 2`) and support N-1.

**Interface.**

```ts
export interface AnalyticsEngine {
  readonly version: string;          // SDK semver
  readonly capabilities: ReadonlySet<'simd' | 'threads' | 'arrow'>;
  load(input: ArrayBuffer | ReadableStream<Uint8Array>, opts: LoadOptions): Promise<DatasetHandle>;
  aggregate(h: DatasetHandle, spec: AggSpec, signal?: AbortSignal): Promise<AggResult>;
  downsample(series: Float64Array, targetPoints: number, method: 'm4' | 'lttb'): Promise<Float64Array>;
  dispose(h: DatasetHandle): void;
}
export function createEngine(opts?: { workerUrl?: URL; wasmUrl?: URL; fallback?: 'js' | 'none' }): Promise<AnalyticsEngine>;
```

**Governance.**
- Semver with a written definition of "breaking", covering numeric output changes beyond the documented tolerance.
- RFC process for API changes. Consumer advisory group (one rep per team). Deprecation policy (N-1 major supported).
- Release channels: `canary` → `beta` → `stable`. Each team's CI runs its contract tests against `canary` nightly.
- Ownership: the platform team owns the core. Teams contribute kernels through PRs with perf benchmarks and parity tests.

**Performance.** Per-release size budget (compressed `.wasm`), benchmark suite in CI (criterion for Rust, browser benchmarks for end-to-end) with regression thresholds, and optional SIMD and threads builds selected at runtime by feature detection.
**Reliability.** JS fallback for unsupported environments. Kill switch via remote config. Worker supervision built into the facade.
**Security.** `cargo-deny` and `npm audit` gates, signed or provenance-attested packages, SBOM published, and CSP documentation (`'wasm-unsafe-eval'`) for consumers.
**Accessibility.** Not applicable to the core, but the SDK documents accessible patterns for chart and grid consumers (data-table alternatives).
**Observability.** The SDK emits standard performance marks (`analytics:aggregate`) and an `sdk_version` dimension so RUM can segment regressions by version.
**Rollout.** Teams adopt through Renovate PRs. Major versions ship with codemods and migration guides. Shadow mode lets new kernels run alongside old ones with a parity report before switching.

**Trade-offs to state.** A shared SDK reduces duplication but couples release trains. The facade and protocol versioning are what keep that coupling loose. If only 2 of 10 teams need a capability, it may belong in a plugin rather than the core.

## Prompt 10 — Choosing a rendering and compute platform for an org [Architect]

**Prompt.** "Five teams each picked different chart and grid libraries and some are adding Wasm. Propose a direction."

**Model answer outline.**
1. **Inventory and measure:** libraries, bundle cost, p75 INP on chart-heavy routes, incidents, and accessibility audit results.
2. **Principles:** off-main-thread by default for data work, canvas for large series, accessible data-table fallback for every chart, and one grid for spreadsheet-like use cases.
3. **Paved road, not mandate:** a recommended stack (for example ECharts for broad charting, uPlot for dense time series, AG Grid or TanStack depending on needs) plus an exceptions process.
4. **Wasm adoption criteria:** a profiled CPU-bound kernel, a benchmark showing end-to-end improvement (not just kernel time), a team able to own Rust, and a fallback.
5. **Migration:** strangler pattern route by route, with metrics to declare done.
6. **Success metrics:** INP and long-task share on target routes, bundle size, accessibility issues, and number of duplicate libraries.

---

## Interviewer rubric (what "strong" sounds like)

- Starts with requirements and **numbers**, and states what's out of scope.
- Separates kernel speed (Wasm) from main-thread availability (workers) and render cost (virtualization, canvas).
- Uses data shapes deliberately (columnar, typed arrays, transfer vs copy).
- Names failure modes and fallbacks without being prompted.
- Covers accessibility and security as design inputs, not afterthoughts.
- Ends with observability and a staged rollout including a kill switch.

## Sources

- https://www.frontendinterviewhandbook.com/front-end-system-design
- https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts
- https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- https://rustwasm.github.io/docs/wasm-bindgen/
- https://web.dev/articles/inp
- https://web.dev/articles/off-main-thread
- https://web.dev/articles/optimize-long-tasks
- https://web.dev/articles/webassembly-threads
- https://web.dev/articles/coop-coep
- https://web.dev/articles/ps-on-the-web
- https://www.figma.com/blog/webassembly-cut-figmas-load-time-by-3x/
- https://tanstack.com/virtual/latest/docs/introduction
- https://www.ag-grid.com/javascript-data-grid/dom-virtualisation/
- https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/
- https://github.com/leeoniya/uPlot
- https://recharts.github.io/en-US/guide/performance/
- https://www.w3.org/WAI/ARIA/apg/patterns/grid/
- https://react.dev/reference/react/useTransition
