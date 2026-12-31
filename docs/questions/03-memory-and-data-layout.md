# 03 — Memory and Data Layout

A WebAssembly module sees memory as one big, growable `ArrayBuffer` called **linear memory**. How you lay data out inside it — rows vs columns, `f32` vs `f64`, preallocated vs grown on demand — decides whether your dashboard handles 10 million points smoothly or stutters and crashes the tab. This file covers linear memory, pages, growth, the classic "detached view" bug, columnar layouts, alignment, arenas and back-of-the-envelope memory estimates.

**Prerequisites:** [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md); typed arrays (`Float64Array`, `Uint32Array`) in JS.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. What is linear memory?

A contiguous, byte-addressable array that the Wasm module reads and writes with load/store instructions. From JS it is a `WebAssembly.Memory` whose `.buffer` is an `ArrayBuffer`. Rust's heap (`Vec`, `String`, `Box`) lives inside it. A pointer in Rust is just an offset into that buffer.

```ts
const wasm = await init();
const mem = wasm.memory as WebAssembly.Memory;
console.log(mem.buffer.byteLength); // multiple of 65,536
```

The module cannot access anything outside its linear memory, which is a big part of Wasm's sandbox.

### Q2. What is a Wasm page, and how big is it? ⭐ Frequently asked

A page is **64 KiB = 65,536 bytes**. Memory size is always a whole number of pages. `memory.grow(n)` adds `n` pages and returns the old size in pages (or `-1` on failure inside Wasm; JS's `Memory.grow` throws a `RangeError`).

Worked example: 16 MiB = 16 × 1,048,576 = 16,777,216 bytes = 16,777,216 / 65,536 = **256 pages**.

wasm32 can address at most 65,536 pages = **4 GiB**; browsers may impose lower practical limits, and mobile devices often fail much earlier.

### Q3. Can linear memory shrink?

No. Memory only grows. If a one-off import of a 500 MB file grows memory to 600 MB, the tab keeps that 600 MB until the instance is discarded. Strategies: process in chunks, reuse buffers, or run the job in a worker whose instance you terminate afterwards.

### Q4. How do you read a Rust `Vec<f64>` from JS without copying?

Expose the pointer and length, then create a typed-array **view** on `memory.buffer`.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Buffer {
    data: Vec<f64>,
}

#[wasm_bindgen]
impl Buffer {
    #[wasm_bindgen(constructor)]
    pub fn new(n: usize) -> Buffer {
        Buffer { data: vec![0.0; n] }
    }
    pub fn ptr(&self) -> *const f64 {
        self.data.as_ptr()
    }
    pub fn len(&self) -> usize {
        self.data.len()
    }
}
```

```ts
const b = new Buffer(1_000);
const view = new Float64Array(wasm.memory.buffer, b.ptr(), b.len()); // no copy
```

`ptr()` returns a byte offset; `Float64Array`'s constructor takes `(buffer, byteOffset, length-in-elements)`. The offset must be a multiple of 8 for `Float64Array` — Rust's `Vec<f64>` guarantees that.

### Q5. What is a "detached" or stale view and why does it happen? ⭐ Frequently asked

When memory grows, the old `ArrayBuffer` is **detached** and replaced by a new, larger one. Any typed array created on the old buffer now has `length === 0` (detached) and reading it returns nothing useful. Any Rust allocation (pushing to a `Vec`, creating a `String`) can trigger growth.

```ts
const view = new Float64Array(wasm.memory.buffer, b.ptr(), b.len());
store.load_more(bigChunk);   // may call memory.grow internally
console.log(view.length);   // 0 -> stale view!
```

Fix: **re-create views immediately before use**, never cache them across calls into Wasm.

```ts
function f64View(ptr: number, len: number): Float64Array {
  return new Float64Array(wasm.memory.buffer, ptr, len);
}
```

### Q6. What do row layout and columnar layout mean? ⭐ Frequently asked

- **Row (array of structs, AoS):** `[{t, price, qty}, {t, price, qty}, ...]`
- **Columnar (struct of arrays, SoA):** `{ t: [...], price: [...], qty: [...] }`

```rust
// Row layout
pub struct Tick { pub t: f64, pub price: f64, pub qty: f32 }
pub type Rows = Vec<Tick>;

// Columnar layout
pub struct Ticks {
    pub t: Vec<f64>,
    pub price: Vec<f64>,
    pub qty: Vec<f32>,
}
```

Columnar is usually better for analytics: an aggregation over `price` touches only `price` bytes (cache-friendly, SIMD-friendly), and each column maps directly to one typed array in JS.

---

## Mid level

### Q1. What are `size_of` and `align_of`, and why does field order matter?

Each type has a size and an alignment. The compiler inserts padding so every field is aligned. With default `repr(Rust)`, the compiler may reorder fields to minimise padding; with `#[repr(C)]` it keeps declaration order.

```rust
use std::mem::{align_of, size_of};

#[repr(C)]
struct Bad { a: u8, b: f64, c: u8 }    // 1 + 7 pad + 8 + 1 + 7 pad = 24 bytes

#[repr(C)]
struct Good { b: f64, a: u8, c: u8 }   // 8 + 1 + 1 + 6 pad = 16 bytes

fn main() {
    assert_eq!(size_of::<Bad>(), 24);
    assert_eq!(size_of::<Good>(), 16);
    assert_eq!(align_of::<f64>(), 8);
}
```

For 5M rows, that's 120 MB vs 80 MB. Columnar layouts sidestep the issue: each column has no padding at all.

### Q2. Estimate memory for 5 million ticks with timestamp, price and quantity. ⭐ Frequently asked

Worked arithmetic, columnar:

| Column | Type | Bytes per row | Total for 5,000,000 rows |
|--------|------|---------------|--------------------------|
| t | f64 | 8 | 40,000,000 |
| price | f64 | 8 | 40,000,000 |
| qty | f32 | 4 | 20,000,000 |
| **sum** | | **20** | **100,000,000 B ≈ 95.4 MiB** |

Then add: a sort permutation `Uint32Array` (4 B × 5M = 20 MB), the original JS copy if you keep it (another ~100 MB), and transient `Vec` growth (a `Vec` doubling from 4M to 8M capacity briefly holds both buffers). Realistic peak: **~250 MB**. That is why you preallocate, drop the JS copy after transfer, and consider `f32` for prices when precision allows.

### Q3. Why preallocate with `Vec::with_capacity`?

A growing `Vec` reallocates (roughly doubling) and copies its contents each time capacity is exceeded. In Wasm that can also trigger `memory.grow`, detaching all JS views.

```rust
pub fn bucket_means(values: &[f64], bucket: usize) -> Vec<f64> {
    if bucket == 0 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(values.len().div_ceil(bucket));
    for chunk in values.chunks(bucket) {
        out.push(chunk.iter().sum::<f64>() / chunk.len() as f64);
    }
    out
}
```

Preallocation gives predictable memory, fewer copies, and fewer view invalidations.

### Q4. How do you let JS write input directly into Wasm memory (zero extra copy)?

Allocate a buffer in Rust, give JS a view, let JS fill it (e.g. from a `fetch` stream or file chunk), then call a compute function by handle.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Input {
    bytes: Vec<u8>,
}

#[wasm_bindgen]
impl Input {
    #[wasm_bindgen(constructor)]
    pub fn new(len: usize) -> Input {
        Input { bytes: vec![0; len] }
    }
    pub fn ptr(&mut self) -> *mut u8 {
        self.bytes.as_mut_ptr()
    }
    pub fn count_newlines(&self) -> u32 {
        self.bytes.iter().filter(|&&b| b == b'\n').count() as u32
    }
}
```

```ts
const file = await fileInput.files![0].arrayBuffer();
const input = new Input(file.byteLength);
new Uint8Array(wasm.memory.buffer, input.ptr(), file.byteLength).set(new Uint8Array(file));
console.log(input.count_newlines());
input.free();
```

There is still one copy (JS buffer → Wasm memory), but no extra glue copy and no per-call copy afterwards.

### Q5. Debugging: a chart randomly shows empty data after the user loads a second file. What do you check?

Classic stale view. Checklist:

1. Search for typed arrays created on `wasm.memory.buffer` that are stored in state/refs.
2. Check `view.length === 0` or `view.buffer !== wasm.memory.buffer` at render time.
3. Re-create views right before use, or `.slice()` to copy into JS-owned memory if the chart library keeps a reference.

```ts
function isStale(view: ArrayBufferView): boolean {
  return view.buffer !== wasm.memory.buffer;
}
```

Chart libraries (ECharts, uPlot) often **retain** the arrays you pass them, so pass a JS-owned copy, not a live Wasm view.

### Q6. What is an arena allocator and when is it useful in a frontend Wasm module?

An arena (bump allocator) hands out memory by moving a pointer forward and frees everything at once with `reset()`. It suits per-request scratch data (e.g. temporary buckets during one aggregation). In Rust, the simplest "arena" is a reusable `Vec` you `clear()` (keeps capacity):

```rust
pub struct Scratch {
    buckets: Vec<f64>,
}

impl Scratch {
    pub fn bucket_sums(&mut self, values: &[f64], ids: &[u32], n_buckets: usize) -> &[f64] {
        self.buckets.clear();
        self.buckets.resize(n_buckets, 0.0); // reuses capacity after the first call
        for (&v, &id) in values.iter().zip(ids) {
            if let Some(slot) = self.buckets.get_mut(id as usize) {
                *slot += v;
            }
        }
        &self.buckets
    }
}
```

Crates like `bumpalo` provide general-purpose arenas for heterogeneous allocations.

---

## Senior

### Q1. A product manager reports the analytics tab crashes on low-end laptops when loading a 3M-row CSV. Walk through your investigation. ⭐ Frequently asked

1. **Measure peak memory**: DevTools Memory panel / `performance.measureUserAgentSpecificMemory()` (cross-origin isolated only) and log `wasm.memory.buffer.byteLength` after each phase.
2. **Count copies**: the file bytes (`ArrayBuffer`), the copy into Wasm, the parsed columns, any JS arrays of objects created for the grid, and `Vec` doubling.
3. **Estimate**: 3M rows × 12 columns × 8 B = 288 MB for columns alone — too much for f64 everywhere.
4. **Fix options** (in order of payoff):
   - Stream parse in chunks; never hold the whole text plus parsed columns.
   - Use narrower types: `f32` for measures, `u32` dictionary codes for categorical strings, `u32` epoch-seconds for timestamps.
   - Keep data only in Wasm; give the grid a paged window (file 06), not 3M JS objects.
   - Run in a worker and terminate after export to reclaim memory.
5. **Verify**: re-measure peak on a throttled profile and add a guard (row limit + user-facing message).

### Q2. Columnar vs row layout: when would you still choose rows?

Choose rows when access is "whole record at a time" (e.g. rendering a detail panel, editing a record, sending a record over the network) and record count is small. Choose columns for scans, aggregations, sorting by one key, and handing data to charts. A hybrid is common: columns for numeric measures, a separate row-id → string table for display text. Measure with the actual query mix.

### Q3. How do you safely expose a zero-copy view from Rust using `js_sys::Float64Array::view`?

```rust
use js_sys::Float64Array;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Store {
    out: Vec<f64>,
}

#[wasm_bindgen]
impl Store {
    /// The returned view is valid only until the next call that may allocate.
    pub fn out_view(&self) -> Float64Array {
        // SAFETY: the view aliases `self.out`. Callers must not keep it across
        // any call into this module that can allocate (memory.grow detaches it)
        // or mutate `self.out`.
        unsafe { Float64Array::view(&self.out) }
    }
}
```

Failure modes: stale after `memory.grow`, aliasing if Rust mutates `out` while JS reads, and use-after-free if the handle is freed. Senior practice: document the contract, default to returning a copy (`Vec<f64>` → `Float64Array`), and only use views on measured hot paths.

### Q4. How do you choose numeric precision (`f64` vs `f32` vs integer) for a large dataset?

- **Timestamps in ms**: `f64` represents integers exactly up to 2^53, so epoch-ms is safe; `f32` is **not** (only 24-bit mantissa → seconds-level errors). Alternative: `u32` seconds from a base epoch, or `i64` ms (BigInt in JS — awkward).
- **Prices**: `f64` for accounting; `f32` (~7 significant digits) can be fine for charting, never for totals. Fixed-point `i64` cents/ticks for exact sums.
- **Coordinates (lat/lon)**: `f32` gives roughly metre-level precision — fine for heatmap binning, not for survey data.
- **Counts / ids**: `u32`.

Halving width halves memory and bandwidth and doubles SIMD lanes. Validate with differential tests against an `f64` reference.

### Q5. Explain `memory.grow` cost and how to plan initial/maximum memory.

Growing may require the engine to reserve/commit more virtual memory and, in some engines, copy; it also detaches every view. Options:

- Preallocate (`Vec::with_capacity`) once you know the dataset size.
- Set initial memory via linker args for predictable startup if you know a baseline:

```toml
# .cargo/config.toml
[target.wasm32-unknown-unknown]
rustflags = ["-C", "link-arg=--initial-memory=67108864"] # 64 MiB = 1024 pages
```

- Set `--max-memory` to fail fast instead of letting a bad input eat the device. (For shared memory, a maximum is required.)

Trade-off: a large initial memory costs on every page load even for users who never import big files.

### Q6. How do you design a memory-safe "window" API for a grid that scrolls through 5M rows?

Never materialise all rows in JS. Expose `fill_window(start, count)` that writes `count` rows of selected columns into a reusable output buffer, and copy that small window into JS.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Table {
    price: Vec<f64>,
    qty: Vec<f32>,
    order: Vec<u32>, // current sort permutation
    window: Vec<f64>, // [price, qty] * count
}

#[wasm_bindgen]
impl Table {
    pub fn fill_window(&mut self, start: usize, count: usize) -> Vec<f64> {
        self.window.clear();
        let end = start.saturating_add(count).min(self.order.len());
        for &row in &self.order[start.min(end)..end] {
            let r = row as usize;
            self.window.push(self.price[r]);
            self.window.push(self.qty[r] as f64);
        }
        self.window.clone() // ~60 rows x 2 cols: copying is negligible
    }
}
```

Copying 120 numbers per scroll frame is trivial; holding 5M JS objects is not.

---

## Architect

### Q1. Set an org-wide memory budget for Wasm-powered features. How?

- Pick **reference devices** (e.g. a low-end Android phone and a mid-range laptop) and measure what peak memory is safe for the whole tab.
- Allocate a budget per feature (e.g. "dashboard dataset ≤ N MB in Wasm, ≤ M MB in JS") and require a memory estimate (rows × bytes/row × copies) in design docs.
- Enforce at runtime: row limits with clear UX, `--max-memory` linker settings for fail-fast, and telemetry on `memory.buffer.byteLength`.
- Review budgets when product requirements change ("10× data") — that is a design change, not a bug fix.

### Q2. Standardise a columnar data contract across teams. What does it include?

A shared "dataset handle" contract: column names, types (`f64`, `f32`, `u32` codes, dictionary), units (ms vs s, currency minor units), null representation (NaN, sentinel, or validity bitmap), sort guarantees and row count. Consider aligning with **Apache Arrow**'s columnar format conventions so data can flow from backend (Arrow IPC) into Wasm with minimal transformation — at the cost of a larger dependency if you parse Arrow in Wasm.

### Q3. Should data live in Wasm memory, JS memory, or both?

Choose a **single source of truth** per dataset. If most operations are Wasm kernels (aggregate, sort, filter), keep data in Wasm and give JS small windows. If most consumers are JS libraries that retain arrays (charts), keep data in JS and pass slices to Wasm for specific computations. Keeping both doubles memory and creates consistency bugs. Document the decision per feature.

### Q4. When would you choose to stream data from the backend instead of loading everything into the browser?

When the dataset exceeds the device budget, changes frequently, or must be access-controlled at row level. Browser-side Wasm is great for **interactive exploration of a bounded working set** (e.g. a day of ticks, one site's telemetry). Beyond that, server-side aggregation (or pre-aggregated tiles) plus on-demand drill-down is cheaper and more robust. Hybrid: server pre-aggregates, Wasm handles fine-grained interaction on the downloaded slice.

### Q5. What are the risks of zero-copy views as a platform-wide pattern?

Zero-copy views are fragile across `memory.grow`, aliasing and lifetimes. As a platform standard, expose **copies by default** for small results, and allow views only through a vetted helper (fresh view per access, never stored in state, never passed to libraries that retain references). Document the rule and lint for `new Float64Array(wasm.memory.buffer` outside the helper.

### Q6. How do you plan for memory64?

The memory64 proposal enables >4 GiB linear memory, but it brings 64-bit pointers (larger structures), different performance characteristics and evolving tool/browser support. For frontend products, the realistic plan is to stay within wasm32 budgets (which are already beyond what most devices handle comfortably) and design for streaming/partitioning instead of "load everything".

---

## Production scenarios

### P1. Dashboard freezes and then crashes after the dataset grows 10×

**Situation:** A customer's data volume grew 10×. The dashboard now freezes on load and crashes on lower-end laptops; crash reports mention out-of-memory.

**First 15 minutes:** Get the dataset size; reproduce with synthetic data of that size; record peak memory and long tasks; check how many copies exist (fetch buffer, JS arrays, Wasm columns, grid objects).

**Root-cause candidates:** Data held in both JS and Wasm; row-of-objects JS representation; `Vec` doubling at peak; `f64` everywhere; no row limit.

**Fix and prevention:** Single source of truth in Wasm with columnar narrow types; preallocate from known row counts; stream import; server-side pre-aggregation for very large accounts; add load tests at 1×/10×/50× sizes and a memory-budget check in CI.

**What interviewers listen for:** Back-of-envelope memory math, counting copies, and asking product for the realistic growth curve.

### P2. Chart goes blank after loading a second file

**Situation:** Users report charts empty after importing an additional file; no errors in console.

**First 15 minutes:** Check whether chart data arrays are views on `wasm.memory.buffer`; check `view.buffer === wasm.memory.buffer` at render.

**Root-cause candidates:** Memory growth during the second import detached cached views.

**Fix and prevention:** Copy results (`.slice()`) before giving them to the chart; fresh-view helper; test that loads two large files and asserts chart data length > 0.

**What interviewers listen for:** Immediate recognition of detached `ArrayBuffer`s and the rule "never cache views".

### P3. Safari-only crash on iPad when opening the analytics view

**Situation:** Only iPadOS Safari users hit a reload loop ("A problem repeatedly occurred") on the analytics view.

**First 15 minutes:** Check device memory and the Wasm memory high-water mark in telemetry; test on a real device with Web Inspector; check initial/max memory settings and peak allocations.

**Root-cause candidates:** iOS kills tabs at lower memory thresholds; large `memory.grow` requests fail; large initial memory reserved upfront.

**Fix and prevention:** Lower peak memory (narrow types, chunked processing), reduce initial memory, device-aware row limits (`navigator.deviceMemory` where available, otherwise conservative defaults on iOS), graceful fallback to server-side aggregation; add a real-device test to release checks.

**What interviewers listen for:** Knowing mobile Safari memory constraints are stricter and planning graceful degradation.

### P4. Wasm memory never goes down after closing a heavy report

**Situation:** Support tickets: "the app is slow after I run the big export, until I reload".

**First 15 minutes:** Confirm memory stays high after the report closes; check where the export runs (main-thread instance vs worker).

**Root-cause candidates:** Linear memory cannot shrink; export ran in the long-lived main instance.

**Fix and prevention:** Run one-off heavy jobs in a dedicated worker and `terminate()` it afterwards; reuse buffers; document this pattern for all heavy batch features.

**What interviewers listen for:** Knowing memory can't shrink and using process (worker) lifetime as the reclamation tool.

### P5. Incorrect timestamps on a chart after a "memory optimisation"

**Situation:** After switching columns to `f32` to save memory, tooltips show times rounded to odd values and candles merge.

**First 15 minutes:** Check timestamp column type; compute `Math.fround(Date.now())` in the console to show the precision loss.

**Root-cause candidates:** Epoch milliseconds exceed `f32`'s 24-bit mantissa.

**Fix and prevention:** Keep timestamps `f64`, or store `u32` seconds/ms offsets from a base epoch; add a precision test with real-scale timestamps; document allowed narrowing per column type.

**What interviewers listen for:** Precision reasoning per column, not blanket narrowing.

---

## Practice exercises

1. **Page math.** How many pages for: (a) 1M `f64`, (b) 1920×1080 RGBA image, (c) 10M `u32` ids?
   *Outline:* (a) 8,000,000 B / 65,536 = 122.07 → **123 pages**; (b) 1920×1080×4 = 8,294,400 B → 126.56 → **127 pages**; (c) 40,000,000 B → 610.35 → **611 pages**. Always round up, then add heap overhead.

2. **Stale-view detector.** Write a TS helper `withView(ptrFn, lenFn, fn)` that always builds a fresh view and asserts it isn't detached after `fn` runs.
   *Outline:* build `new Float64Array(wasm.memory.buffer, ptrFn(), lenFn())`, run `fn(view)`, then `if (view.buffer !== wasm.memory.buffer) console.warn("memory grew during use")`.

3. **Layout refactor.** Convert `Vec<Tick { t: f64, price: f64, side: u8 }>` to columns and compute VWAP over a time window.
   *Outline:* `t: Vec<f64>, price: Vec<f64>, qty: Vec<f64>, side: Vec<u8>`; find window with `partition_point` on sorted `t`; sum `price*qty` and `qty` over the range; return `None` when qty sum is 0.

## Further reading

- [MDN: WebAssembly.Memory](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface/Memory)
- [MDN: Memory.grow()](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface/Memory/grow)
- [MDN: Typed arrays](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Typed_arrays)
- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- [The Rust book — Common collections](https://doc.rust-lang.org/book/ch08-00-common-collections.html)
- Repository: [JavaScript API guide](../04-javascript-api.md), [clinical-ops demo](../../demos/clinical-ops/README.md)

[← Back to the question bank index](README.md)
