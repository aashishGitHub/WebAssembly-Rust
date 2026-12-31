# 8. Project-based WebAssembly interview questions

**Level:** intermediate to senior  
**How to use:** answer each question aloud, then compare your reasoning with the answer. Treat the code as focused excerpts from the runnable [image demo](../demos/learning-image/README.md) and [clinical-operations demo](../demos/clinical-ops/README.md), not as a substitute for reading the complete projects.

These questions use the projects to practice senior-level decisions about Rust/Wasm boundaries, browser workers, large datasets, memory, measurement, and safe optimization. A strong answer explains both the design and what evidence would change it.

## System design and Wasm boundaries

### 1. Why use both Web Workers and WebAssembly? Would Wasm alone keep the UI responsive?

**Answer:** No. Wasm describes how code executes; it does not schedule that code away from the browser's main thread. A long synchronous Wasm call made from the UI thread can still block input and rendering. In these demos, a module Worker owns the CPU-heavy request and initializes Wasm there. The Worker protects UI responsiveness; Wasm is an implementation choice for the computation.

I would still measure main-thread work separately. Large messages, canvas rendering, or a large React update can cause jank even when the kernel runs in a Worker.

### 2. Why batch work into one Wasm export rather than calling Rust once per record?

**Answer:** Crossing the JS/Wasm boundary has fixed overhead and may involve conversions or copies. A per-record API makes that cost proportional to record count. The clinical demo instead loads a packed dataset once, then sends one dashboard request containing filters. Rust scans the retained records and returns a compact summary.

```ts
const response = await request({
  type: "dashboard",
  mode: "wasm",
  filters: { country, status },
});
```

This keeps the boundary coarse-grained. The response still crosses the boundary, so I would keep it compact and measure actual conversion costs rather than assuming the call is free.

### 3. What data contract does the clinical kernel use, and what are its trade-offs?

**Answer:** Each record is six `u32` values: subject number, site, country, status, week, and adherence. This fixed-width schema is compact and straightforward to validate and decode. It also avoids transferring a graph of JavaScript objects for every query.

```rust
const ROW_WIDTH: usize = 6;

for row in rows.chunks_exact(ROW_WIDTH) {
    // Validate ranges before constructing the retained Rust record.
    if row[1] as usize >= SITE_COUNT || row[2] >= COUNTRY_COUNT as u32 {
        return Err(JsValue::from_str("Record contains an out-of-range field"));
    }
    records.push(Record {
        subject_id: row[0],
        site_id: row[1],
        country_id: row[2],
        status: row[3],
        week: row[4],
        adherence: row[5],
    });
}
```

The trade-off is that a packed buffer is less self-describing than objects. The row width, field order, code ranges, and summary layout must be documented and tested on both sides. If the schema changes, update the Rust decoder, TypeScript decoder, and parity tests together.

### 4. How would you estimate the clinical demo's memory use at 250,000 records?

**Answer:** The packed JavaScript `Uint32Array` uses approximately:

```text
250,000 records × 6 values × 4 bytes = 6,000,000 bytes (~5.72 MiB)
```

The retained Rust `Record` values are also six `u32` fields, about another 6 MB for 250,000 records on this target. The `wasm-bindgen` slice conversion can require a temporary Wasm-side input copy while `load_records` constructs the Rust `Vec`, so initialization can briefly require roughly 18 MB for the JS rows, temporary input, and Rust records together. Allocator capacity, runtime overhead, and other browser resources add to that estimate.

I would verify layout with `std::mem::size_of::<Record>()`, profile the actual browser, and test the maximum allowed dataset on low-memory devices. A record limit is a safety guard, not proof that every device can comfortably load that many rows.

### 5. Why build the Rust dataset locally and publish it only after validation succeeds?

**Answer:** Dataset initialization crosses multiple failure points: generation, Wasm initialization, input conversion, and Rust validation. Building into a local value and assigning shared worker state only after `load_records` succeeds avoids leaving JavaScript and Wasm with different active datasets.

```ts
const generatedRows = generateSyntheticRecords(request.size, request.seed);
await ensureWasm();
const count = load_records(generatedRows);

// Publish only after Rust has accepted the full dataset.
rows = generatedRows;
```

In Rust, parse into a temporary `Vec<Record>` and replace the retained state only after all rows pass validation. This gives initialization a transactional shape: either the new dataset is ready, or the previous valid state remains.

## Large data, query design, and optimization

### 6. Does the virtualized grid make a large dataset query cheap?

**Answer:** It reduces DOM work, not necessarily data-query work. The UI renders a small viewport and asks the Worker for a bounded page. A naive `get_page` filters the records and skips to the requested offset on every call, which is **O(N)** per page request in the worst case. Scrolling through many page windows would then rescan the dataset repeatedly.

The clinical demo now uses the first option below. `get_page` keeps a row-id index for the most recent filter, so a filter change costs one O(N) scan and every later scroll page is an O(page size) slice. See `PAGE_INDEX` in the Rust crate and `FilteredIndexPager` in the TypeScript baseline. Other options to consider when profiling points at paging:

