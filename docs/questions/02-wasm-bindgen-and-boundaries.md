# 02 — wasm-bindgen and the JS/Wasm Boundary

`wasm-bindgen` generates the glue that lets JavaScript call Rust (and vice versa) with real types instead of raw integers. Most performance and correctness problems in Rust/Wasm frontends happen **at the boundary**: hidden copies, string conversions, forgotten `free()` calls, and too many tiny calls. This file explains how types cross the boundary, what each crossing costs, and how to design APIs that cross rarely and in bulk.

**Prerequisites:** [01 — Rust essentials](01-rust-essentials-for-wasm.md); comfortable with ES modules and typed arrays in TypeScript.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. What does `wasm-bindgen` actually do?

It is two things:

1. A Rust macro (`#[wasm_bindgen]`) that annotates functions, structs and imports.
2. A CLI (`wasm-bindgen`, run for you by `wasm-pack`) that reads the compiled `.wasm` and generates a JS module plus `.d.ts` types.

Raw Wasm functions only accept and return numbers (`i32`, `i64`, `f32`, `f64`). The generated glue converts strings, slices, structs and `JsValue`s into pointers + lengths in linear memory and back.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn greet(name: &str) -> String {
    format!("Hello, {name}")
}
```

```ts
import init, { greet } from "./pkg/my_crate.js";

await init();
console.log(greet("Wasm")); // "Hello, Wasm"
```

### Q2. How do common Rust types map to JS/TS?

| Rust | TypeScript | Notes |
|------|------------|-------|
| `i32`, `u32`, `f32`, `f64`, `u8`… | `number` | cheap, no allocation |
| `i64`, `u64` | `bigint` | not `number`! |
| `bool` | `boolean` | |
| `&str` / `String` | `string` | UTF-16 ↔ UTF-8 conversion + copy |
| `&[f64]` | `Float64Array` | copied into Wasm memory for the call |
| `Vec<u32>` (return) | `Uint32Array` | copied out into a new JS array |
| `Option<T>` | `T \| undefined` | |
| `Result<T, JsValue>` | `T` or **throws** | `Err` becomes a JS exception |
| `#[wasm_bindgen] struct` | class with `free()` | JS holds a handle (pointer) |
| `JsValue` | `any` | arbitrary JS value |

### Q3. Does passing a `Float64Array` to a function taking `&[f64]` copy the data? ⭐ Frequently asked

Yes. The glue allocates space in Wasm linear memory, copies the typed array in, calls your function with a pointer and length, and frees the space after the call. For a 2M-element `Float64Array` that is 16 MB copied **on every call**.

```rust
#[wasm_bindgen]
pub fn sum(xs: &[f64]) -> f64 {
    xs.iter().sum()
}
```

It is fine for one-off calls. For repeated queries on the same data, load once into a handle (Senior Q1) or write into Wasm memory directly (file 03).

### Q4. How do you return an error to JavaScript properly? ⭐ Frequently asked

Return `Result<T, JsValue>` (or `Result<T, JsError>`). The `Err` case is thrown as a JS exception that `try/catch` can handle.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn bucket_count(range_ms: f64, bucket_ms: f64) -> Result<u32, JsError> {
    if !(bucket_ms > 0.0) {
        return Err(JsError::new("bucket_ms must be > 0"));
    }
    Ok((range_ms / bucket_ms).ceil() as u32)
}
```

```ts
try {
  bucketCount(60_000, 0);
} catch (e) {
  console.error((e as Error).message); // "bucket_ms must be > 0"
}
```

`JsError` creates a real JS `Error` (with a stack). Never let user input reach a `panic!`.

### Q5. What is a `#[wasm_bindgen]` struct from the JavaScript point of view? ⭐ Frequently asked

A JS class whose instances hold a pointer into Wasm memory. The Rust data lives in linear memory; JS only has a handle. You must call `free()` (or rely on `FinalizationRegistry`, which is not guaranteed to run promptly) to release it.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Counter {
    n: u32,
}

