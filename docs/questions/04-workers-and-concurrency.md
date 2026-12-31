# 04 — Workers and Concurrency

WebAssembly runs on whatever thread calls it. If that thread is the main thread, a 300 ms aggregation freezes scrolling, typing and animations for 300 ms — no matter how fast Rust is. Web Workers move heavy work off the main thread, and multiple workers can split large datasets. This file covers module workers, message passing (structured clone vs transferables), request ids, cancellation, `SharedArrayBuffer` and cross-origin isolation, partition-and-merge across workers, and when real Wasm threads (`wasm-bindgen-rayon`) are worth their complexity.

**Prerequisites:** [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md), [03 — Memory and data layout](03-memory-and-data-layout.md); Promises and `async/await`.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Why does fast Wasm still freeze the UI? ⭐ Frequently asked

The browser's main thread runs JS, style, layout, paint scheduling and input handling one task at a time. A synchronous Wasm call is part of the current task, so nothing else happens until it returns. Wasm makes the task shorter, not non-blocking. Anything that can exceed ~50 ms (a "long task") on a realistic device should go to a worker or be split into chunks.

### Q2. What is a module worker and how do you load Wasm inside it?

A module worker supports `import` statements. Bundlers like Vite recognise the `new URL(..., import.meta.url)` pattern.

```ts
// main.ts
const worker = new Worker(new URL("./analytics.worker.ts", import.meta.url), {
  type: "module",
});
```

```ts
// analytics.worker.ts
import init, { TickStore } from "./pkg/ticks.js";

const ready = init(); // start fetching/compiling immediately
let store: TickStore | null = null;

self.onmessage = async (e: MessageEvent) => {
  await ready;
  const msg = e.data;
  if (msg.type === "load") {
    store?.free();
    store = new TickStore(msg.ts, msg.price);
    self.postMessage({ type: "loaded", id: msg.id });
  }
};
```

Each worker has its **own** Wasm instance and linear memory.

### Q3. What is structured clone, and what does it cost?

`postMessage(data)` copies `data` using the structured clone algorithm: deep-copies objects, arrays, typed arrays, Maps, etc. (functions and DOM nodes cannot be cloned). For a 16 MB `Float64Array`, both sender and receiver briefly hold a copy, and the copy time is on both threads. Arrays of objects are much worse than typed arrays because every object is serialised.

### Q4. What are transferables, and how do you use them? ⭐ Frequently asked

Transferring moves ownership of an `ArrayBuffer` to the other thread with no copy. The sender's buffer becomes detached (`byteLength === 0`).

```ts
const ts = new Float64Array(2_000_000);
const price = new Float64Array(2_000_000);
worker.postMessage({ type: "load", id: 1, ts, price }, [ts.buffer, price.buffer]);
console.log(ts.byteLength); // 0 — no longer usable here
```

Gotcha: you transfer the **buffer**, not the view, and if two views share one buffer both become unusable.

### Q5. Why do worker requests need ids?

Messages are asynchronous; if the user switches timeframe three times quickly, three responses come back, possibly out of order. A request id ("ticket") lets you match responses to requests and ignore outdated ones.

```ts
let nextId = 0;
const pending = new Map<number, (v: unknown) => void>();

worker.onmessage = (e) => {
  const { id, result } = e.data;
  pending.get(id)?.(result);
  pending.delete(id);
};

export function request<T>(msg: object, transfer: Transferable[] = []): Promise<T> {
  const id = ++nextId;
  return new Promise<T>((resolve) => {
    pending.set(id, resolve as (v: unknown) => void);
    worker.postMessage({ ...msg, id }, transfer);
  });
}
```

### Q6. Can a worker touch the DOM?

No. Workers have no `document` or `window`. They can use `fetch`, `IndexedDB`, `OffscreenCanvas`, timers and `postMessage`. Pattern: the worker computes packed arrays; the main thread updates the chart/grid. With `OffscreenCanvas` a worker can also render to a canvas transferred from the main thread.

---

## Mid level

### Q1. Implement "latest request wins" for a timeframe switcher.

```ts
let latestTicket = 0;

async function onTimeframeChange(bucketMs: number) {
  const ticket = ++latestTicket;
  const candles = await request<Float64Array>({ type: "candles", bucketMs });
  if (ticket !== latestTicket) return; // a newer request superseded this one
  chart.setData(candles);
}
```

This prevents stale renders but does **not** stop the worker from doing wasted work. For that you need cancellation (next question).

### Q2. How can you cancel a long Wasm computation running in a worker? ⭐ Frequently asked

