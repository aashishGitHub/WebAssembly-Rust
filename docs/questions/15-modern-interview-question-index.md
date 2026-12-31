# 15 — Modern Interview Question Index (Frontend + Rust/Wasm, Beginner → Architect)

A master list of modern interview questions for senior, staff, and architect frontend roles with a WebAssembly + Rust and data-heavy UI focus. Every question has a short, accurate answer you can expand on in an interview.

**How to use:** Cover the answer, say yours out loud, then check. Start with ⭐ (most frequently asked) questions. Tags: **[B]** Beginner · **[M]** Mid · **[S]** Senior · **[A]** Architect.

← Back to the [questions index](./README.md) · Deep dives: [12 — Incident playbook](./12-production-incident-playbook.md) · [13 — System design](./13-frontend-system-design-architect.md) · [14 — Staff prep](./14-staff-engineer-preparation.md) · [Project-based senior interview](../08-project-based-senior-interview.md) · UI-layer deep dives: [UI questions](../ui-questions/README.md)

---

## 1. JavaScript runtime and event loop

1. ⭐ [B] **What is the event loop?** The browser runs one task at a time from task queues on a thread. After each task it drains the microtask queue, then may render. This is why long synchronous work blocks input and paint.
2. ⭐ [M] **Microtasks vs macrotasks: order?** After the current task, *all* microtasks (promise reactions, `queueMicrotask`) run before the next task (`setTimeout`, message events) and before rendering. Microtasks that keep scheduling more can starve rendering.
3. [M] **Where does `requestAnimationFrame` fit?** rAF callbacks run just before the browser paints a frame. Use them for visual updates and coalescing high-frequency data into one render per frame.
4. [M] **Why doesn't `setTimeout(fn, 0)` run immediately?** It queues a task that runs after the current task and its microtasks. Nested timers are also clamped to a minimum delay.
5. [S] **How do you yield to the main thread?** Split work into chunks and yield between them (`await scheduler.yield()` where supported, otherwise `setTimeout`/`MessageChannel`), so input and paint can happen between chunks.
6. [M] **What is a long task?** Any main-thread task longer than 50 ms. The part above 50 ms is "blocking time", which delays interactions.
7. [S] **Is `async/await` parallelism?** No. It's cooperative concurrency on the same thread. CPU-heavy work inside an async function still blocks; you need a worker for parallelism.
8. [M] **What does structured clone do?** It deep-copies supported values (objects, arrays, typed arrays, Maps, Dates…) between contexts like workers. Functions and DOM nodes throw `DataCloneError`.
9. [S] **How does garbage collection interact with typed arrays and Wasm?** The JS GC manages `ArrayBuffer` objects, but Wasm linear memory is a single buffer whose contents Rust manages. Rust allocations are invisible to the JS GC, so leaks there need Rust-side fixes or `.free()`.

## 2. Browser rendering pipeline

10. ⭐ [B] **Describe the rendering pipeline.** Parse HTML/CSS → style → layout → paint → composite. JS can trigger any stage again, and later stages are cheaper to re-run.
11. ⭐ [M] **What is layout thrashing / forced reflow?** Interleaving DOM writes with layout reads (`offsetWidth`, `getBoundingClientRect`) forces synchronous layout repeatedly. Batch reads, then writes.
12. [M] **Which CSS properties animate cheaply?** `transform` and `opacity` can usually be handled by the compositor without layout or paint.
13. [M] **What does `content-visibility: auto` do?** It skips rendering work for off-screen content until it's near the viewport. It's a cheap win for long, non-virtualized pages.
14. [S] **Why is a canvas with high DPR expensive?** Its backing store is width × height × DPR² × 4 bytes and fill cost scales with pixels. Cap DPR for very large canvases.
15. [S] **What is `OffscreenCanvas`?** A canvas you can render from a worker, which moves drawing work off the main thread. It's transferred with `transferControlToOffscreen()`.
16. [M] **Why are 100k DOM nodes slow?** Style, layout, and memory costs scale with node count. Virtualization renders only the visible rows and columns.

## 3. Core Web Vitals (LCP, INP, CLS)