#[wasm_bindgen]
impl Counter {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Counter {
        Counter { n: 0 }
    }
    pub fn inc(&mut self) -> u32 {
        self.n += 1;
        self.n
    }
}
```

```ts
const c = new Counter();
c.inc();
c.free(); // releases the Rust memory; using `c` afterwards throws
```

### Q6. What is the difference between `wasm-pack build --target web` and `--target bundler`? ⭐ Frequently asked

- `--target web`: generates a standalone ES module with an `init()` (default export) that you `await` before use. It fetches the `.wasm` itself, using `import.meta.url`. Works with plain `<script type="module">` and in workers.
- `--target bundler`: generates imports like `import * as wasm from "./x_bg.wasm"` and relies on the bundler (webpack, or Vite with a Wasm plugin) to load it. No explicit `init()`.
- (Also `nodejs` for CommonJS Node, and `no-modules` legacy.)

```powershell
wasm-pack build --target web --release
```

`--target web` is the most portable choice for Vite apps and module workers.

---

## Mid level

### Q1. Why is a "chatty" boundary slow, and what does a batched API look like? ⭐ Frequently asked

Each call across the boundary has fixed overhead (argument conversion, glue code, possible allocation). Calling Wasm once per point or per row multiplies that overhead and prevents the compiler from optimising the loop.

```ts
// Chatty: 1,000,000 boundary crossings
for (let i = 0; i < xs.length; i++) out[i] = wasm.scale_one(xs[i], 2);

// Batched: 1 crossing
const out2 = wasm.scale_all(xs, 2);
```

```rust
#[wasm_bindgen]
pub fn scale_all(xs: &[f64], k: f64) -> Vec<f64> {
    xs.iter().map(|x| x * k).collect()
}
```

Rule of thumb: design APIs around **arrays and handles**, not scalars and objects. Modern engines make individual calls cheap, but per-call conversions (strings, objects) are not.

### Q2. How do you return multiple arrays (e.g. x and y) without creating JS objects per point?

Return a struct handle with getters returning typed arrays, or a single packed array.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Series {
    xs: Vec<f64>,
    ys: Vec<f64>,
}

#[wasm_bindgen]
impl Series {
    #[wasm_bindgen(getter)]
    pub fn xs(&self) -> Vec<f64> {
        self.xs.clone() // copy out as Float64Array
    }
    #[wasm_bindgen(getter)]
    pub fn ys(&self) -> Vec<f64> {
        self.ys.clone()
    }
}
```

Avoid returning `Vec<Point>` via `serde_wasm_bindgen` for large data: it creates one JS object per point, which is exactly the overhead you were trying to remove.

### Q3. When should you use `js_sys::Float64Array` instead of `&[f64]`?

`js_sys::Float64Array` is a handle to a JS object; no copy happens until you ask for one. Useful when:

- You want to **write directly** into a caller-provided JS buffer (`copy_from`).
- You want to create a **zero-copy view** of Wasm memory (`Float64Array::view`, unsafe — see file 03).

```rust
use js_sys::Float64Array;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn fill_ramp(target: &Float64Array) {
    let n = target.length() as usize;
    let tmp: Vec<f64> = (0..n).map(|i| i as f64).collect();
    target.copy_from(&tmp); // one bulk copy into the JS buffer
}
```

### Q4. How do you pass a JS callback (closure) into Rust?

For a call-scoped callback, accept `&js_sys::Function` and call it. For long-lived callbacks (event listeners, timers) use `Closure`, and keep it alive as long as JS may call it.

```rust
use js_sys::Function;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn process_with_progress(n: u32, on_progress: &Function) -> Result<(), JsValue> {
    let step = (n / 10).max(1);
    for i in 0..n {
        if i % step == 0 {
            on_progress.call1(&JsValue::NULL, &JsValue::from(i))?;
        }
    }
    Ok(())
}
```

```rust
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;

pub fn on_resize() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or("no window")?;
    let cb = Closure::<dyn FnMut()>::new(move || {
        web_sys::console::log_1(&"resized".into());
    });
    window.add_event_listener_with_callback("resize", cb.as_ref().unchecked_ref())?;
    cb.forget(); // leaks intentionally: the listener lives for the page lifetime
    Ok(())
}
```

