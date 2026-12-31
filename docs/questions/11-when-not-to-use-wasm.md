# 11 — When NOT to Use Wasm

The most senior answer to "should we use WebAssembly here?" is often "no — and here's the measurement that shows it". Wasm helps with CPU-heavy work over large, compact data. It does not help with DOM-heavy UI, small datasets, string-heavy APIs or chatty call patterns, and it adds real team and maintenance costs. This file gives you the arguments, a decision checklist, and a list of anti-patterns with corrections — so you can recommend Wasm where it pays off and confidently decline it where it doesn't.

**Prerequisites:** [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md), [08 — Performance and benchmarking](08-performance-and-benchmarking.md) (helpful but not required).

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Is Wasm always faster than JavaScript? ⭐ Frequently asked

No. Modern JS engines JIT-compile hot code to fast machine code, especially loops over typed arrays. Wasm gives **more predictable** performance (no deoptimisation, no GC pauses for its own memory, ahead-of-time types) and can be faster for heavy numeric work, but boundary crossings, data copies, string conversions, download and compile time can erase the gain. Small or DOM-bound tasks are often slower with Wasm.

### Q2. Why doesn't Wasm help DOM-heavy UI? ⭐ Frequently asked

Wasm can't touch the DOM directly; every DOM operation goes through JS (via `web-sys` bindings that call JS glue). A UI that mostly creates elements, sets attributes and handles events gains nothing and pays extra boundary costs. The bottleneck in such UIs is usually layout, style recalculation and paint — which run in the browser engine regardless of the calling language. Fix DOM performance with fewer nodes (virtualization), batched updates and CSS containment.

### Q3. Why is small data a bad fit?

Fixed costs dominate: loading and compiling the module, copying data across, and converting results. Sorting 500 rows takes well under a millisecond in JS; the Wasm path may spend longer just marshalling. Rule of thumb: if the JS version already fits comfortably in a frame on the reference device, Wasm adds complexity without user-visible benefit.

### Q4. Why do string-heavy APIs perform poorly across the boundary?

Every string crossing converts UTF-16 ↔ UTF-8 and copies. APIs like `format_cell(value) -> String` called for every cell, or passing JSON strings back and forth, often spend more time converting than computing. Keep strings in JS (formatting with `Intl`) and pass numbers or bytes to Wasm.

### Q5. What is a "chatty" boundary?

Many small calls in a loop (`get_value(i)` for each row, `push_point(x, y)` per point). Each call has overhead, and the compiler can't optimise across the boundary. Correction: batch — pass arrays, return arrays, keep data resident in Wasm.

```ts
// Anti-pattern
for (let i = 0; i < n; i++) total += wasm.price_at(i);
// Correction
const total = wasm.sum_prices(); // data already lives in Wasm
```

### Q6. What non-performance costs does Wasm add?

A second language and toolchain (Rust, cargo, wasm-pack, wasm-opt), build time, CI complexity, async initialisation in every consumer, server configuration (MIME, CSP), harder debugging, a smaller pool of engineers who can maintain it, and bundle weight. These are justified only by meaningful user value.

---

## Mid level

### Q1. Give a decision checklist for proposing Wasm. ⭐ Frequently asked

Answer each with evidence:

1. **Is there a measured problem?** (Profile shows CPU-bound compute, not layout/paint/network.)
2. **Is the data large and compact?** (Hundreds of thousands+ numbers, bytes, pixels.)
3. **Have JS-level fixes been tried?** (Typed arrays, fewer allocations, better algorithm, worker, downsampling.)
4. **Is the boundary coarse?** (Few calls, bulk data, numeric results.)
5. **Does a prototype show end-to-end improvement** (not just kernel speed) on the reference device, with parity?
6. **Is cold-start cost acceptable** (module size, lazy loading)?
7. **Can the team maintain it?** (Owner, reviews, tests, fallback.)
8. **Is there an existing library** (JS or Wasm) that already solves it?

If 1, 5 or 7 is "no", don't adopt.

### Q2. A teammate proposes rewriting form validation in Rust/Wasm "for performance". How do you respond?