17. ⭐ [B] **What are the Core Web Vitals?** LCP (loading), INP (responsiveness), CLS (visual stability). "Good" thresholds at p75 are LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1.
18. ⭐ [M] **What does INP measure?** The latency of interactions (click, tap, key) from input until the next paint, summarized over the page's lifetime so that one value represents almost all interactions.
19. ⭐ [S] **What are INP's sub-parts?** Input delay (main thread busy), processing duration (handlers), and presentation delay (render/paint). Each has different fixes.
20. [M] **Why did INP replace FID?** FID measured only the input delay of the *first* interaction. INP covers all interactions and the full time to the next paint.
21. [M] **Common LCP fixes?** Fast server response, preload the hero resource, avoid lazy-loading the LCP image, reduce render-blocking CSS/JS, and use a CDN.
22. [M] **Common CLS fixes?** Reserve space (width/height or `aspect-ratio`), avoid inserting content above existing content, and use `font-display` plus metric-matched fallbacks.
23. ⭐ [S] **Lab vs field data?** Lab (Lighthouse, DevTools) is reproducible but synthetic. Field (RUM, CrUX) is what users experience. Decisions should be validated with field p75 by device class.
24. [S] **How do you attribute INP in production?** Use the `web-vitals` attribution build or Event Timing plus Long Animation Frames (LoAF) to capture the target element, the scripts responsible, and the sub-part timings.
25. [A] **How would you set org-wide performance budgets?** Per-route INP/LCP/CLS SLOs at p75, bundle and Wasm size budgets in CI, regression alerts from RUM, and an error-budget policy agreed with product.

## 4. Web Workers, SharedArrayBuffer, Atomics

26. ⭐ [B] **What is a Web Worker?** A separate thread with its own event loop and global scope, with no DOM access, that communicates through `postMessage`.
27. ⭐ [M] **Transfer vs clone?** Cloning copies the data. Transferring moves ownership of an `ArrayBuffer` (zero-copy), and the sender's buffer becomes detached (length 0).
28. ⭐ [S] **Does Wasm replace workers?** No. Wasm runs wherever you call it, including the main thread. The worker is what keeps the main thread free; Wasm may make the kernel faster.
29. [M] **What is SharedArrayBuffer?** Memory shared between agents (main thread and workers) without copying. It needs cross-origin isolation in browsers.
30. ⭐ [S] **What headers enable cross-origin isolation?** `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`). Check with `self.crossOriginIsolated`.
31. [S] **What are Atomics for?** Race-free reads and writes and wait/notify on shared memory. `Atomics.wait` isn't allowed on the main thread in browsers, so use `waitAsync` there.
32. [M] **Dedicated vs Shared Worker vs Service Worker?** A dedicated worker belongs to one page. A shared worker is shared by same-origin pages. A service worker is a network proxy for offline and caching, not for compute.
33. [S] **How do you avoid worker message storms?** Use request IDs, latest-wins cancellation, batching, and one message per frame for UI updates, plus backpressure from consumer to producer.
34. [S] **How do you supervise workers?** Use timeouts per request, `onerror`/`onmessageerror` handlers, restart on failure, fail pending promises, and report to error tracking.
35. [A] **Worker pool sizing?** Base it on `navigator.hardwareConcurrency` minus headroom for the main thread and browser. Measure, because memory per worker (with its own Wasm instance) adds up, especially on mobile.

## 5. WebAssembly core