Gotcha: `forget()` leaks. For removable listeners, store the `Closure` in a struct and drop it after `removeEventListener`.

### Q5. Debugging: after a few minutes the tab's memory keeps growing. The app creates a `Series` handle every time the user hovers. What's wrong?

Each `new Series(...)` allocates in Wasm linear memory, and JS's garbage collector does not know how big it is. Without `free()`, memory grows until `FinalizationRegistry` (best-effort) reclaims it — or never, in practice. Fix:

```ts
const s = computeSeries(ticks, bucketMs);
try {
  render(s.xs, s.ys);
} finally {
  s.free();
}
```

Better: reuse one long-lived handle and call `update(...)` on it, or use TypeScript's `using` declaration with a `[Symbol.dispose]` wrapper if your toolchain supports it. Also check Wasm memory size via `wasm.memory.buffer.byteLength` in DevTools — it never shrinks.

### Q6. How do strings cross the boundary and why are they expensive?

JS strings are UTF-16; Rust strings are UTF-8. Passing `&str` encodes with `TextEncoder` (via `encodeInto`) and copies into Wasm memory; returning `String` decodes with `TextDecoder`. For a log search over 100k lines, passing each line individually means 100k encodes. Instead pass one large `Uint8Array` (already UTF-8, e.g. from `file.arrayBuffer()`) plus offsets. See file 07.

### Q7. How do you import a JS function into Rust?

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance)]
    fn now() -> f64;

    #[wasm_bindgen(js_namespace = console)]
    fn log(s: &str);
}

#[wasm_bindgen]
pub fn timed_sum(xs: &[f64]) -> f64 {
    let t0 = now();
    let s: f64 = xs.iter().sum();
    log(&format!("sum took {:.3} ms", now() - t0));
    s
}
```

Every import is a capability the module needs from the host (see file 10).

---

## Senior

### Q1. Design a boundary for a dashboard that loads 2M ticks once and then queries candles, stats and tooltips repeatedly.

Principles:

1. **Load once** into a handle (`TickStore::new(ts, price)`), paying one copy.
2. **Query by scalars** (`candles(bucketMs, fromMs, toMs)`), never re-sending the data.
3. **Return packed columns** into a reusable buffer, exposed as a view or copied once per query.
4. **Lifecycle**: one owner component creates and frees the handle; unmount calls `free()`.
5. **Run it in a worker** so even slow queries never block input (file 04).

```ts
import init, { TickStore } from "./pkg/ticks.js";

const wasm = await init(); // with --target web, init() resolves to the module exports (incl. `memory`)

export class TickEngine {
  private store: TickStore;
  constructor(ts: Float64Array, price: Float64Array) {
    this.store = new TickStore(ts, price);
  }
  candles(bucketMs: number): Float64Array {
    const n = this.store.candles(bucketMs);
    // copy out of Wasm memory so the result survives memory.grow
    return new Float64Array(wasm.memory.buffer, this.store.out_ptr(), n * 5).slice();
  }
  dispose() {
    this.store.free();
  }
}
```

Measure: boundary copy time vs compute time in the Performance panel. If copying dominates, the API shape is wrong, not the algorithm.

### Q2. What are the trade-offs of `serde-wasm-bindgen` vs typed arrays vs JSON strings?

| Approach | Good for | Cost |
|----------|----------|------|
| `serde_wasm_bindgen::to_value` | small nested config/results | creates JS objects field by field; slow for 100k+ items |
| JSON string | interop with existing JSON APIs | encode + decode + parse on both sides; doubles memory briefly |
| typed arrays / packed columns | large numeric data | near-memcpy speed, but you design the layout |

Senior answer: use serde for **metadata** (column names, schema, settings), typed arrays for **bulk data**. Measure with realistic sizes; for 1k rows the difference rarely matters.

### Q3. How do you prevent use-after-free and double-free with handles in a React app?

- Own handles in exactly one place (a hook or a store), not in props passed everywhere.
- In React 18+ StrictMode, effects mount → unmount → mount in development, so create in the effect and free in its cleanup.
- Guard against async results arriving after dispose.

```ts
import { useEffect, useState } from "react";

