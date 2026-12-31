# 08 — Performance and Benchmarking

"Rust is fast" is not a performance strategy. Senior frontend engineers are expected to **prove** a speed-up with honest measurements: same inputs, same outputs, warm and cold paths separated, medians and tail percentiles reported, and the whole user interaction measured — not just the inner loop. This file covers cold vs warm costs, parity-first benchmarking, statistics, DevTools profiling, Cargo release profiles, `wasm-opt`, SIMD, bundle size and allocation-free hot loops.

**Prerequisites:** [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md), [03 — Memory and data layout](03-memory-and-data-layout.md); basic use of the browser DevTools Performance panel.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. What is the difference between cold and warm performance for Wasm? ⭐ Frequently asked

- **Cold**: first use — download the `.wasm`, compile it, instantiate it, run any init (allocations, tables), then the first call (caches cold).
- **Warm**: subsequent calls on an already-instantiated module with data loaded.

Users feel both: cold affects time-to-interactive of a feature; warm affects every interaction. Report them separately — a kernel that is fast when warm can still make a page slower overall if the module is large and only used once.

### Q2. Why must you check output parity before comparing speed? ⭐ Frequently asked

A faster implementation that returns different results is not faster — it is wrong. Bugs like skipping work (empty input due to a detached view), different NaN handling, or fewer buckets can make code look fast. Always assert JS and Wasm outputs are equal (or within a documented tolerance) on the same fixtures **before** timing.

```ts
function assertParity(a: Float64Array, b: Float64Array, eps = 0) {
  if (a.length !== b.length) throw new Error(`length ${a.length} vs ${b.length}`);
  for (let i = 0; i < a.length; i++) {
    const same = Object.is(a[i], b[i]) || Math.abs(a[i] - b[i]) <= eps;
    if (!same) throw new Error(`mismatch at ${i}: ${a[i]} vs ${b[i]}`);
  }
}
```

### Q3. How do you time a function correctly in the browser?

Use `performance.now()` (high resolution, monotonic), warm up first, run multiple iterations, and report the **median** (and percentiles), not the single best or the mean.

```ts
export function bench(fn: () => void, runs = 30, warmup = 5): { median: number; p95: number } {
  for (let i = 0; i < warmup; i++) fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const pick = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
  return { median: pick(0.5), p95: pick(0.95) };
}
```

Browsers may coarsen timer resolution (more so without cross-origin isolation), so time enough work per run.

### Q4. Why the median and percentiles instead of the average?

Timing distributions are skewed: GC pauses, JIT tier-ups, background tabs and CPU frequency changes create outliers. The mean is pulled by outliers; the median shows the typical case; p95/p99 show what unlucky users experience. Interviewers like hearing "median and p95, over N runs, on a throttled CPU profile".

### Q5. What does a release profile in `Cargo.toml` control? ⭐ Frequently asked

```toml
[profile.release]
opt-level = "s"       # optimise for size; "z" = smaller still; 3 = max speed
lto = true            # link-time optimisation across crates
codegen-units = 1     # better optimisation, slower compile
panic = "abort"       # no unwinding machinery -> smaller binary
strip = true          # strip symbols (wasm-opt/wasm-bindgen also remove most)
```

For frontend Wasm, size matters (download + compile time), so `"s"` or `"z"` is a common default; benchmark `3` for hot kernels — sometimes it is meaningfully faster, sometimes only bigger. Never benchmark debug builds.

### Q6. What is `wasm-opt`?

A Binaryen tool that optimises an existing `.wasm` (dead code elimination, inlining, size reductions). `wasm-pack` runs it automatically in release mode when available. You can run it manually:

```powershell
wasm-opt -Oz -o pkg\app_bg.opt.wasm pkg\app_bg.wasm
```

`-O3` targets speed, `-Oz`/`-Os` target size. Always re-run parity tests on the optimised output.

---

## Mid level

### Q1. How do you profile Wasm in Chrome DevTools?