36. ⭐ [B] **What is WebAssembly?** A portable, sandboxed, low-level binary format that languages like Rust, C/C++, and others compile to. It runs alongside JS at near-native speed for suitable workloads.
37. ⭐ [B] **Module vs instance?** A `Module` is compiled, stateless code that can be shared and cached. An `Instance` is a module plus its imports, memory, tables, and globals: a running copy.
38. ⭐ [M] **What is linear memory?** A contiguous, resizable byte array (`WebAssembly.Memory`) that Wasm code reads and writes. JS sees it as an `ArrayBuffer`. It's little-endian.
39. ⭐ [M] **What happens to JS views when memory grows?** For non-shared memory, the old `ArrayBuffer` is detached and existing typed-array views become length 0. Re-create views after any call that might allocate.
40. [M] **Can Wasm memory shrink?** No. It can only grow (in 64 KiB pages). Freed Rust memory is reused by the allocator but not returned to the browser.
41. [M] **What is a Table?** A resizable array of references (for example `funcref`, `externref`) used for indirect calls (`call_indirect`), function pointers, and dynamic linking.
42. [M] **What is validation?** Before execution, the engine type-checks the whole module (stack machine types, indices, control flow). Invalid modules throw `CompileError`, which is part of Wasm's safety story.
43. ⭐ [M] **Why prefer `instantiateStreaming`?** It compiles while bytes download, which is the most efficient path. It requires the `application/wasm` MIME type.
44. [M] **Imports and exports?** A module declares what it needs (functions, memory, tables, globals) as imports and exposes functions and memory as exports. A missing or mismatched import throws `LinkError`.
45. [S] **What does Wasm have no direct access to?** The DOM and Web APIs. Everything goes through imported JS functions (or the glue `wasm-bindgen` generates).
46. [S] **What is WASI?** The WebAssembly System Interface: a standard capability-based API for non-browser hosts (files, clocks, sockets). WASI 0.2 is built on the component model. Wasm outside the browser is common: Shopify runs untrusted partner code in Wasm on its servers, and Cloudflare Workers run Wasm at the edge.
47. [A] **What is the component model?** A layer above core Wasm that defines interfaces in WIT and rich types (strings, records, variants) with a canonical ABI, so components in different languages can compose. It's mainly used outside browsers today; in browsers, tools transpile components to JS glue.
48. [S] **What are Wasm threads?** Shared memory (`SharedArrayBuffer`-backed) plus atomic instructions, with Web Workers as the threads. It requires cross-origin isolation, and Rust needs special build settings (for example rayon through `wasm-bindgen-rayon`).
49. [S] **What is Wasm SIMD?** Fixed 128-bit vector instructions (`v128`) for data-parallel kernels. In Rust, enable `+simd128` and use `core::arch::wasm32`, or rely on auto-vectorization. Feature-detect and ship a fallback build.
50. [A] **What is Wasm GC?** Engine-managed structs and arrays so GC languages (Kotlin, Dart, Java via compilers) don't ship their own collector. Rust doesn't need it because it manages linear memory itself.
51. [S] **What is the exception-handling proposal?** Native try/catch/throw in Wasm, which replaces costly JS-based emulation for C++ exceptions and similar. Rust panics normally compile to `abort`/`unreachable` in the browser.
52. [A] **What is memory64?** 64-bit memory indices that allow more than 4 GiB of linear memory. Engine support and performance trade-offs vary, so check webassembly.org/features before depending on it.
53. [M] **Other shipped proposals worth naming?** Bulk memory, reference types, multi-value, non-trapping float-to-int, sign extension, tail calls, and relaxed SIMD. Support varies by engine; feature-detect at runtime.
54. ⭐ [S] **Is Wasm always faster than JS?** No. JITs are very good, boundary crossings and data copies cost time, and startup includes download and compile. Wasm wins on predictable, CPU-heavy numeric loops; measure end to end.
55. [S] **How is Wasm sandboxed?** Memory-safe access to its own linear memory only (bounds checked), structured control flow, and no ambient authority; it can only call its imports. It still runs under the page's same-origin and permission rules.
56. [M] **How do you feature-detect Wasm features?** Validate tiny test modules (`WebAssembly.validate`) or use a library like `wasm-feature-detect`, then load the matching build.
57. [S] **How do you debug Wasm?** Keep the name section for readable stacks. Use DWARF debug info with Chrome's DWARF DevTools extension for source-level stepping. In Rust, add `console_error_panic_hook` for panic messages.

## 6. Rust fundamentals