A synchronous Wasm call cannot be interrupted by a message, because the worker's event loop is busy. Options:

1. **Chunk the work**: process N rows per call and yield between chunks so a "cancel" message can be handled.
2. **Shared cancel flag**: with `SharedArrayBuffer`, the main thread writes a flag that the Wasm loop checks (requires cross-origin isolation).
3. **`worker.terminate()`**: kills it instantly; you lose the instance and loaded data, and must re-create and re-load.

```ts
// Inside the worker: chunked with cooperative cancellation
let cancelledId = -1;

async function aggregate(id: number, total: number) {
  const CHUNK = 250_000;
  for (let start = 0; start < total; start += CHUNK) {
    if (cancelledId === id) return null;
    store!.aggregate_range(start, Math.min(start + CHUNK, total));
    await new Promise((r) => setTimeout(r, 0)); // let onmessage run
  }
  return store!.finish();
}
```

Choose chunk size so each chunk is ~5–20 ms.

### Q3. When is a single dedicated worker enough, and when do you need a pool?

One worker is enough when the bottleneck is "don't block the main thread" and the work per request fits your latency budget. A pool helps when one request is CPU-bound and divisible (e.g. binning 20M geo points). Pools cost memory (one Wasm instance + data copy per worker) and startup time. `navigator.hardwareConcurrency` gives a hint; use `min(hardwareConcurrency - 1, 4)` as a starting point and measure.

### Q4. Partition-and-merge: how do you bin 20M lat/lon points into a heatmap using 4 workers?