- Building a filtered index when filters change, then paging the index in O(page size) (implemented).
- Using cursor-based paging that remembers the last source position scanned.
- Keeping a small bounded cache of recent filter/page results (the library grid view caches at most 12 pages).
- Sorting or indexing a frequently queried key once and using binary search.

I would compare the extra memory and filter-change latency against repeated scans. I would not precompute every possible index without estimating its size and cache behavior.

### 7. When would you pre-aggregate the dashboard instead of scanning on each filter?

**Answer:** There are only seven country filter choices (all plus six regions) and six status choices (all plus five statuses), or 42 filter combinations. Each summary is 153 `u32` values, about 612 bytes. Storing all 42 summaries is roughly 25 KB, excluding small container overhead.

One design is to compute the 42 summaries in a single pass. Each record contributes to four summaries: all/all, its country/all, all/its-status, and its country/its-status.

```rust
const COUNTRY_FILTERS: usize = 7; // "all" plus six country IDs
const STATUS_FILTERS: usize = 6;  // "all" plus five status IDs

for record in &records {
    let country_slots = [0, record.country_id as usize + 1];
    let status_slots = [0, record.status as usize + 1];

    for country_slot in country_slots {
        for status_slot in status_slots {
            let summary_index = country_slot * STATUS_FILTERS + status_slot;
            summaries[summary_index].add_record(record);
        }
    }
}
```

This shifts work to initialization and adds four aggregate updates per record, while making dashboard reads close to O(1). It is attractive when filters are queried repeatedly and the dimensions are small and bounded. It is less attractive when data updates frequently, dimensions grow, or the application needs arbitrary filters. Keep the JavaScript baseline semantically equivalent and prove parity before comparing speeds.

The clinical demo implements this. In Rust, `build_summary_cache` runs inside `load_records` and `cached_dashboard` serves the lookup; the TypeScript baseline has `buildSummaryCache`. Tests assert that all 42 cached summaries equal a full scan. The benchmark still compares the full-scan kernels, because comparing a cached lookup with a scan would be meaningless.

### 8. What would you optimize first if the 250,000-row view were still slow?

**Answer:** First locate the cost rather than assuming the Rust loop is the bottleneck. Measure generation, JS-to-Wasm input conversion, Rust loading, filtering/aggregation, page scans, result conversion, message delivery, and rendering separately. The current page result is at most `200 × 6 × 4 = 4,800` bytes, so repeated filtering scans may matter more than transferring a page.

Then optimize the dominant measured cost. Possible steps include caching an index for the active filter, pre-aggregating the 42 fixed dashboard combinations, reducing temporary allocations, or changing the packed schema. Re-run correctness and memory tests after each change. Optimizing the kernel while leaving a repeated full scan or unnecessary copy in the path may not improve user-visible latency.

### 9. Why is a typed array not automatically zero-copy across the Rust boundary?

**Answer:** The JS buffer and Wasm linear memory are distinct memory regions. A binding that accepts `&[u32]` commonly copies or converts the typed array into Wasm memory. Similarly, returning a Rust `Vec<u32>` can allocate and copy a JS typed array. The demos pay the input cost once at initialization and then query Rust-owned records, which amortizes it across filter changes.

If a future design uses direct views into `WebAssembly.Memory`, it must handle allocation, ownership, bounds, and memory growth carefully. After non-shared memory grows, an old JavaScript view may refer to a detached buffer; recreate views from the current `memory.buffer`.

### 10. How would you make benchmark results credible?

**Answer:** The demo checks JS/Wasm output parity and reports medians across repeated runs, with initialization measured separately. That is a useful starting point, but I would also:

1. Use the same data, filters, release build, and device for both paths.
2. Report input size, browser version, warm-up policy, and whether transfer/rendering are included.
3. Separate cold startup, data loading, warm kernel time, and end-to-end interaction latency.
4. Alternate or randomize which implementation runs first to reduce order bias.
5. Repeat on representative low-end devices and inspect distributions, not just a single median.
6. Compare against an optimized JavaScript baseline and verify exact output parity.

The current worker benchmark measures the dashboard computation and its binding conversions inside the Worker. It does not include the request/response transfer to the UI or React rendering. A faster kernel is not automatically a faster user experience.

## Runtime behavior, concurrency, and operations

### 11. What does a request ticket solve, and what does it not solve?

**Answer:** A ticket prevents a late response for old filters from replacing newer UI state. The clinical grid tags cached pages with their offset and filters; the benchmark similarly ignores results after the user changes filters or dataset.

```ts
const ticket = ++benchmarkTicket.current;
const result = await request({ type: "benchmark", filters });

if (ticket !== benchmarkTicket.current) {
  return; // A newer user choice superseded this response.
}
setBenchmark(result);
```