58. ⭐ [B] **What is ownership?** Each value has exactly one owner, and the value is dropped when its owner goes out of scope. This gives deterministic cleanup without a GC.
59. ⭐ [B] **Borrowing rules?** At any time you can have either many shared `&T` references or one mutable `&mut T` reference, and references can't outlive the data. The compiler enforces this.
60. ⭐ [M] **What are lifetimes?** Annotations that describe how long references are valid relative to each other. They're mostly inferred, and explicit when a function returns a reference tied to an input.
61. [M] **`String` vs `&str`?** `String` is an owned, growable, heap UTF-8 buffer. `&str` is a borrowed view of UTF-8 bytes. Accept `&str` in APIs for flexibility.
62. [M] **`Vec<T>` vs `&[T]`?** `Vec` owns a growable buffer. A slice borrows a contiguous view. Wasm APIs commonly take `&[f64]` to read JS-provided data.
63. ⭐ [M] **Traits vs interfaces?** Traits define shared behavior and can have default methods, and you can implement them for types you don't own (within coherence rules). They enable both static (generics) and dynamic (`dyn Trait`) dispatch.
64. [M] **Generics and monomorphization?** Generic code is copied and specialized for each concrete type: fast, but it can increase binary size, which matters for `.wasm` size.
65. ⭐ [M] **How does Rust handle errors?** `Result<T, E>` for recoverable errors with the `?` operator, and `panic!` for bugs. In Wasm, return `Result<_, JsError>` at the boundary instead of panicking.
66. [M] **`Option` vs null?** `Option<T>` makes absence explicit and checked by the compiler. There are no null-pointer surprises in safe Rust.
67. [S] **What does `unsafe` allow?** Dereferencing raw pointers, calling unsafe functions or FFI, accessing mutable statics, and implementing unsafe traits. You must uphold the invariants yourself; keep it small and documented.
68. ⭐ [S] **What are `Send` and `Sync`?** `Send`: safe to move to another thread. `Sync`: safe to share `&T` across threads. `JsValue` is neither, so JS objects stay on their own thread.
69. [S] **`Rc` vs `Arc`, `RefCell` vs `Mutex`?** `Rc`/`RefCell` are single-threaded shared ownership and runtime-checked borrowing. `Arc`/`Mutex` are their thread-safe versions with atomic or locking costs.
70. [S] **How does async work in Rust?** Futures are lazy state machines driven by an executor. In the browser, `wasm-bindgen-futures` bridges futures and JS promises on the JS event loop.
71. [M] **What does `#[derive(Clone, Copy, Debug)]` do?** Generates trait impls. `Copy` is for cheap bitwise copies (no heap ownership). `Debug` adds formatting code, which affects Wasm size.
72. [S] **Why can floating-point results differ between implementations?** Float addition isn't associative, so changing summation order (SIMD, chunking, parallelism) changes results. Define a numeric contract and tolerance.
73. [S] **What is a zero-cost abstraction?** High-level constructs (iterators, generics) compile to code as efficient as hand-written loops, so you don't pay for what you don't use.
74. [M] **How do you shrink a Rust `.wasm`?** `opt-level = "s"`/`"z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `wasm-opt`, avoid heavy crates and `format!`-heavy code, and analyze with `twiggy`.

## 7. wasm-bindgen, wasm-pack, js-sys, web-sys

75. ⭐ [M] **What does `wasm-bindgen` do?** It generates JS/TS glue so Rust and JS can exchange rich types (strings, classes, closures, JS objects), not just numbers.
76. [M] **What is `wasm-pack`?** A build tool that compiles the crate to Wasm, runs `wasm-bindgen`, and produces an npm-ready package for targets like `bundler`, `web`, and `nodejs`.
77. [M] **`js-sys` vs `web-sys`?** `js-sys` binds ECMAScript built-ins (Array, Date, Promise). `web-sys` binds Web APIs (DOM, fetch, canvas) and is feature-gated to limit size.
78. ⭐ [S] **Why does a bindgen class have `.free()`?** The Rust object lives in linear memory and the JS GC doesn't know about it. `.free()` drops it deterministically. Weak-ref/FinalizationRegistry support is a safety net, not a guarantee.
79. [S] **What does passing a `String` across the boundary cost?** UTF-16 JS strings are encoded to UTF-8 and copied into linear memory (and decoded on return). Avoid it in hot loops.
80. ⭐ [S] **How do you pass large numeric arrays efficiently?** Pass `&[f64]` (copied in) or write into a Rust-owned buffer through a JS view over `memory.buffer` (zero-copy), and return a pointer and length or a typed array view. Copy out if the data must outlive the next call.
81. [M] **What is `JsValue`?** An opaque handle to a JS value held in a glue-side table. Converting it into Rust types costs time, so use typed arrays for bulk data.
82. [S] **`serde-wasm-bindgen` vs JSON strings?** `serde-wasm-bindgen` converts directly between Rust and JS values (no JSON text). For large data, typed arrays beat both.
83. [S] **What's the risk with `Closure::forget`?** It intentionally leaks the closure so JS can call it forever. That's fine for one-time setup but leaks memory if done per event or render.
84. [M] **How do you surface panic messages?** Call `console_error_panic_hook::set_once()` at startup. Otherwise you only see `RuntimeError: unreachable`.
85. [S] **How do you test Rust/Wasm in a browser?** `wasm-bindgen-test` with `wasm-pack test --headless --chrome` (or Firefox), plus plain `cargo test` for the pure core logic.
86. [A] **How do you design a stable Wasm API for many consumers?** Keep a pure Rust core, a thin bindings layer, and a TS facade. Use typed arrays and versioned config schemas, version the worker protocol, and never expose glue internals.

## 8. React performance

87. ⭐ [M] **When do `useMemo`/`useCallback`/`memo` help?** When they prevent expensive recomputation or re-renders of memoized children with stable props. Otherwise they add overhead and complexity.
88. ⭐ [S] **What does concurrent rendering give you?** Rendering can be interrupted and prioritized: urgent updates (typing) can preempt non-urgent ones (big list update).
89. ⭐ [S] **`useTransition` vs `useDeferredValue`?** `useTransition` marks a state update as non-urgent and gives `isPending`. `useDeferredValue` lets you render a lagging copy of a value. Neither makes a synchronous long task (like a big Wasm call) interruptible.
90. [M] **How do you find unnecessary re-renders?** React DevTools Profiler ("why did this render"), then fix state placement, split contexts, or memoize.
91. ⭐ [M] **Why virtualize lists and grids?** Render only visible items (TanStack Virtual, AG Grid), so DOM size and render cost stay constant regardless of data size.
92. [S] **Why keep high-frequency data out of React state?** Each `setState` schedules reconciliation. For streaming charts, keep data in refs or a worker and update the canvas imperatively once per frame.
93. [M] **Keys in lists?** Stable, unique keys let React preserve identity. Index keys break state and animations on reorder.
94. [S] **Context performance pitfalls?** Any change to a context value re-renders all consumers. Split contexts, memoize values, or use a selector-based store.
95. [A] **What does the React Compiler change?** It automatically memoizes components and values based on static analysis, reducing manual `useMemo`/`useCallback`. Architecture (state placement, virtualization) still matters.

## 9. Data visualization at scale

96. ⭐ [M] **SVG vs Canvas vs WebGL?** SVG suits fewer elements and accessibility. Canvas suits tens of thousands of marks. WebGL suits hundreds of thousands or more. ECharts notes that SVG can use less memory on mobile for modest charts.
97. ⭐ [S] **How do you plot 10M points?** Don't send 10M points to the renderer. Downsample to about pixel width (min/max per pixel column, or LTTB) in a worker or Wasm, and re-query on zoom.
98. [S] **M4 vs LTTB downsampling?** M4 keeps min, max, first, and last per pixel column, which preserves visual extremes exactly. LTTB picks visually representative points but can miss spikes. Choose based on whether outliers matter.
99. [M] **ECharts vs uPlot vs Recharts?** ECharts is broad, with canvas/SVG and large-data modes. uPlot is tiny and very fast for time series. Recharts is SVG React components with the best developer experience for moderate data.
100. [S] **How do you do hit-testing on canvas?** Use a spatial index (grid, KD-tree, quadtree) or nearest-x binary search for time series, or GPU color picking for WebGL.
101. [S] **How do you keep a live chart smooth?** Ring buffer in a worker, coalesce to one update per rAF, decimate, and update the chart imperatively, not through React state per tick.
102. [M] **How do you make charts accessible?** Data-table alternative, text summary, keyboard focus on points with descriptions, no color-only encoding, and rate-limited live regions.
103. [S] **Why bin geospatial points?** 500k raw points overlap and overload rendering. Grid or hex binning per zoom level gives meaningful density and bounded draw counts.
104. [A] **Server aggregation vs client Wasm for charts?** The server handles raw data that's too large, shared across users, or needs authority. Client Wasm handles fast local re-bucketing, privacy, and offline. Hybrid is common.

## 10. Tables and grids at scale

105. ⭐ [M] **TanStack Table vs AG Grid?** TanStack is headless (you own markup, styles, and accessibility) and works with TanStack Virtual. AG Grid is a full component with built-in virtualization and enterprise features.
106. ⭐ [S] **How do you sort or filter 1M rows on the client?** Columnar data in a worker (optionally Wasm). Return a `Uint32Array` permutation or index list (transferred), and render only visible rows.
107. [S] **Why use index arrays instead of re-ordering row objects?** No data copying, cheap to transfer, composes sort and filter, and keeps a stable identity for edits.
108. [M] **Fixed vs dynamic row heights?** Fixed heights make scroll math O(1) and avoid measurement. Dynamic heights need measurement and caching, so they're more complex and more prone to layout thrash.
109. ⭐ [S] **ARIA grid basics?** `role="grid"`, one tab stop with a roving `tabindex`, arrow/Home/End/PageUp/PageDown navigation, and `aria-rowcount`/`aria-rowindex` for virtualized rows. Use the table pattern when cells aren't interactive.
110. [S] **Client vs server row model?** The client model works while data fits comfortably in device memory. Beyond that, use a server-side model with paging, sorting, and aggregation.
111. [M] **How do you avoid scroll jank in grids?** Cheap, memoized cell renderers, no layout reads during scroll, fixed sizes where possible, and overscan tuned to the device.
112. [A] **Canvas-rendered grid: when?** Only when DOM limits are proven (huge column counts or high update rates). You then own text rendering, selection, and a full accessibility layer, which is a large cost.

## 11. TypeScript

113. ⭐ [B] **`interface` vs `type`?** Both describe shapes. Interfaces can be merged by declaration and extended. Types support unions, mapped types, and conditional types.
114. [M] **What is a discriminated union?** A union with a common literal field (`kind`) so `switch` narrowing is exhaustive. It's ideal for worker message protocols.
115. [M] **`unknown` vs `any`?** `unknown` forces narrowing before use. `any` disables checking. Use `unknown` for `postMessage` payloads and parse or validate them.
116. [S] **How do you enforce exhaustiveness?** Assign the narrowed value to `never` in the default branch so a new union member causes a compile error.
117. [M] **Generics with constraints?** `function f<T extends { id: string }>(x: T)` keeps the specific type while requiring the shape you need.
118. [S] **Branded types?** `type RowId = number & { __brand: 'RowId' }` prevents mixing up numeric IDs (row index vs row id), which matters with index arrays.
119. [S] **Do TS types exist at runtime?** No. Validate untrusted data (network, worker messages, files) with runtime schemas.
120. [A] **How do you type a Wasm SDK for many teams?** Generate `.d.ts` from `wasm-bindgen`, wrap it in a hand-written stable facade, and version the public types with API-extractor-style reports reviewed in CI.

## 12. Testing

121. ⭐ [M] **Testing pyramid for a Wasm frontend?** Many Rust unit and property tests, boundary tests in a headless browser, a few E2E tests across browsers, plus performance and accessibility checks.
122. [S] **How do you test JS vs Wasm parity?** Golden datasets and property-based random inputs run through both engines, compared with a documented tolerance, plus shadow mode in production.
123. [S] **How do you test performance in CI?** Trace scripted interactions with CPU throttling, assert budgets (no long tasks over X, size budgets), and treat RUM as the final judge.
124. [M] **What is fuzzing and where does it fit?** Feeding random or mutated inputs to find crashes. It's essential for parsers (CSV, binary protocols) written in Rust (`cargo-fuzz`).
125. [M] **How do you test accessibility?** Automated checks (axe) catch some issues. Manual keyboard and screen-reader testing is still needed, especially for grids and charts.
126. [S] **How do you test memory leaks?** Soak tests that repeat an interaction many times while tracking heap and `memory.buffer.byteLength`, failing above a ceiling.

## 13. Security

127. ⭐ [M] **What CSP does Wasm need?** `script-src` must allow `'wasm-unsafe-eval'` to compile Wasm. It's narrower than `'unsafe-eval'`, which also allows JS `eval`.
128. ⭐ [M] **How do you prevent XSS?** Encode output for its context, avoid `innerHTML`/`dangerouslySetInnerHTML` (or sanitize), use Trusted Types, and use a strict CSP with nonces or hashes.
129. ⭐ [S] **Does the Wasm sandbox protect against XSS?** No. Wasm can't touch the DOM directly, but any data it returns that JS inserts as HTML can still inject script.
130. [S] **Supply-chain controls?** Lockfiles, `npm ci`/`--locked`, `cargo audit`/`cargo deny`, minimal dependencies, SBOMs, provenance and attestation, SRI for third-party scripts, and least-privilege CI tokens.
131. [M] **What is CSV/formula injection?** Exported cells starting with `=`, `+`, `-`, or `@` can execute as formulas in spreadsheet apps. Prefix or escape them on export.
132. [S] **Why does cross-origin isolation matter for security?** It mitigates Spectre-style side channels, which is why browsers require it for SharedArrayBuffer and high-resolution timers.
133. [M] **Where should authorization happen?** On the server. The client can hide UI, but must never be trusted to filter data the user isn't allowed to see.

## 14. Networking and caching

134. ⭐ [M] **How should you cache hashed assets vs HTML?** Hashed assets: `Cache-Control: public, max-age=31536000, immutable`. HTML: `no-cache` (revalidate) so new deploys are picked up.
135. ⭐ [S] **Why must `.wasm` and its JS glue be versioned together?** wasm-bindgen glue and binary are a matched pair. Mixing versions causes `LinkError` or wrong behavior, so content-hash both.
136. [M] **gzip vs Brotli for Wasm?** Both work well on Wasm. Brotli is usually smaller. Make sure the CDN actually compresses `application/wasm`.
137. [M] **What does a service worker add?** A programmable network proxy for offline, precaching, and custom caching strategies. It also adds lifecycle complexity (waiting workers, stale caches).
138. [S] **Why can a rollback fail with service workers?** Clients controlled by the old SW keep serving precached assets until the new SW activates. Plan `skipWaiting`, update prompts, and kill switches.
139. [M] **ETag / `If-None-Match`?** Conditional requests let the server answer `304 Not Modified` and avoid re-downloading unchanged resources.
140. [S] **HTTP/2 and HTTP/3: what changes for frontends?** Multiplexing makes many small requests cheaper (less need to bundle everything into one file). HTTP/3 over QUIC reduces head-of-line blocking on lossy networks.
141. [S] **Best formats for large data to the browser?** Binary columnar formats (Arrow IPC, custom typed-array layouts) avoid JSON parsing costs and map directly to typed arrays and Wasm memory.

## 15. Accessibility

142. ⭐ [B] **What is semantic HTML and why does it matter?** Native elements (`button`, `table`, `label`) come with roles, keyboard behaviour, and accessible names. ARIA should fill gaps, not replace them.
143. ⭐ [M] **How do you make a canvas chart accessible?** Provide an equivalent data table or summary, keyboard focus for data points with descriptions, and labelled controls, since canvas pixels have no semantics.
144. [M] **What is a roving `tabindex`?** Only one item in a composite widget has `tabindex="0"` and the rest have `-1`. Arrow keys move focus, so Tab enters and leaves the widget in one step.
145. [S] **How do you announce live data accessibly?** `aria-live="polite"` regions with throttled, meaningful summaries, never every update.
146. [M] **Color and motion considerations?** Don't encode meaning by color alone, meet contrast ratios, and respect `prefers-reduced-motion`.
147. [S] **Virtualization pitfalls for screen readers?** Off-screen rows don't exist in the DOM, so provide `aria-rowcount`/`aria-rowindex` and make sure keyboard navigation scrolls and focuses the right row.

## 16. System design

148. ⭐ [S] **What framework do you use for frontend system design?** Requirements → architecture → data model → API → performance → reliability → security → accessibility → observability → rollout.
149. ⭐ [S] **When would you choose Rust/Wasm over JS in a design?** When a profiled CPU-bound kernel dominates, you need shared native/server code or determinism, and the team can own Rust. Always keep a fallback.
150. ⭐ [S] **Design a dashboard for 1M ticks/minute: key ideas?** Binary WebSocket into a worker, ring buffers, OHLC and pixel decimation in Wasm, one frame per rAF to canvas charts, sequence numbers for gap recovery.
151. [S] **Design log search-as-you-type: key ideas?** Index in a worker, latest-wins queries, return id arrays, virtualized results, and render text safely.
152. [A] **Design a shared Wasm SDK for 10 teams: key ideas?** Pure core, thin bindings, TS facade, semver with numeric contracts, release channels, consumer contract tests, size and perf budgets, kill switch.
153. [A] **Offline-first analytics PWA: key ideas?** Precached shell including the `.wasm`, IndexedDB/OPFS store, idempotent outbox sync, conflict policy, and SW update strategy.
154. [S] **How do you handle backpressure in the UI pipeline?** Bound the queues, coalesce to latest state, drop intermediate frames, and signal producers to slow down or switch to aggregated feeds.
155. [A] **How do you decide between client and server computation?** Data size versus device memory, privacy, latency per interaction, shared caching benefits, cost, and device variability at p75.

## 17. Behavioral and leadership

156. ⭐ [S] **Tell me about a performance win you led.** Use STAR with field metrics (p75 INP by device), the decision process (alternatives), the rollout (flags, shadow), and lasting guardrails.
157. ⭐ [S] **Tell me about a time you were wrong.** Own it quickly, show the data, explain the correction, and describe the process change that prevents a repeat.
158. ⭐ [A] **How do you influence without authority?** Align with others' goals, prototype with evidence, write RFCs, include skeptics' concerns, and make the right path the easy path.
159. [S] **How do you handle disagreement with a peer?** Understand their constraints, find shared criteria, propose a reversible experiment, then disagree and commit with the decision recorded.
160. [A] **How do you lead a cross-team migration?** Measure, define exit criteria, use a strangler facade, shadow mode, flagged ramps, a kill switch, and delete the old path when metrics hold.
161. [S] **How do you mentor?** Pair, then delegate ownership. Write down the rules (boundary, memory, testing), rotate reviewers, and measure what others ship independently.
162. [A] **How do you run an incident?** Assign an incident commander and roles, mitigate first, give regular updates (known, doing, next update), and hold a blameless postmortem with owned action items.
163. [A] **How do you justify adopting Rust to leadership?** Evidence of user impact, total cost of ownership (skills, hiring, CI), risk mitigations (fallback, small surface), and success metrics with a review point.
164. [S] **What questions do you ask an interviewer?** Ask about scope, decision-making (RFC/ADR), how performance is measured and owned, incident culture, and what success in the role looks like.

---

## Most-asked shortlist (⭐ quick drill)

Event loop · microtasks · Core Web Vitals · INP sub-parts · lab vs field · workers · transfer vs clone · Wasm vs workers · COOP/COEP · module vs instance · linear memory and detachment · `instantiateStreaming` · "is Wasm always faster?" · ownership/borrowing · lifetimes · traits · `Result` · `Send`/`Sync` · wasm-bindgen · `.free()` · large array passing · memoization · concurrent rendering · `useTransition` · virtualization · SVG vs Canvas vs WebGL · 10M points · TanStack vs AG Grid · client-side sort of 1M rows · ARIA grid · CSP for Wasm · XSS · caching headers · glue/binary versioning · accessible charts · design framework · when to use Wasm · tick dashboard · behavioral STAR stories.

## Sources

- https://developer.mozilla.org/en-US/docs/WebAssembly
- https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts
- https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory
- https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
- https://webassembly.org/features/
- https://rustwasm.github.io/docs/book/
- https://rustwasm.github.io/docs/book/reference/code-size.html
- https://rustwasm.github.io/docs/wasm-bindgen/
- https://web.dev/articles/vitals
- https://web.dev/articles/inp
- https://web.dev/articles/optimize-long-tasks
- https://web.dev/articles/off-main-thread
- https://web.dev/articles/coop-coep
- https://web.dev/articles/webassembly-threads
- https://developer.chrome.com/blog/wasm-debugging-2020
- https://react.dev/reference/react/useTransition
- https://tanstack.com/virtual/latest/docs/introduction
- https://www.ag-grid.com/javascript-data-grid/dom-virtualisation/
- https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/
- https://github.com/leeoniya/uPlot
- https://recharts.github.io/en-US/guide/performance/
- https://www.w3.org/WAI/ARIA/apg/patterns/grid/
- https://www.frontendinterviewhandbook.com/front-end-system-design
- https://staffeng.com/guides/staff-archetypes/
- https://www.figma.com/blog/webassembly-cut-figmas-load-time-by-3x/
- https://web.dev/articles/ps-on-the-web
- https://shopify.engineering/shopify-webassembly
- https://blog.cloudflare.com/webassembly-on-cloudflare-workers/