export function useTickStore(ts: Float64Array, price: Float64Array) {
  const [store, setStore] = useState<TickStore | null>(null);
  useEffect(() => {
    const s = new TickStore(ts, price);
    setStore(s);
    return () => {
      setStore(null);
      s.free();
    };
  }, [ts, price]);
  return store;
}
```

wasm-bindgen's glue throws "null pointer passed to rust" if you use a freed handle, which is a useful signal in tests.

### Q4. When should computation live in Rust vs in TypeScript in the same feature?

Put in Rust: tight numeric loops over large arrays, parsing large byte buffers, index building, image kernels, deterministic algorithms you want to share with a server.

Keep in TS: DOM/UI state, formatting for display (`Intl.NumberFormat`), small data, anything that mostly calls browser APIs, chart option objects.

The boundary should sit where data is **largest and least structured** on one side (bytes/columns) and **smallest and most structured** on the other (a few hundred render-ready points).

### Q5. Debugging: a function works in `cargo test` but throws `TypeError: wasm.__wbindgen_... is not a function` in the browser.

Likely causes:

1. **Mismatched glue and `.wasm`**: the JS glue was regenerated but the browser cached the old `.wasm` (or vice versa). Fix with content-hashed filenames (file 10) and a hard reload.
2. **`init()` not awaited** when using `--target web`.
3. **Wrong target**: `--target bundler` output loaded without a bundler that understands `.wasm` imports.
4. **Version mismatch** between the `wasm-bindgen` crate in `Cargo.lock` and the `wasm-bindgen-cli` used to generate glue (wasm-pack normally handles this; manual CLI use needs exact version match).

```powershell
cargo tree -i wasm-bindgen          # which crate version is in the lockfile
wasm-bindgen --version              # must match if you run the CLI manually
```

### Q6. How do you expose an async Rust function, and what are the pitfalls?

Use `wasm-bindgen-futures`. An `async fn` exported with `#[wasm_bindgen]` returns a JS `Promise`.

```rust
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

#[wasm_bindgen]
pub async fn fetch_len(url: String) -> Result<u32, JsValue> {
    let window = web_sys::window().ok_or("no window")?;
    let resp: web_sys::Response = JsFuture::from(window.fetch_with_str(&url)).await?.into();
    let buf = JsFuture::from(resp.array_buffer()?).await?;
    Ok(js_sys::Uint8Array::new(&buf).length())
}
```

Pitfalls: `async` does **not** make CPU work non-blocking — a long synchronous loop inside still freezes the thread. Also, `&self` methods that `.await` keep the handle borrowed; calling another `&mut self` method meanwhile throws a "recursive use of an object" error. Usually it is cleaner to fetch in TS and pass bytes to a synchronous Rust function.

### Q7. How do you version and evolve a Wasm API used by several frontend teams?

- Wrap the generated bindings in a small hand-written TS facade; teams import the facade, not `pkg/`.
- Keep the facade stable; change Rust signatures behind it.
- Encode a `schema_version()` export and assert it at startup to catch stale `.wasm` deployments.
- Treat packed-array layouts (`[t,o,h,l,c]`) as a documented contract with tests on both sides.

---

## Architect

### Q1. Several apps want to reuse the same Wasm analytics module. How do you package, version and distribute it?

- Publish the wasm-pack output **plus a hand-written TS facade** as an internal npm package (`@org/analytics-wasm`).
- Use **semver on the facade API**, not on Rust internals. Packed-array layouts and units are part of the public contract.
- Export `abi_version()` from Rust and assert it in the facade at init — catches a mismatched `.wasm`/glue pair.
- Ship `--target web` output so it works in apps, workers and tests without bundler-specific plugins.
- Provide a changelog with migration notes and a deprecation window for breaking changes.

```ts
import init, { abi_version } from "./pkg/analytics.js";

const EXPECTED_ABI = 3;
export async function initAnalytics(): Promise<void> {
  await init();
  const abi = abi_version();
  if (abi !== EXPECTED_ABI) {
    throw new Error(`analytics wasm ABI ${abi}, facade expects ${EXPECTED_ABI}`);
  }
}
```