A ticket does **not** stop the old computation. A synchronous Wasm call in a Worker cannot receive a normal message until it returns. If cancellation becomes a requirement, split the work into chunks that yield to the Worker event loop, use a carefully designed shared cancellation flag where deployment headers permit it, or terminate and recreate the Worker. Measure the impact before adding that complexity.

### 12. Does one Worker make the computation parallel?

**Answer:** No. It moves synchronous work off the UI thread, but one Worker still runs its JavaScript/Wasm task on one worker thread at a time. Parallel processing would require partitioning the data and coordinating multiple Workers, or using Wasm threads with shared memory and the necessary browser isolation configuration (typically cross-origin isolation headers).

I would parallelize only after profiling shows the single-worker kernel misses a latency target. Partitioning adds data duplication or shared-memory coordination, worker startup, merge costs, and more complicated error handling. For 250,000 rows, a better index or pre-aggregation may be simpler and faster.

### 13. Would SIMD improve the image-processing demo?

**Answer:** It might improve the grayscale transform, but not necessarily the whole operation. The image kernel reads and writes four bytes per pixel and also increments a histogram bin selected by each computed gray value. SIMD can process multiple color transforms, but histogram updates are irregular and can require reduction or scalar accumulation. Memory bandwidth may become the limit.

I would retain the scalar implementation as a correctness reference, implement a SIMD path behind supported target-feature checks, handle the non-vector-sized tail, and test both implementations against the same input. Benchmark transformation, histogram, boundary copies, and end-to-end Worker latency separately. Do not enable a SIMD-only build unless supported browsers and deployment requirements are clear.

### 14. What happens if Wasm initialization fails once and then the network recovers?

**Answer:** A cached rejected initialization promise would make every later request fail immediately. The demo clears the cached promise when initialization rejects, then rethrows the original error. A subsequent user action can retry, while the UI still receives the failure explicitly.

```ts
wasmPromise = initWasm().catch((error: unknown) => {
  wasmPromise = undefined;
  throw error;
});
```

I would also distinguish network/fetch failures from compile, link, and runtime failures in diagnostics. Retry should not conceal a deterministic incompatibility or malformed artifact.

### 15. What tests would you require before releasing a Rust/Wasm optimization?

**Answer:** At minimum, test:

- Rust unit cases for filters, empty input, maximum values, invalid record ranges, and page limits.
- Differential JS-versus-Wasm tests over fixed fixtures and generated datasets.
- Boundary cases around page transitions, empty filters, and the largest supported data size.
- Worker protocol behavior for stale requests, worker errors, and Wasm initialization failures.
- Browser integration for the actual generated package, not only the Rust function in isolation.
- Performance and peak memory on supported target browsers using release artifacts.

For a high-risk change, add randomized/property-based inputs and retain failing seeds. Treat parity, latency, memory, and bundle/startup size as separate release criteria.

### 16. What changes if the same product uses Go instead of Rust?

**Answer:** The host architecture remains similar: JavaScript owns the UI, a Worker owns CPU-heavy requests, and the Go code exposes a narrow API. But the Go `js/wasm` target brings Go's runtime and browser glue, which can materially change startup, artifact size, memory, and JS interoperability. `GOOS=wasip1 GOARCH=wasm` targets a WASI host and is not a drop-in replacement for browser `js/wasm`.

I would choose based on the team's existing Go code, required libraries, deployment target, and measured operational costs—not a general claim that one language is faster. See the [Go guide](03-go-to-wasm.md) for the browser/WASI distinction.

### 17. What safety boundary matters in the clinical-operations showcase?

**Answer:** All records are deterministic synthetic examples. The dashboard is not clinical decision support, and its simple linear trend is illustrative, not validated. A production system involving sensitive or clinical data would need a separate privacy, security, regulatory, data-quality, and model-validation review. Do not treat the portfolio demo's status codes, metrics, or forecast as a clinical schema or recommendation.

## Project code map

- [Clinical Rust analytics](../demos/clinical-ops/rust/src/lib.rs): record validation, aggregation, paging, forecast, and Rust tests.
- [Clinical Worker](../demos/clinical-ops/web/src/analytics.worker.ts): retained dataset, Wasm initialization, worker protocol, and benchmarks.
- [Clinical UI](../demos/clinical-ops/web/src/App.tsx): filter lifecycle, virtualized grid, charts, stale-response guards, and responsiveness metric.
- [Image Rust kernel](../demos/learning-image/rust/src/lib.rs): grayscale transform, histogram, and edge-case tests.
- [Image Worker](../demos/learning-image/web/src/image.worker.ts): transfer of image buffers and worker-side JS/Wasm execution.

## Interview answer structure

For each question, answer in this order:

1. State the current design and its complexity or data boundary.
2. Identify its principal trade-off or failure mode.
3. Explain what you would measure or test before changing it.
4. Describe the smallest safe optimization and how you would verify parity.

Senior answers do not need to claim that Wasm is always faster. They should show that you can make a targeted architecture choice, quantify its costs, and change it safely when real workload evidence calls for it.