Record in the Performance panel; Wasm functions appear in the flame chart (with names if the module retains a name section — keep `debug = true` or avoid stripping names for profiling builds). Look at: long tasks, time in Wasm vs glue vs GC vs rendering. Use `performance.mark`/`measure` around phases so they appear in the timeline.

```ts
performance.mark("agg-start");
const out = store.candles(60_000);
performance.mark("agg-end");
performance.measure("aggregate", "agg-start", "agg-end");
```

```powershell
# Optimised build that keeps debug info/function names for readable profiles
wasm-pack build --target web --profiling
```

### Q2. How do you avoid allocations in a hot loop?

Allocations (`Vec::new` + push, `String` formatting, `collect`) inside loops cost time and may trigger `memory.grow`. Reuse buffers stored in the handle, preallocate, and write into slices.

```rust
pub struct Agg {
    sums: Vec<f64>,
    counts: Vec<u32>,
}

impl Agg {
    pub fn run(&mut self, keys: &[u32], vals: &[f64], n_keys: usize) {
        self.sums.clear();
        self.sums.resize(n_keys, 0.0);   // reuses capacity
        self.counts.clear();
        self.counts.resize(n_keys, 0);
        for (&k, &v) in keys.iter().zip(vals) {
            let k = k as usize;
            if k < n_keys {
                self.sums[k] += v;
                self.counts[k] += 1;
            }
        }
    }
}
```

### Q3. What is SIMD in Wasm and how do you enable it?

Wasm `simd128` adds 128-bit vector operations (e.g. 2×`f64`, 4×`f32`, 16×`u8` per instruction). It is supported in all major current browsers. Enable at compile time:

```toml
# .cargo/config.toml
[target.wasm32-unknown-unknown]
rustflags = ["-C", "target-feature=+simd128"]
```

With the feature on, LLVM **auto-vectorises** suitable loops (simple, branch-free, over slices). For guaranteed vector code use `core::arch::wasm32` intrinsics:

```rust
#[cfg(target_feature = "simd128")]
pub fn sum_f32(xs: &[f32]) -> f32 {
    use core::arch::wasm32::*;
    let mut acc = f32x4_splat(0.0);
    let chunks = xs.chunks_exact(4);
    let rem = chunks.remainder();
    for c in chunks {
        acc = f32x4_add(acc, f32x4(c[0], c[1], c[2], c[3]));
    }
    let lanes = f32x4_extract_lane::<0>(acc)
        + f32x4_extract_lane::<1>(acc)
        + f32x4_extract_lane::<2>(acc)
        + f32x4_extract_lane::<3>(acc);
    lanes + rem.iter().sum::<f32>()
}
```

Note: vector sums change the addition order, so float results can differ slightly from the scalar version — set a tolerance in parity tests. A module compiled with SIMD fails to **validate** in engines without SIMD support, so ship a fallback build if you must support such engines (feature-detect with a tiny SIMD test module, e.g. via the `wasm-feature-detect` package).

### Q4. How do you measure and reduce `.wasm` size?

```powershell
cargo install twiggy
twiggy top -n 20 pkg\app_bg.wasm        # biggest functions/data
twiggy dominators pkg\app_bg.wasm       # what keeps code alive
```