### Q2. One shared `.wasm` for every feature, or many small modules?

| Option | Pros | Cons |
|--------|------|------|
| One big module | one download, shared allocator/code, simple versioning | every app pays for every feature; one change re-deploys all |
| Module per feature | apps load only what they use; independent releases | duplicated std/allocator code per module; more versions to manage |

Typical answer: group by **domain and load moment** (e.g. `import` module loaded on upload, `analytics` module loaded with the dashboard), measure size per app, and keep shared core logic in Rust crates (compiled into each module) rather than sharing at runtime.

### Q3. Build vs buy: write your own boundary layer or use wasm-bindgen?

Use `wasm-bindgen` — it is the de facto standard for Rust↔JS, handles strings, closures, ownership and TS types, and is maintained by the community. Writing raw `extern "C"` exports with manual pointer management only makes sense for tiny modules with purely numeric APIs, or where you need a stable ABI consumed by non-JS hosts. Note the long-term direction: the WebAssembly **Component Model** (WIT interfaces) standardises cross-language interfaces, but browser support relies on tooling (e.g. `jco` transpilation) — track it, don't bet a product on it yet.

### Q4. What governance do you put around the boundary API?

- Boundary API review checklist: no per-item calls in loops, no `Vec<Object>` via serde for large data, documented units/layout, `Result` errors, explicit lifecycle (`free`/`dispose`).
- Generated `.d.ts` checked into the facade package and diffed in PRs to spot breaking changes.
- Performance budget per call (e.g. "candles query p95 under the frame budget on the reference device") enforced in CI benchmarks.

### Q5. How do you migrate an existing JS analytics library to Wasm without a big-bang rewrite?

1. Wrap the JS library behind an interface (`AnalyticsEngine`).
2. Implement a Wasm engine behind the same interface, kernel by kernel.
3. Run **shadow mode**: compute both in development/canary, compare results, log mismatches.
4. Roll out with a feature flag per kernel; keep JS as fallback (also for environments where Wasm fails to load).
5. Remove JS implementations only when parity and performance are proven — or keep them as test oracles.

### Q6. What is the cost/risk profile of adding Wasm to a product, from a platform perspective?

Costs: build toolchain (Rust + wasm-pack + wasm-opt) in CI, extra bundle weight, CSP/MIME/server config, debugging skills, async init in every consumer. Risks: browser-specific bugs (memory limits on iOS), stale cache mismatches, single owners. Mitigations: fallbacks, feature flags, contract tests, observability on init failures and memory. Present this to leadership as an explicit trade against measured user-facing wins.

---

## Production scenarios

### P1. Memory climbs because handles are never freed

**Situation:** Session-replay and RUM show tab memory growing steadily on the dashboard; some users see "Aw, Snap! Out of memory". Wasm `memory.buffer.byteLength` grows with every hover/zoom.

**First 15 minutes:** Reproduce with hover loops while logging Wasm memory size; search for `new X(` / functions returning handles in hover/zoom handlers; check whether `free()` or `dispose()` is called in all paths (including errors and component unmounts).

**Root-cause candidates:** Handles created per interaction without `free()`; `free()` skipped on exceptions; React effect cleanup missing; relying on `FinalizationRegistry`.

**Fix and prevention:** Reuse a long-lived handle and pass parameters; `try/finally` around short-lived handles; a lint rule or wrapper that makes handles disposable; a Playwright soak test asserting Wasm memory stays below a threshold after N interactions; production metric for Wasm memory size per session.

**What interviewers listen for:** Understanding that JS GC can't see Wasm heap usage, that linear memory never shrinks, and that the fix is ownership design, not more GC.

### P2. `TypeError: ... is not a function` after a deploy

**Situation:** Immediately after a release, a fraction of users get errors from the generated glue; a hard refresh fixes it.

**First 15 minutes:** Check whether the `.wasm` URL is content-hashed; inspect cache headers of the `.wasm` and glue JS on the CDN; compare build ids of the JS and `.wasm` that the failing clients loaded.

**Root-cause candidates:** Glue JS and `.wasm` from different builds (long cache on an unhashed `.wasm`); service worker serving a stale asset; partial CDN propagation.