Validation runs on small inputs, is string-heavy, needs localisation and error messages displayed in the DOM, and is not a bottleneck. Wasm would add load time and complexity with zero user-visible gain. Counter-proposal: keep it in TS (or a schema library); if sharing rules with a Rust backend is the real goal, consider generating schemas (e.g. JSON Schema) consumed by both, not shipping Wasm.

### Q3. When is moving work to a Web Worker (in JS) better than Wasm on the main thread?

When the problem is **responsiveness**, not raw speed. A 300 ms JS computation in a worker keeps the UI responsive; a 100 ms Wasm computation on the main thread still freezes input for 100 ms. Often the right first step is "JS in a worker"; Wasm in the worker comes later if compute time itself matters.

### Q4. Debugging: after migrating sorting to Wasm, the grid got slower. Why?

Likely: the grid still holds rows as JS objects, so each sort copies keys into Wasm, sorts, and copies a permutation back, and then the grid re-sorts or re-renders everything; or the comparator calls back into JS for string comparison. Correct either by moving the **whole data model** into a Wasm index (grid requests pages) or reverting to JS sorting on typed arrays, which may be fast enough.

### Q5. What are typical anti-patterns and their corrections? ⭐ Frequently asked

| Anti-pattern | Correction |
|-------------|------------|
| One Wasm call per row/point | Batch: arrays in, arrays out |
| Passing JSON strings for numeric data | Typed arrays / packed columns |
| `Vec<Object>` via serde for 1M items | Columnar typed arrays + TS adapter |
| Wasm on the main thread for long work | Worker (JS or Wasm) |
| Caching `Float64Array` views of Wasm memory | Fresh views or copies |
| Creating handles per interaction without `free()` | Long-lived handles, `try/finally` |
| Formatting display strings in Rust | Return numbers; format with `Intl` in TS |
| Shipping one huge module eagerly | Lazy-load per feature; trim features |
| Benchmarking debug builds or kernels only | Release builds, end-to-end, parity first |
| "Rewrite everything in Rust" | Port only measured hot kernels |

### Q6. When might the right answer be the server, not the browser?

When data is larger than the device budget, results must be authoritative/auditable, many users need the same aggregate (compute once, cache), or low-end devices are a large share of users. Browser compute (JS or Wasm) shines for interactive exploration of a working set already on the device.

### Q7. Can you get Wasm-like benefits without Wasm?