Common wins: `opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, removing `format!`-heavy error paths, avoiding generic bloat, trimming crate features, dropping `serde_json` for simple formats. Also measure the **compressed** size (Brotli/gzip) because that is what users download.

### Q5. Benchmark design: how do you compare JS and Wasm fairly?

- Same input data (shared seeded fixtures), same output shape.
- Include the costs the user pays: boundary copies, result conversion, not just the inner kernel.
- Warm both (JIT for JS, instance for Wasm); report cold separately.
- Multiple sizes (1k, 100k, 2M): crossovers are common — JS often wins small.
- Same thread (both in a worker or both on main).
- Throttled CPU profile plus a real low-end device.

### Q6. Debugging: the Wasm version is slower than JS. What do you check? ⭐ Frequently asked

1. Debug build shipped by mistake (`wasm-pack build --dev`, or a CI override of the profile) — check artefact size and build logs.
2. Per-item boundary calls (chatty API).
3. Data copied in on every call instead of held in a handle.
4. Strings crossing the boundary.
5. Allocation in the loop; `memory.grow` churn.
6. `f64` → JS object conversions via serde.
7. The JS baseline is simply good — JITs are excellent at typed-array loops. That is a valid outcome.

### Q7. How do you measure the whole interaction, not just compute?

Measure from user input to next paint: `performance.mark` at the event handler, and a mark in `requestAnimationFrame` after the chart/grid update; or rely on the **Event Timing API**/INP in RUM. A 10× faster kernel can still yield no visible gain if rendering dominates.

```ts
button.addEventListener("click", () => {
  const t0 = performance.now();
  updateChart();
  requestAnimationFrame(() => {
    // runs before the next paint; a nested rAF or setTimeout approximates "after paint"
    setTimeout(() => console.log("click->paint ~", performance.now() - t0, "ms"), 0);
  });
});
```

---

## Senior

### Q1. A PR claims "Wasm aggregation is 8× faster". How do you review the claim? ⭐ Frequently asked

Ask for: parity evidence on shared fixtures; build profile used; data sizes; warm vs cold; whether boundary copies and result conversion are included; median/p95 with run counts; device/CPU throttling; and the end-to-end interaction metric. Re-run the benchmark yourself. Common outcomes: inner loop 8× faster, end-to-end 1.3× faster because rendering dominates — still possibly worth it, but the claim must match the measurement.

### Q2. `opt-level = 3` vs `"s"` vs `"z"`: how do you choose?

Measure all three on: compressed size, compile/instantiate time on a low-end device, and warm kernel time. Often `"s"` is close to `3` in speed and notably smaller. For a module used once per session (import), prefer size; for a module used on every interaction with heavy kernels, speed may win. You can also split: a small always-loaded module and a lazily loaded heavy-kernel module built with different settings (separate crates/profiles).

### Q3. What are the risks of enabling LTO and `codegen-units = 1`?

Benefits: smaller, often faster code. Risks: much longer build times (CI cost, developer feedback loops), occasionally different inlining that changes performance distribution (some functions slower), and rare toolchain bugs. Mitigate: use them only in release CI builds, keep a benchmark suite with p95 budgets, and bisect profile changes when regressions appear.

### Q4. How do you design a benchmark suite that runs in CI without flakiness?

- Run in a headless browser on a dedicated/consistent runner; pin browser version.
- Use **relative** comparisons (Wasm vs JS baseline in the same run) and operation counts, not absolute milliseconds.
- Many iterations, median, discard warmup; fail only on large regressions (e.g. beyond a noise threshold determined from historical variance).
- Track trends over time (store results as artefacts) rather than single-run gates.
- Keep size budgets (deterministic) as hard gates; time budgets as soft gates with alerts.

### Q5. When does SIMD not help?

When the work is memory-bound (simply reading huge arrays), branchy (per-element conditionals that don't vectorise well), dominated by boundary copies or rendering, or when data layout is row-based (gathers). Also: `f64` gets only 2 lanes per 128-bit vector. Measure; keep a scalar fallback for parity and older engines.

### Q6. How do you set and enforce a performance budget for a Wasm feature?

Define budgets in user terms: e.g. "timeframe switch p75 INP within the 'good' threshold on the reference device", "analytics module compressed size ≤ N KB", "cold feature-ready ≤ M ms on a throttled profile". Enforce: size budget in CI (hard), synthetic interaction benchmarks (soft), RUM dashboards with alerts by device class. Review budgets in design reviews for new features.

### Q7. Explain the cold-start pipeline and how to shorten it.

Download → compile → instantiate → init. Shorten with: smaller modules (size opts, feature trimming, code splitting into lazily loaded modules), `WebAssembly.instantiateStreaming` (compile while downloading), HTTP caching with hashed filenames (browsers may cache compiled code for repeat visits), preloading (`<link rel="modulepreload">` for glue, `fetch` priority hints) when the feature is likely needed, and deferring heavy init until first use.

---

## Architect

### Q1. Define an organisation-wide performance budget framework that includes Wasm.

- Budgets per page/feature: JS + Wasm compressed bytes, cold feature-ready time, interaction latency (INP) at p75 on reference devices, memory peak.
- Owners per budget; budgets checked in CI (size) and RUM (latency, memory).
- Exceptions require an ADR with measured user value.
- Wasm counts toward the same byte budget as JS — compile cost per byte differs, but users still download it.

### Q2. Build vs buy for performance monitoring of Wasm features.

Use the existing RUM/APM vendor or open-source stack for Web Vitals and custom marks; add Wasm-specific custom metrics (init time, module size, memory high-water mark, kernel durations). Building a custom pipeline is rarely justified; the cost is in **instrumentation discipline**, not tooling.

### Q3. How do you decide whether a performance problem warrants Wasm at all?

Decision flow: measure → identify the dominant cost → try algorithmic and data-shape fixes in JS (typed arrays, fewer allocations, workers, downsampling) → only if CPU-bound kernel time on large data remains dominant, prototype Wasm with parity tests → adopt only if end-to-end improvement clears a threshold that justifies the maintenance cost.

### Q4. How do you manage toolchain upgrades (Rust, wasm-bindgen, wasm-opt, browsers) without performance regressions?

Pin versions; upgrade on a schedule in a dedicated PR; run parity and benchmark suites comparing before/after artefacts; review size diff; canary-release with RUM comparison; keep the ability to roll back the artefact independently of app code.

### Q5. Shared performance lab: what would you build for multiple teams?

A small set of reference devices (or device-cloud profiles), a harness that loads any app's benchmark page with fixtures, collects medians/percentiles/size, and posts results to PRs; standard synthetic datasets (seeded) at multiple scales; and a dashboard of trends. This makes performance claims comparable across teams.

### Q6. How do you communicate performance trade-offs to non-engineering stakeholders?

Translate to user outcomes and risk: "switching timeframe goes from a noticeable freeze to instant for large accounts; cost is a larger first load of the analytics view for all users and a new skill requirement in the team". Show distributions (p50/p95) by device class, not best-case demos.

---

## Production scenarios

### P1. p99 latency regression after enabling LTO and SIMD

**Situation:** Median latency of a chart interaction improved after a build-config PR, but p99 regressed and complaints rose from users on older laptops.

**First 15 minutes:** Segment RUM by device/browser; compare module size and init time before/after; check whether feature detection failures cause fallback or double loading; review the build-config diff.

**Root-cause candidates:** Larger module from inlining → slower cold compile on weak CPUs; SIMD build not supported in an embedded webview → fallback path with extra fetch; changed inlining making one rarely-hit path slower.

**Fix and prevention:** Separate cold/warm metrics; consider `opt-level = "s"` with SIMD; ensure only one variant loads; p95/p99 gates in benchmarks; canary releases compared by percentile, not mean.

**What interviewers listen for:** Distribution thinking, segmentation, and understanding cold compile costs.

### P2. Benchmark says faster, users say slower

**Situation:** The Wasm migration showed 5× faster aggregation in benchmarks, but support tickets say "the new dashboard feels slower to open".

**First 15 minutes:** Measure cold start: download/compile/instantiate time of the new module; check whether the module is loaded eagerly on every page.

**Root-cause candidates:** Large eagerly loaded module; init doing heavy work upfront; no caching (unhashed URL with `no-cache`).

**Fix and prevention:** Lazy-load the module when the feature is opened; streaming instantiation; long-lived caching with hashed names; track "feature-ready" time in RUM.

**What interviewers listen for:** Recognising warm-only benchmarks as incomplete.

### P3. Debug build accidentally deployed

**Situation:** After a CI change, the analytics feature is many times slower and the `.wasm` is several times larger.

**First 15 minutes:** Check artefact size against the previous release; inspect CI build command and profile; check for `debug` assertions or names in the binary (`twiggy`).

**Root-cause candidates:** `wasm-pack build --dev` or missing `--release`; profile override in a CI env var.

**Fix and prevention:** Size budget gate that fails builds; assert build profile in artefact metadata (export a `build_info()` string); smoke benchmark post-build.

**What interviewers listen for:** Cheap, deterministic guards (size gates) that catch whole classes of mistakes.

### P4. GC pauses spike during streaming updates

**Situation:** A telemetry dashboard stutters every few seconds; the profile shows major GC events.

**First 15 minutes:** Allocation profiling in DevTools; look for per-update arrays of objects, `Array.from` conversions, and new typed arrays per frame.

**Root-cause candidates:** Adapter creating new objects per point per update; Wasm returning new `Vec` copies every frame.

**Fix and prevention:** Reuse typed arrays; update only changed buckets; throttle to frame rate; an allocation budget check in a performance test.

**What interviewers listen for:** Allocation awareness on both JS and Wasm sides.

### P5. Performance differs wildly between Chrome and Firefox

**Situation:** A kernel is fast in Chrome but much slower in Firefox (or vice versa).

**First 15 minutes:** Reproduce with the same fixture; profile in both; check whether the hot path is in Wasm or in glue/JS adapters; check SIMD availability and timer precision differences.

**Root-cause candidates:** Different JIT behaviour on the JS adapter; different engine optimisations for specific Wasm instructions; a JS fallback path taken in one browser.

**Fix and prevention:** Include multiple browsers in the benchmark harness; keep adapters simple and typed-array based; report per-browser budgets.

**What interviewers listen for:** Cross-engine testing as standard practice, no single-browser conclusions.

---

## Practice exercises

1. **Honest benchmark harness.** Build a page that benchmarks JS and Wasm LTTB on 10k, 200k and 2M points, reporting median and p95, after asserting parity.
   *Outline:* seeded random walk fixtures; parity check first (indices identical); warmup 5 runs; 30 measured runs; include boundary copies; print a table; run with 4× CPU throttling.

2. **Profile comparison.** Build the same crate with `opt-level` 3, `"s"`, `"z"`; record raw and Brotli size and a kernel's median time.
   *Outline:* three profiles via `[profile.release-s]`-style custom profiles inheriting `release`; `twiggy top` for each; compress with a Brotli tool; tabulate; recommend based on usage frequency.

3. **Allocation hunt.** Take a function that returns `Vec<f64>` per call at 60 Hz and refactor it to reuse an internal buffer exposed via a fresh view.
   *Outline:* store `out: Vec<f64>` in the struct; `clear()` + push; expose `out_ptr/out_len`; JS builds a view right before use and copies only if retained; verify Wasm memory stays flat in a soak test.

## Further reading

- [MDN: Performance API](https://developer.mozilla.org/en-US/docs/Web/API/Performance_API)
- [MDN: WebAssembly.instantiateStreaming()](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface/instantiateStreaming_static)
- [Rust and WebAssembly book — Shrinking .wasm size](https://rustwasm.github.io/docs/book/reference/code-size.html)
- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- [The Cargo book — Profiles](https://doc.rust-lang.org/cargo/reference/profiles.html)
- [Rust `core::arch::wasm32` (SIMD intrinsics)](https://doc.rust-lang.org/core/arch/wasm32/index.html)
- [The Rust book](https://doc.rust-lang.org/book/)
- Repository: [SIMD and advanced](../06-simd-and-advanced.md), [learning-image demo](../../demos/learning-image/README.md)

[← Back to the question bank index](README.md)