**Fix and prevention:** Content-hash both files and reference the `.wasm` from the hashed glue; `abi_version()` check with a friendly "please reload" path; service-worker update strategy that swaps assets atomically; a post-deploy synthetic check loading the page from a clean cache.

**What interviewers listen for:** Atomic asset versioning and a detectable failure mode instead of random errors.

### P3. Timeframe switch got slower after "refactoring to serde"

**Situation:** A PR changed candle results from packed `Float64Array` to `Vec<Candle>` serialised with `serde_wasm_bindgen` "for readability". p95 interaction latency regressed sharply on large ranges.

**First 15 minutes:** Profile the interaction; look for time in serde glue and GC; compare result sizes.

**Root-cause candidates:** One JS object per candle created via field-by-field conversion; increased GC.

**Fix and prevention:** Revert to packed columns with a typed TS adapter for readability; add a CI benchmark with a budget for this query; add the boundary checklist to PR review.

**What interviewers listen for:** Recognising boundary shape as the cause, and keeping readability through adapters rather than through expensive boundaries.

### P4. Errors from Wasm appear as `[object Object]` in monitoring

**Situation:** The error tracker shows thousands of "Uncaught [object Object]" from the import feature, with no stack.

**First 15 minutes:** Find what is thrown: `Err(JsValue::from(...))` with a non-Error value, or a `JsValue` from `serde`.

**Root-cause candidates:** Throwing plain strings/objects via `JsValue` instead of `Error` instances.

**Fix and prevention:** Use `JsError::new(...)` (real `Error` with stack) or map to `js_sys::Error`; include error codes; add a test asserting `err instanceof Error`.

**What interviewers listen for:** Making errors observable and actionable, not just "returned".

### P5. Event listeners keep firing after navigation

**Situation:** After navigating away from the map view and back several times, resize handling slows and logs duplicate messages.

**First 15 minutes:** Inspect listeners in DevTools (`getEventListeners(window)` in the console); search Rust for `Closure::forget()`.

**Root-cause candidates:** `Closure` forgotten per mount, never removed.

**Fix and prevention:** Store the `Closure` in a struct that removes the listener and drops the closure in `free()`/`Drop`; register once per mount and clean up on unmount; a test that mounts/unmounts N times and checks listener count.

**What interviewers listen for:** Knowing `forget()` is an intentional leak and that closures need explicit lifecycle management.

---

## Practice exercises

1. **Error boundary.** Export `parse_bucket(spec: &str) -> Result<f64, JsError>` that accepts `"1s"`, `"5m"`, `"1h"` and returns milliseconds; anything else throws.
   *Outline:* split the trailing unit with `spec.split_at(spec.len() - 1)` after checking non-empty and ASCII; parse the number as `u32`; match unit to `1_000`, `60_000`, `3_600_000`; `Err(JsError::new(...))` otherwise. Test in TS with `assert.throws`.

2. **Handle lifecycle.** Write a TS wrapper class around a `#[wasm_bindgen]` struct that implements `[Symbol.dispose]` and throws a clear error if used after dispose.
   *Outline:* private `#handle: X | null`; `get handle()` throws `"disposed"` when null; `dispose()` calls `free()` once and sets null; `[Symbol.dispose]() { this.dispose(); }`.

3. **Batched vs chatty benchmark.** Compare 1M calls to `scale_one` vs 1 call to `scale_all` in the browser.
   *Outline:* warm up both; time 10 runs each with `performance.now()`; report median; expect batched to win by a large factor, mostly from avoided call overhead; verify outputs are identical first.

## Further reading

- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/) — "Supported Rust Types", "Exporting a struct", "Closures"
- [wasm-pack documentation](https://rustwasm.github.io/docs/wasm-pack/)
- [MDN: WebAssembly JavaScript API](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface)
- [MDN: FinalizationRegistry](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/FinalizationRegistry)
- [The Rust book](https://doc.rust-lang.org/book/)
- Repository: [JavaScript API guide](../04-javascript-api.md), [Rust to Wasm guide](../02-rust-to-wasm.md)

[← Back to the question bank index](README.md)