Each worker bins its slice into a local grid of counts; the main thread (or one worker) sums the grids. Binning is associative, so merge is just addition.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn bin_points(
    lat: &[f32], lon: &[f32],
    min_lat: f32, max_lat: f32, min_lon: f32, max_lon: f32,
    rows: usize, cols: usize,
) -> Vec<u32> {
    let mut grid = vec![0u32; rows * cols];
    if rows == 0 || cols == 0 || !(max_lat > min_lat) || !(max_lon > min_lon) {
        return grid;
    }
    let (dlat, dlon) = (max_lat - min_lat, max_lon - min_lon);
    for (&la, &lo) in lat.iter().zip(lon) {
        if !(la >= min_lat && la <= max_lat && lo >= min_lon && lo <= max_lon) {
            continue; // out of bounds or NaN
        }
        let r = (((la - min_lat) / dlat * rows as f32) as usize).min(rows - 1);
        let c = (((lo - min_lon) / dlon * cols as f32) as usize).min(cols - 1);
        grid[r * cols + c] += 1;
    }
    grid
}
```

```ts
const parts = await Promise.all(workers.map((w, i) => runOn(w, slices[i])));
const merged = new Uint32Array(rows * cols);
for (const g of parts) for (let i = 0; i < merged.length; i++) merged[i] += g[i];
```

Not every operation merges this easily: means need (sum, count); medians/percentiles need sketches (e.g. t-digest) or a second pass; LTTB downsampling is not associative across arbitrary splits.

### Q5. What do COOP and COEP headers do and why do you need them for `SharedArrayBuffer`? ⭐ Frequently asked

After the Spectre vulnerabilities, browsers only allow `SharedArrayBuffer` in **cross-origin isolated** pages. You opt in by serving:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

(`credentialless` is an alternative COEP value in supporting browsers.) Check at runtime with `self.crossOriginIsolated`. Side effects: cross-origin resources (images, scripts, iframes, some analytics/ads, OAuth popups) must opt in with CORS/CORP or they break. That is a real product cost — evaluate it before committing to shared memory.

```ts
if (!crossOriginIsolated) {
  console.warn("SharedArrayBuffer unavailable; falling back to message passing");
}
```

### Q6. Debugging: responses from the worker seem to arrive, but the chart sometimes shows the previous timeframe. Why?

Typical causes:

1. No request id / ticket check — an older slow response overwrote a newer one.
2. Responses keyed by `type` rather than id, so two in-flight "candles" requests collide.
3. React state set from a closure that captured an old timeframe value.

Fix with the ticket pattern (Mid Q1) and log `{id, sentAt, receivedAt}` in development to see out-of-order completions.

### Q7. How do you handle errors from Wasm inside a worker?

Wrap calls in `try/catch` and post a structured error; also listen to `worker.onerror` for load failures (e.g. 404 on the `.wasm`) and `onmessageerror` for clone failures.

```ts
self.onmessage = async (e) => {
  const { id } = e.data;
  try {
    await ready;
    const result = handle(e.data);
    self.postMessage({ id, ok: true, result }, collectTransfers(result));
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
```

A Rust panic leaves the instance in an undefined state; after a panic, re-create the worker.

---

## Senior

### Q1. A product manager reports the dashboard freezes for ~2 seconds when switching timeframe on 2M ticks. What do you do? ⭐ Frequently asked

1. **Reproduce and measure**: Performance panel recording; identify long tasks. Split time into (a) message/copy, (b) Wasm compute, (c) chart `setOption`/render, (d) React re-render.
2. **Common findings and fixes**:
   - Ticks re-sent on each switch → load once into a worker-held `TickStore`, send only `bucketMs`.
   - Compute on main thread → move to worker.
   - Chart receives 2M points → aggregate to candles / downsample to ~2× pixel width (file 05).
   - Result as array of objects → return packed `Float64Array`, transfer it.
   - Stale responses rendering → ticket pattern.
3. **Verify**: median and p95 of "click → chart painted" over 20 runs, before/after, on a throttled CPU profile.
4. **Guardrails**: show a lightweight loading state if > 100 ms; debounce rapid switches.

### Q2. When are Wasm threads (`wasm-bindgen-rayon`) worth it compared to a worker pool of independent instances?

Wasm threads = multiple workers sharing **one** linear memory (`SharedArrayBuffer`), so data is loaded once and `rayon` can parallelise loops (`par_iter`).

```rust
use rayon::prelude::*;
use wasm_bindgen::prelude::*;
pub use wasm_bindgen_rayon::init_thread_pool;

#[wasm_bindgen]
pub fn sum_sq(xs: &[f64]) -> f64 {
    xs.par_iter().map(|x| x * x).sum()
}
```

```ts
import init, { initThreadPool, sum_sq } from "./pkg/par.js";
await init();
await initThreadPool(navigator.hardwareConcurrency);
```

Costs: nightly Rust with `-Z build-std` and `+atomics,+bulk-memory` target features, COOP/COEP on the whole app, the main thread must not block on atomics (run the pool from a worker), harder debugging, and Safari/embedded webview compatibility work. Benefits: one copy of data, fine-grained parallelism. Choose a pool of independent instances when data partitions cleanly and isolation headers are not acceptable; choose threads when the dataset is huge and partitioning would duplicate memory.

### Q3. Design a worker protocol for a dashboard with charts, a grid and search over the same dataset.

- **One "data worker"** owns the dataset in Wasm (single copy). All views query it.
- **Messages**: `{ id, type, payload }`; responses `{ id, ok, result | error }`.
- **Priorities**: interactive queries (grid window, tooltip) before batch work (export, full re-index). Implement a small priority queue in the worker and run batch work in chunks.
- **Cancellation**: `cancel(id)` message checked between chunks; `terminate()` as last resort.
- **Transfers**: results as typed arrays, transferred.
- **Versioning**: every dataset load increments a `datasetVersion`; responses include it; the UI drops results for old versions.
- **Observability**: per-message timing logged in development.

Trade-off: one worker serialises requests — if export takes seconds, grid scroll waits unless you chunk. Alternative: a second worker for batch work, at the cost of a second data copy.

### Q4. What are the failure modes of transferring buffers back and forth?

- **Detached sender buffers** — code that still reads the old array sees length 0.
- **Ping-pong ownership** — each side waits for the buffer to come back; logic bugs cause deadlock-like UI stalls.
- **Transferring a view of a larger buffer** — you give away the whole buffer, not only the view's range.
- **Wasm memory cannot be transferred** — `wasm.memory.buffer` can't be given away; you must copy out (`slice()`) then transfer the copy.

```ts
// In the worker: copy out of Wasm memory, then transfer the copy
const out = new Float64Array(wasm.memory.buffer, ptr, len).slice();
self.postMessage({ id, result: out }, [out.buffer]);
```

### Q5. How do you decide chunk size for cooperative scheduling?

Target each chunk at a few milliseconds of work so cancel and higher-priority messages are handled quickly, but large enough that per-chunk overhead (message turn, re-entering Wasm) stays small. Measure rows/ms on a slow device, then `chunkRows = rowsPerMs × targetMs`. Adapt at runtime: measure the first chunk and resize. Log total time vs single-shot time; overhead should be a few percent.

### Q6. How would you share a cancel flag with Wasm using `SharedArrayBuffer`?

With cross-origin isolation, pass an `Int32Array` over a `SharedArrayBuffer` to the worker. The main thread sets it with `Atomics.store`; the worker passes the current value to Wasm per chunk, or the Wasm side (built with atomics) reads it directly.

```ts
// main thread
const flag = new Int32Array(new SharedArrayBuffer(4));
worker.postMessage({ type: "init", flag });
cancelButton.onclick = () => Atomics.store(flag, 0, 1);
```

```ts
// worker (plain single-threaded Wasm): check between chunks
if (Atomics.load(flag, 0) === 1) return cancelled();
```

Even without isolation, the chunked approach with messages works; shared flags mainly reduce latency when chunks must be large.

### Q7. How do you test worker code?

- Keep message handling in a pure function `handle(state, msg) → result` and unit test it in Node without a worker.
- Integration-test the real worker with Playwright in a headless browser, asserting ordering, cancellation and error paths.
- Inject artificial delays to reproduce out-of-order responses.
- Assert transfers: after `postMessage`, the sender's buffer has `byteLength === 0`.

---

## Architect

### Q1. Define a platform standard for off-main-thread compute across all apps.

- Rule: any computation that can exceed the long-task threshold on the reference device runs in a worker.
- Provide a shared **worker RPC library** (request ids, typed messages, timeouts, cancellation, transfers, error envelopes) so teams don't reinvent it.
- Standard worker bootstrap: module worker, `--target web` Wasm init, version check, health ping.
- Observability: per-message duration, queue depth, worker crashes reported to monitoring.

### Q2. Build vs buy for worker RPC: Comlink or custom?

**Comlink** (a small library from the Chrome team) exposes worker objects as async proxies — fast to adopt, good for simple APIs. Custom protocols give you explicit control over transfers, priorities, cancellation and versioning. Typical choice: Comlink for prototypes and low-volume APIs; a thin custom protocol (or Comlink plus `Comlink.transfer` and explicit cancel messages) for high-volume data paths. Either way, keep the message schema versioned and typed.

### Q3. Should the organisation enable cross-origin isolation (COOP/COEP) everywhere?

It unlocks `SharedArrayBuffer`, Wasm threads and high-resolution timers, but it breaks cross-origin embeds that don't send CORP/CORS headers (third-party widgets, some ad/analytics scripts, OAuth popups via COOP). Process: inventory third-party resources, test with `Cross-Origin-Embedder-Policy-Report-Only` and `Cross-Origin-Opener-Policy-Report-Only` first, enable per application (or per route/subdomain) where the benefit is measured, and keep a non-isolated fallback path.

### Q4. Wasm threads vs worker pool vs server compute: how do you decide at the system level?

| Factor | Worker pool (independent instances) | Wasm threads (shared memory) | Server compute |
|--------|-------------------------------------|------------------------------|----------------|
| Data size | duplicated per worker | one copy | unlimited, central |
| Setup | low | high (nightly, isolation) | backend team |
| Latency | local, no network | local | network round trip |
| Device variance | high | high | low |
| Cost | user's CPU | user's CPU | your infra |

Decide per workload with measurements on the reference device; document the decision in an ADR.

### Q5. How do you set concurrency budgets so multiple features don't fight for CPU?

Multiple features each spinning up `hardwareConcurrency` workers oversubscribe the CPU and memory. Standard: a shared, app-level worker pool/scheduler with priorities (interactive > visible > background), a cap on concurrent workers, and lazy creation. Background precomputation must yield to interaction.

### Q6. How do you migrate an existing main-thread Wasm feature into workers safely?

1. Introduce an async facade (`Promise`-returning) while still running on the main thread.
2. Update all callers to async (the hardest part — UI states for loading/stale).
3. Move the implementation behind the facade into a worker; add transfers.
4. Add request ids, cancellation and error envelopes.
5. Roll out behind a flag; compare interaction latency and error rates.

---

## Production scenarios

### P1. A worker silently dies on low-memory Android devices

**Situation:** On some Android devices the dashboard never finishes loading — the spinner spins forever. No JS errors are reported.

**First 15 minutes:** Check whether the main thread has a timeout for worker responses (it doesn't); check `worker.onerror`; look at device memory distribution of affected sessions; reproduce with Chrome DevTools remote debugging on a low-RAM device.

**Root-cause candidates:** The OS/browser kills the worker (or the instance fails to grow memory) with no message back; `onerror` not wired; promise never settles.

**Fix and prevention:** Request timeouts and a heartbeat; `onerror`/`onmessageerror` handlers; restart-and-retry once with smaller chunk sizes; device-aware dataset limits; RUM metric "worker request timed out" by device class.

**What interviewers listen for:** Designing for silent failure (timeouts, heartbeats), not assuming the worker always answers.

### P2. Enabling COOP/COEP broke login and embedded widgets

**Situation:** After enabling cross-origin isolation for Wasm threads, OAuth popup login fails and a third-party support widget disappears.

**First 15 minutes:** Roll back the headers (config change); check console for COEP blocking messages; list cross-origin resources.

**Root-cause candidates:** COOP `same-origin` severs `window.opener` for the OAuth popup; COEP `require-corp` blocks resources lacking CORP/CORS.

**Fix and prevention:** Use report-only headers first; scope isolation to the analytics route/subdomain; evaluate `credentialless`; ask vendors for CORP headers; keep a non-threaded fallback.

**What interviewers listen for:** Fast rollback, understanding the blast radius of isolation headers, and staged rollout with reporting.

### P3. Stale results appear after rapid filter changes

**Situation:** Users clicking filters quickly sometimes see results for a previous filter.

**First 15 minutes:** Log request/response ids; check whether the UI matches by id/ticket.

**Root-cause candidates:** Out-of-order completion with no ticket check; cache keyed by incomplete parameters.

**Fix and prevention:** Latest-ticket-wins, dataset versioning in responses, cancellation of superseded work; a test that injects delays to force out-of-order responses.

**What interviewers listen for:** Async correctness as a design property, plus a deterministic test.

### P4. UI janks even though compute is in a worker

**Situation:** Moving compute to a worker didn't remove jank; long tasks remain on the main thread when results arrive.

**First 15 minutes:** Profile: look at `structuredClone`/deserialize time on message receipt and at rendering after it.

**Root-cause candidates:** Large arrays of objects posted back (deserialization on main thread); results not transferred; chart receives full-resolution data.

**Fix and prevention:** Return typed arrays and transfer them; reduce results to render size in the worker; budget message size; add a long-task monitor (`PerformanceObserver` for `longtask`).

**What interviewers listen for:** Knowing the receiving side also pays for structured clone.

### P5. CPU fans spin and battery drains on idle dashboards

**Situation:** Laptop users report high CPU while the dashboard is idle in a background tab.

**First 15 minutes:** Check worker activity in the Performance panel; look for polling loops, background precomputation without stop conditions, and timers in workers.

**Root-cause candidates:** Precompute loops that never finish; `setTimeout(0)` chunk loops spinning without work; telemetry streams processed at full rate while hidden.

**Fix and prevention:** Pause on `document.visibilityState === "hidden"`; bound background work; throttle streaming aggregation when hidden; add a CPU-idle test in CI (no worker messages for N seconds when idle).

**What interviewers listen for:** Respecting user resources, lifecycle awareness (visibility), and bounded background work.

---

## Practice exercises

1. **Typed request helper.** Extend the `request()` helper with `ok/error` handling and a timeout that rejects after N ms.
   *Outline:* store `{resolve, reject, timer}` in the map; on response clear the timer and resolve/reject based on `ok`; on timeout delete the entry and reject with `new Error("timeout")`.

2. **Partitioned stats.** Compute mean and standard deviation of 10M values across 4 workers.
   *Outline:* each worker returns `(n, mean, M2)` (Welford); merge pairs with Chan's parallel formula: `delta = mb - ma; n = na + nb; mean = ma + delta*nb/n; M2 = M2a + M2b + delta^2*na*nb/n`; std = `sqrt(M2/(n-1))`. Verify against a single-thread result.

3. **Cancellable export.** Build a CSV export over 5M rows that can be cancelled and reports progress.
   *Outline:* worker loops in 100k-row chunks calling Wasm `encode_rows(start, end)` that returns bytes; pushes them to an array of `Uint8Array`s; posts progress every chunk; checks a cancel id; at the end builds a `Blob` and transfers nothing (Blobs are cloned cheaply by reference).

## Further reading

- [MDN: Using Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)
- [MDN: Transferable objects](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)
- [MDN: SharedArrayBuffer — security requirements](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer#security_requirements)
- [MDN: crossOriginIsolated](https://developer.mozilla.org/en-US/docs/Web/API/crossOriginIsolated)
- [wasm-bindgen guide — parallel raytracing example](https://rustwasm.github.io/docs/wasm-bindgen/examples/raytrace.html)
- [wasm-bindgen-rayon](https://github.com/RReverser/wasm-bindgen-rayon)
- Repository: [SIMD and advanced](../06-simd-and-advanced.md), [clinical-ops demo](../../demos/clinical-ops/README.md)

[← Back to the question bank index](README.md)