Often: typed arrays and columnar data in JS, avoiding per-item objects, better algorithms (binary search, indexes, downsampling), workers for responsiveness, `OffscreenCanvas` for rendering, and built-in library features (ECharts sampling, AG Grid's virtualization). GPU (WebGL/WebGPU) is a better fit than Wasm for massively parallel visual work like rendering millions of points.

---

## Senior

### Q1. Present a balanced recommendation to leadership on adopting Wasm for a data product. ⭐ Frequently asked

Structure: problem and evidence (profiles, RUM by device), options considered (JS optimisations, workers, server aggregation, Wasm), prototype results (end-to-end p50/p95, cold-start cost, bundle size, parity), costs (skills, CI, maintenance, risks), recommendation scoped to specific kernels with an owner and fallback, success metrics and a review checkpoint. Explicitly list where Wasm will **not** be used.

### Q2. How do you reverse a Wasm adoption that didn't pay off?

Because you kept a JS reference and a facade, switch the facade to the JS implementation behind a flag, compare metrics, then remove the Wasm build from the pipeline. Document the learning (why it didn't pay off) in an ADR. Sunk cost is not a reason to keep complexity.

### Q3. Wasm for "security through obscurity" (hiding business logic): good idea?

No. Wasm is a documented binary format; it can be disassembled (`wasm2wat`) and decompiled. Anything shipped to the client is visible to a determined user. Keep secrets and authoritative logic on the server.

### Q4. Wasm for code sharing with a Rust backend: when is it worth it despite no performance need?

When **semantic consistency** has real value: identical validation, bucketing or pricing rules on client and server, where divergence causes incidents. The trade-off is coupling deployments and requiring Rust skills on the frontend team. If the shared logic is small, a well-specified contract with tests on both sides can be cheaper than shared code.

### Q5. How do you evaluate whether a third-party Wasm library (e.g. a codec, a SQL engine) is worth its size?

Measure compressed size and cold-start impact; check whether it can be lazy-loaded only for users who need it; compare with native browser capabilities (e.g. `ImageDecoder`, `CompressionStream`, `Intl`); check maintenance and licence; prototype the actual workflow end-to-end. Large engines (e.g. an in-browser SQL database) are justified for offline/analytical products, not for filtering a few hundred rows.

### Q6. What failure modes are unique to Wasm-based features that a JS-only feature wouldn't have?

MIME/CSP misconfigurations blocking load, glue/`.wasm` version skew, linear memory that never shrinks, unfreed handles invisible to GC, panics leaving instances unusable, SIMD/threads feature support differences, cross-origin isolation side effects, and larger cold starts. Each needs a mitigation in the design (fallbacks, monitoring, lifecycle rules).

---

## Architect

### Q1. Write the organisation's "Wasm adoption policy". What's in it?

- Wasm is allowed for measured CPU-bound kernels over large data, codecs/parsers, and shared-semantics logic.
- Proposals require: profiles, JS alternatives tried, prototype with parity and end-to-end metrics, cold-start and size impact, owner, fallback plan.
- Not allowed for: DOM-centric UI, form logic, string formatting, "rewrite for speed" without evidence, obfuscation.
- Platform-provided templates (build, CI, hosting headers, facade pattern) are mandatory.
- Annual review of each Wasm module's value vs cost.

### Q2. Build vs buy: write a custom Wasm kernel or adopt an existing solution?

Prefer existing: chart library sampling, grid virtualization, JS parsing libraries, server-side analytics engines, or established Wasm libraries (codecs, SQL engines) where size is acceptable. Build custom only when requirements are specific (domain semantics), performance-critical and stable enough to be worth owning.

### Q3. How do you prevent "résumé-driven" technology adoption while still encouraging innovation?

Time-boxed spikes with explicit success criteria, shared demos of results (including negative ones), ADRs, and a lightweight review board. Reward measured outcomes, including decisions **not** to adopt. Keep experiments behind flags and out of critical paths until proven.

### Q4. Long-term maintainability: what signals tell you a Wasm module should be retired?

The JS alternative now meets the budget (engines and devices improve), the owning team has no Rust expertise left, the module causes recurring incidents, the feature's usage is low, or a platform capability (WebGPU, native browser APIs, server-side aggregation) now solves it better. Retire through the facade with a flag and parity checks.

### Q5. Cost/risk comparison: Wasm in browser vs scaling the backend.

Browser Wasm shifts compute cost to user devices (free for you, variable for them; battery and low-end devices suffer) and reduces server load and data transfer. Backend scaling costs infrastructure but gives consistency, central control and observability. Model both: expected users × operations × device distribution vs server cost per query; include engineering and operational cost. Often the hybrid (server pre-aggregation + client interaction) wins.

### Q6. Migration strategy when a Wasm-heavy architecture must support a new platform (e.g. an embedded webview with restrictions).

Inventory required features (SIMD, threads, memory limits, CSP); provide capability detection and tiered fallbacks (JS path, server path); keep the facade API identical across tiers; test on the new platform in CI/device lab; document unsupported features per platform.

---

## Production scenarios

### P1. Wasm-powered feature is slower for most users than the old JS version

**Situation:** After launching a Wasm rewrite of a filter panel, RUM shows worse INP for the majority of users, whose datasets are small; only a few large accounts improved.

**First 15 minutes:** Segment metrics by dataset size; measure cold-start (module load) on first use of the panel; check whether the Wasm path is used for all sizes.

**Root-cause candidates:** Fixed costs (load, compile, copies) dominate small datasets; eager loading on page start.

**Fix and prevention:** Size-based routing — JS for small data, Wasm for large — behind the same facade; lazy-load the module only when needed; include dataset-size segmentation in launch criteria.

**What interviewers listen for:** Segmenting by data size and choosing the implementation per workload rather than all-or-nothing.

### P2. The only Rust engineer left the team

**Situation:** A critical Wasm module needs a bug fix; nobody on the team knows Rust well; the fix is blocked.

**First 15 minutes:** Assess severity; check whether the JS reference/fallback can be enabled via flag as a mitigation; find Rust expertise elsewhere in the organisation.

**Root-cause candidates:** Single point of knowledge; no platform ownership; insufficient documentation.

**Fix and prevention:** Enable the fallback; fix with help from a platform team; then establish shared ownership, documentation, pairing rotations, and re-evaluate whether the module still justifies Rust.

**What interviewers listen for:** Mitigation via existing fallback, and treating bus factor as an architectural risk.

### P3. Safari-only crash in a Wasm feature with no JS fallback

**Situation:** iOS Safari users hit a crash/reload loop in a Wasm-based image editor; other browsers are fine.

**First 15 minutes:** Reproduce on a device; check memory high-water mark and feature usage (SIMD, threads, large allocations); disable the feature for affected user agents via flag if severe.

**Root-cause candidates:** Memory limits on iOS; a feature not supported in that Safari version; large initial memory.

**Fix and prevention:** Reduce peak memory (tile processing), capability detection with fallback, real-device testing in release checks; question whether the feature needed Wasm at that size at all (e.g. `canvas` filters or WebGL may suffice).

**What interviewers listen for:** Fallback-first thinking and challenging the original technology choice where appropriate.

### P4. Bundle size budget breached by a "small" Wasm addition

**Situation:** A team added a Wasm-based date utility to save a few milliseconds; the initial bundle grew notably and LCP regressed.

**First 15 minutes:** Check bundle analysis; confirm the module is loaded eagerly; measure the time it saves.

**Root-cause candidates:** Eager loading of a non-critical module; heavy dependencies (time zone data, formatting).

**Fix and prevention:** Remove it and use `Intl.DateTimeFormat`/existing JS; enforce bundle budgets including `.wasm`; require evidence for Wasm proposals.

**What interviewers listen for:** Willingness to remove Wasm, and using platform-native APIs.

### P5. Memory keeps climbing because wasm-bindgen handles are never freed

**Situation:** A dashboard migrated to Wasm leaks memory in long sessions; the old JS version (GC-managed) did not.

**First 15 minutes:** Track `wasm.memory.buffer.byteLength` over time; search for handle creation in render paths; check `free()` coverage.

**Root-cause candidates:** Manual memory lifecycle not followed; developers unaware that GC doesn't manage Wasm heap.

**Fix and prevention:** Long-lived handles, disposable wrappers, lint rules, soak tests; team training on Wasm lifecycle — a cost that should have been in the original adoption decision.

**What interviewers listen for:** Recognising lifecycle management as a hidden cost of Wasm adoption.

---

## Practice exercises

1. **Decision memo.** For three features — (a) CSV import of 2M rows, (b) a settings form, (c) a 50-point bar chart — write a one-paragraph recommendation (JS, JS + worker, Wasm + worker, or server).
   *Outline:* (a) Wasm or JS streaming parser in a worker, decided by benchmark; typed columns; (b) plain TS, no worker; (c) plain TS + SVG chart (Recharts fine). Each with the evidence you'd collect.

2. **Anti-pattern refactor.** Given `for (const row of rows) cells.push(wasm.format_price(row.price))`, refactor it.
   *Outline:* format in TS with a cached `Intl.NumberFormat`; only visible rows; if a computation is needed, pass a `Float64Array` once and return a `Float64Array`.

3. **Size-based routing.** Implement a facade `aggregate(data)` that uses JS below a threshold and Wasm above it, with the threshold found by benchmark.
   *Outline:* benchmark both at sizes 1k…2M; pick the crossover; lazy-load Wasm on first large request; parity tests for both paths; log which path ran.

## Further reading

- [MDN: WebAssembly concepts](https://developer.mozilla.org/en-US/docs/WebAssembly/Concepts)
- [MDN: Web Workers API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API)
- [MDN: Intl](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl)
- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- [The Rust book](https://doc.rust-lang.org/book/)
- [TanStack Table](https://tanstack.com/table/latest), [AG Grid](https://www.ag-grid.com/), [ECharts](https://echarts.apache.org/), [uPlot](https://github.com/leeoniya/uPlot), [Recharts](https://recharts.org/)
- Repository: [project-based senior interview](../08-project-based-senior-interview.md), [frontend-analytics demo](../../demos/frontend-analytics/README.md)

[← Back to the question bank index](README.md)
