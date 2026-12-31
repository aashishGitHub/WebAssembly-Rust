# 12 — Production Incident Playbook: Rust/Wasm + Workers + Charts/Grids

Realistic production scenarios for a deployed data-heavy frontend: a React shell, Rust compiled to WebAssembly through `wasm-bindgen`, Web Workers for compute, and canvas/DOM charts plus virtualized grids. Each scenario follows the same structure so you can practise answering "tell me about a time production broke" and "walk me through how you'd debug X" questions.

**How to use:** Read the Situation, cover the rest, and say your first 15 minutes out loud. Then compare your answer with the Diagnosis path and the "What interviewers listen for" notes. Tags: **[Beginner] [Mid] [Senior] [Architect]**.

← Back to the [questions index](./README.md) · Related: [project-based senior interview](../08-project-based-senior-interview.md), [learning-image demo](../../demos/learning-image/README.md), [clinical-ops demo](../../demos/clinical-ops/README.md), [frontend-analytics demo](../../demos/frontend-analytics/)

---

## Shared on-call toolkit (referenced by every scenario)

| Need | Tool / check |
|---|---|
| Is it real, and how big? | RUM dashboards (INP, LCP, CLS, long tasks, custom `wasm_init_ms` / `kernel_ms` marks), error tracker grouped by release, CDN logs |
| What changed? | Deploy log, feature-flag audit log, CDN config history, dependency lockfile diff (`Cargo.lock`, `package-lock.json`) |
| Main-thread health | Chrome DevTools → Performance panel (long tasks show red corners), Interactions track, Long Animation Frames (LoAF) entries in RUM |
| Memory | DevTools → Memory → heap snapshots (look for `WebAssembly.Memory` and detached `ArrayBuffer`s), `performance.measureUserAgentSpecificMemory()` (needs cross-origin isolation) |
| Network / headers | DevTools → Network → response headers on the `.wasm` (`content-type`, `content-encoding`, `cache-control`), `curl -I` |
| Wasm debugging | Name section kept in the build so stacks show function names; DWARF debug info + the Chrome C/C++ DevTools Support (DWARF) extension for source-level stepping |

```ts
// Minimal instrumentation that most scenarios below rely on.
performance.mark('wasm-init-start');
const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), imports);
performance.mark('wasm-init-end');
performance.measure('wasm_init', 'wasm-init-start', 'wasm-init-end');

new PerformanceObserver((list) => {
  for (const e of list.getEntries()) rum.send({ type: e.entryType, name: e.name, dur: e.duration });
}).observe({ type: 'measure', buffered: true });
```

```shell
# Header check that solves a surprising number of incidents
curl -sI https://cdn.example.com/assets/analytics_bg.3f9a1c.wasm | grep -iE 'content-type|content-encoding|cache-control|cross-origin'
```

---

## Scenario 1 — `.wasm` served with the wrong MIME type after a CDN migration [Beginner]

- **Severity:** SEV-2 (feature down for all users; app shell still loads).
- **Situation:** After moving static assets to a new CDN bucket, the analytics panel shows "Engine failed to load". The error tracker shows `TypeError: Failed to execute 'compile' on 'WebAssembly': Incorrect response MIME type. Expected 'application/wasm'.`
- **First 15 minutes:** Confirm the spike lines up with the CDN cutover. Post in the incident channel. If CDN config can't be fixed quickly, roll back the asset origin or enable the JS fallback flag.
- **Diagnosis path:** DevTools → Network → select the `.wasm` → Headers. Run `curl -sI <wasm-url>` and check `content-type`. `instantiateStreaming` needs `application/wasm`. The older `fetch → arrayBuffer → instantiate` path does not check it, which is why some older code paths still "work".
- **Root-cause candidates:** Bucket object metadata defaulted to `application/octet-stream`. An upload script didn't map the `.wasm` extension. A proxy rewrote headers.
- **Fix:** Set `Content-Type: application/wasm` in the CDN/bucket rules and purge the cache. As a defensive measure, add a loader fallback:

```ts
async function loadWasm(url: string, imports: WebAssembly.Imports) {
  try {
    return await WebAssembly.instantiateStreaming(fetch(url), imports);
  } catch (e) {
    // Fallback when MIME type is wrong; slower (no streaming compile) but works.
    const bytes = await (await fetch(url)).arrayBuffer();
    return WebAssembly.instantiate(bytes, imports);
  }
}
```

- **Prevention:** Add a post-deploy smoke test that runs `curl -I` on every `.wasm` and asserts the content type. Keep CDN config in IaC. Send a synthetic RUM probe from a real browser.
- **Communication:** "Analytics engine failing to load for all users since the CDN cutover. Cause identified (wrong content-type). Fix rolling out; ETA after cache purge. Next update when the purge completes."
- **What interviewers listen for:** You know *why* streaming compile is strict, you treat the fallback as a guardrail and not the fix, and you tie the incident to the change (the CDN cutover).

## Scenario 2 — JS glue and `.wasm` version skew after deploy [Mid]

- **Severity:** SEV-2.
- **Situation:** Minutes after a release, some users get `LinkError: WebAssembly.instantiate(): Import #7 module="wbg" function="__wbg_new_abc123" function import requires a callable`. Others are fine.
- **First 15 minutes:** Check whether the errors only affect sessions that started before the deploy. Look at the cache headers on the `.wasm`. Consider a rollback; it won't fix clients that already cached the mismatched files.
- **Diagnosis path:** Compare the requested URLs. Is the `.wasm` filename content-hashed? Is the JS glue hashed? `wasm-bindgen` glue and its `_bg.wasm` are a matched pair; import names change between builds.
- **Root-cause candidates:** The `.wasm` was served from a stable, unhashed URL with a long `max-age`. A service worker precache served an old `.wasm` with new JS. A CDN purge reached only some edges.
- **Fix:** Content-hash both artifacts, or import the wasm through the bundler so the hash flows automatically. Serve HTML with `Cache-Control: no-cache` and hashed assets with `immutable`:

```http
# index.html
Cache-Control: no-cache
# /assets/analytics_bg.3f9a1c.wasm
Cache-Control: public, max-age=31536000, immutable
Content-Type: application/wasm
```

- **Prevention:** Add a CI check that fails if any emitted `.wasm` lacks a hash. Keep the service worker precache manifest generated from build output. Catch `LinkError` in the loader and force one hard reload, guarded against loops.
- **Communication:** Explain clearly that users who reload are fine, and say what you're doing for users still on old tabs.
- **What interviewers listen for:** You understand that glue and binary form one versioned unit, and you know the caching layers (browser, SW, CDN).

## Scenario 3 — Detached `ArrayBuffer` view after memory growth [Mid]

- **Severity:** SEV-3 (wrong or empty charts for some datasets).
- **Situation:** Large CSV imports render an empty chart. No exception appears. Small files work.
- **First 15 minutes:** Reproduce with a large file. Add a temporary log of `view.byteLength` before rendering.
- **Diagnosis path:** JS keeps a `Float64Array` view over `memory.buffer`, then calls into Wasm, which allocates and grows linear memory. Growth replaces the old `ArrayBuffer`, so old views become **detached** and report `byteLength === 0`. In DevTools, break before render and inspect `view.buffer === memory.buffer` (false means stale).
- **Root-cause candidates:** A view cached across a Wasm call. A view created before a `Vec` reallocation. The same symptom happens after you transfer an `ArrayBuffer` to a worker: the sender's copy is detached.
- **Fix:** Re-create views right after every call that might allocate, or copy out immediately:

```ts
const ptr = engine.series_ptr();
const len = engine.series_len();
// Create the view *after* the call, use it, and don't keep it.
const series = new Float64Array(wasm.memory.buffer, ptr, len).slice(); // slice = copy if it must outlive the next call
```

- **Prevention:** Code review rule: "never store a view over `memory.buffer` in state." Write a unit test that forces growth (allocate a large `Vec`) and asserts that the output is non-empty.
- **Communication:** Internal only unless customers report it. Note which data was affected (display only, no data loss).
- **What interviewers listen for:** You can explain memory growth, detachment, and when a view is safe versus when you need a copy.

## Scenario 4 — Memory leak from unfreed `wasm-bindgen` objects [Mid]

- **Severity:** SEV-3 that becomes SEV-2 (tabs crash after long sessions).
- **Situation:** Ops users keep the dashboard open all shift. After a few hours the tab slows and then crashes. RUM shows memory climbing steadily.
- **First 15 minutes:** Check whether crashes correlate with session length. Ask support for a HAR or memory screenshot. Look for a recent change to the filter/refresh loop.
- **Diagnosis path:** Take three heap snapshots (start, after N refreshes, after N more) and compare them. Watch `wasm.memory.buffer.byteLength` over time. Look for exported Rust structs created per refresh (`new Aggregator()`) and never `.free()`d. Look for `Closure::forget()` or closures stored but never dropped.
- **Root-cause candidates:** Missing `.free()` on exported structs. `Closure::forget` used for event callbacks. A `Vec` cache in Rust that only grows. Linear memory **never shrinks**, so peak usage persists even after Rust frees memory.
- **Fix:**

```ts
const agg = new Aggregator(config);
try {
  return agg.run(input);
} finally {
  agg.free(); // deterministic release of the Rust-side allocation
}
// Or build with wasm-bindgen weak-ref support so a FinalizationRegistry frees
// as a safety net; GC timing is not guaranteed, so keep explicit free().
```

```rust
// Bound caches on the Rust side.
if self.cache.len() > MAX_ENTRIES { self.cache.clear(); }
```

- **Prevention:** Add a soak test (Playwright loop of 500 refreshes, assert memory under a ceiling). Add a RUM gauge for `memory.buffer.byteLength`. Add a lint/review rule that every `new` on a bindgen class has a matching `free` or `using`-style disposal.
- **Communication:** Interim guidance ("reload once per shift"), honestly labelled as a workaround.
- **What interviewers listen for:** You know that the Wasm heap is invisible to the JS GC, and you know the difference between "freed in Rust" and "returned to the OS".

## Scenario 5 — iOS Safari tab reloads with "A problem repeatedly occurred" [Senior]

- **Severity:** SEV-2 for mobile users.
- **Situation:** iPad users opening a 1M-row report see the page reload repeatedly. Desktop is fine. There are no JS errors because the process is killed.
- **First 15 minutes:** Segment RUM by UA. Look for missing "session end" beacons (a sign of crashes). Turn on a flag that caps the client dataset on mobile.
- **Diagnosis path:** Use the Safari Web Inspector timeline on a real device. Add up memory: raw file `ArrayBuffer` + a copy in Wasm memory + parsed columns + a JS object copy for the grid + canvas backing stores. Several full copies of a large dataset can exceed per-tab limits on mobile.
- **Root-cause candidates:** Duplicate copies across the boundary. A large `maximum` memory or eager `memory.grow`. Canvas sized at `devicePixelRatio` 3 on large surfaces. Many chart instances.
- **Fix:** Stream the parse in chunks. Keep data columnar in Wasm and hand the grid only the visible window. Release the raw file buffer after parsing. Cap DPR for huge canvases. Downsample on the server for mobile.
- **Prevention:** Set a memory budget per device class. Run a real-device test in CI (device cloud). Add a RUM crash proxy metric (pagehide without a clean exit beacon).
- **Communication:** Tell product the mobile limit clearly and recommend the mitigated experience.
- **What interviewers listen for:** You count the copies, know that mobile limits differ, and use server-side aggregation as a valid architecture choice.

## Scenario 6 — CSP blocks Wasm compilation after a security hardening [Mid]

- **Severity:** SEV-2.
- **Situation:** The security team tightened CSP. Now Chrome logs `Refused to compile or instantiate WebAssembly module because 'wasm-unsafe-eval' is not an allowed source of script`.
- **First 15 minutes:** Confirm the CSP header diff. Agree with security on a fast, minimal change. Don't propose `'unsafe-eval'`.
- **Diagnosis path:** DevTools Console shows the CSP violation. Check `report-uri`/`report-to` reports. Inspect the response `Content-Security-Policy` on the HTML **and** on the worker script (workers have their own policy when served separately).
- **Root-cause candidates:** `script-src` without `'wasm-unsafe-eval'`. The policy was applied to the worker response. Older engines needed `'unsafe-eval'` for Wasm.
- **Fix:**

```http
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; object-src 'none'; base-uri 'none'
```

- **Prevention:** Add an E2E test running under the production CSP. Use a CSP report-only rollout before enforcing. Have a shared policy owner.
- **Communication:** Security and product together: "Wasm needs a narrow permission that does not allow JS `eval`."
- **What interviewers listen for:** You know that `'wasm-unsafe-eval'` is narrower than `'unsafe-eval'`, and you work *with* security instead of reverting.

## Scenario 7 — INP regression after moving filtering "to Wasm" [Senior]

- **Severity:** SEV-3 (Core Web Vitals regression; SEO and UX risk).
- **Situation:** The p75 INP of the filter interaction went from good to poor after a release that "made filtering 4× faster with Rust".
- **First 15 minutes:** Confirm through RUM attribution which interaction regressed. Check whether the release is behind a flag; if so, ramp it down.
- **Diagnosis path:** Record the interaction in the Performance panel. You'll see one long task: input handler → synchronous Wasm call (fast) → **copying results into JS objects** → React re-rendering a large non-virtualized list. INP has three parts: input delay, processing time, and presentation delay. The Wasm kernel being faster doesn't help if the same task still does boundary copies and rendering.
- **Root-cause candidates:** Compute still on the main thread. `serde-wasm-bindgen` creating 100k JS objects. Virtualization disabled by the new component. No yielding.
- **Fix:** Run the kernel in a worker. Return a typed array of row indices (transferable). Render only the visible window. Mark the result update as a transition so typing stays responsive:

```ts
const [isPending, startTransition] = useTransition();
worker.onmessage = (e: MessageEvent<{ idx: Uint32Array }>) =>
  startTransition(() => setVisibleIdx(e.data.idx));
```

- **Prevention:** Add a CI performance test on the filter interaction (Playwright + trace, assert no long task over budget). Gate rollout on RUM INP by cohort.
- **Communication:** Be honest: "The kernel is faster; the end-to-end interaction got slower. Here's the fix."
- **What interviewers listen for:** You avoid saying "Wasm is faster, so it's fine". You know that a worker keeps the main thread free and Wasm alone doesn't. You know about INP sub-parts.

## Scenario 8 — Parity mismatch after a Rust toolchain upgrade [Senior]

- **Severity:** SEV-2 when financial or clinical numbers are wrong.
- **Situation:** After bumping the Rust toolchain and dependencies, the shadow-mode comparator reports that 0.3% of aggregates differ from the JS reference by tiny amounts. A customer also reports a totals mismatch against their export.
- **First 15 minutes:** Freeze further rollout. Flip the flag back to the previous engine version (kill switch). Collect mismatching inputs from shadow logs.
- **Diagnosis path:** Diff `Cargo.lock`. Re-run the failing inputs against both builds in a Node harness. Check for summation order changes (parallel or chunked reductions), `f32` vs `f64`, NaN/`-0.0` handling, `sort_unstable` vs stable sort on ties, rounding mode in formatting, and iteration over unordered maps.
- **Root-cause candidates:** A dependency changed its reduction strategy. SIMD or chunking reorders float additions (floating-point addition is not associative). Tie ordering changed.
- **Fix:** Define the numeric contract (for example, compensated or Kahan summation, `f64`, explicit tie-break keys, round-half-even at presentation). Pin versions. Add golden tests.

```rust
pub fn kahan_sum(xs: &[f64]) -> f64 {
    let (mut sum, mut c) = (0.0_f64, 0.0_f64);
    for &x in xs { let y = x - c; let t = sum + y; c = (t - sum) - y; sum = t; }
    sum
}
```

- **Prevention:** Keep a golden dataset corpus in CI. Run property tests (proptest) comparing against the reference. Use tolerance rules written into the spec. Keep shadow mode running in production after every toolchain bump.
- **Communication:** For regulated or financial data, tell compliance or customer success early, with scope ("display only; exports unaffected" only if that's true).
- **What interviewers listen for:** You know floating-point non-associativity, define correctness before speed, and use shadow mode and kill switches.

## Scenario 9 — Worker silently dies; UI spinner forever [Mid]

- **Severity:** SEV-3.
- **Situation:** Sometimes the "Computing…" spinner never ends. No errors appear in the main-thread console.
- **First 15 minutes:** Check the error tracker for errors from the worker context (often not wired up). Reproduce with the worker's DevTools target selected.
- **Diagnosis path:** Rust panics surface as `RuntimeError: unreachable`. Without `console_error_panic_hook` you only see that. An OOM in the worker can terminate it. Unhandled promise rejections inside the worker don't reach `window.onerror`. Check `worker.onerror` and `onmessageerror` handlers.
- **Root-cause candidates:** A panic on malformed input (`unwrap()` on a parse). A `postMessage` of a non-cloneable value (`DataCloneError`). Worker OOM.
- **Fix:** Use request IDs, timeouts, and supervision. Re-instantiate after a panic, because the instance state may be inconsistent.

```ts
function call<T>(msg: object, timeoutMs = 10_000): Promise<T> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { restartWorker(); reject(new Error('worker timeout')); }, timeoutMs);
    pending.set(id, { resolve: (v: T) => { clearTimeout(t); resolve(v); }, reject });
    worker.postMessage({ id, ...msg });
  });
}
worker.onerror = (e) => { report(e); restartWorker(); failAllPending(e); };
```

```rust
#[wasm_bindgen(start)]
pub fn start() { console_error_panic_hook::set_once(); }
// And return Result<_, JsError> instead of unwrap() on user input.
```

- **Prevention:** Fuzz the parser (cargo-fuzz) with malformed input. Add worker error forwarding to the tracker. Test the "worker died" UX state.
- **Communication:** Low-key; include a user-visible "Retry" affordance in the fix.
- **What interviewers listen for:** You use timeouts, supervision, and restart. You turn panics into `Result`s at the boundary.

## Scenario 10 — SharedArrayBuffer undefined after adding a third-party widget [Senior]

- **Severity:** SEV-2 (threaded engine falls back or fails).
- **Situation:** The multithreaded Wasm build (rayon over Web Workers) stopped working. `typeof SharedArrayBuffer === 'undefined'` in production, and `crossOriginIsolated` is `false`.
- **First 15 minutes:** Check response headers on the HTML. Find what changed: marketing added an embedded support widget, and someone removed COEP because it blocked the widget.
- **Diagnosis path:** Run `self.crossOriginIsolated` in the console. Check `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` on the document. Look for blocked subresources in the console.
- **Root-cause candidates:** COEP removed. Third-party resources without CORP/CORS headers. Popup flows (OAuth) needing a different COOP.
- **Fix:** Restore the headers. Use `credentialless` COEP where supported, or isolate the widget. Always ship a single-thread fallback:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

```ts
const engine = self.crossOriginIsolated ? await import('./engine-threads') : await import('./engine-single');
```

- **Prevention:** Add a synthetic test that asserts `crossOriginIsolated` on key routes. Make header ownership explicit. Add an architecture decision record (ADR) explaining why the headers exist.
- **Communication:** Negotiate with the widget's owner. Explain the trade-off in business terms (performance vs embedded support chat).
- **What interviewers listen for:** You know cross-origin isolation requirements, keep graceful degradation, and handle cross-team trade-offs.

## Scenario 11 — Wasm stack traces are unreadable in the error tracker [Mid]

- **Severity:** SEV-4 (observability gap that slows every other incident).
- **Situation:** Errors show `at wasm://wasm/0012abcd:wasm-function[842]:0x1f3a2` with no function names.
- **First 15 minutes:** Not urgent. Open a ticket and work out what the build strips.
- **Diagnosis path:** Check whether `wasm-opt` or the release profile strips the **name section**. Check the build flags.
- **Root-cause candidates:** `strip = true` or `wasm-opt` without `--debuginfo`. The bundler re-optimizes and strips names. A panic message is lost because `panic = "abort"` without a panic hook.
- **Fix:** Keep function names in production (a small size cost) and keep full DWARF in a separate, non-public artifact for local symbolication:

```toml
# Cargo.toml
[profile.release]
debug = 1          # line tables; or keep only names via wasm-opt --debuginfo
strip = false
```

```shell
wasm-opt -O3 --debuginfo pkg/engine_bg.wasm -o dist/engine_bg.wasm
```

For local stepping, use a debug build and the Chrome "C/C++ DevTools Support (DWARF)" extension, which reads DWARF from the module.

- **Prevention:** Track the size delta of the name section as a budget item. Add a release checklist item. Translate panics into structured error codes at the boundary so grouping still works.
- **Communication:** N/A (engineering improvement). Mention in the retro as an action item.
- **What interviewers listen for:** You know that source maps for Wasm are limited, that DWARF and name sections exist, and you weigh binary size against debuggability.

## Scenario 12 — Cold-start regression: Wasm binary doubled in size [Mid]

- **Severity:** SEV-3 (LCP and time-to-interactive regression on the analytics route).
- **Situation:** The `.wasm` grew substantially after a PR added a date-parsing crate and `format!`-heavy error messages.
- **First 15 minutes:** Confirm with bundle-size CI history. Check whether the compressed transfer also grew.
- **Diagnosis path:** Run `twiggy top` and `twiggy dominators` on the binary. Check whether `Content-Encoding: br` is present on the `.wasm` (some CDNs don't compress `application/wasm` by default). Check whether the wasm is now loaded eagerly on the initial route.
- **Root-cause candidates:** A heavy transitive crate (timezone tables, regex, Unicode data). Monomorphization bloat from generics. `format!`/`Debug` machinery pulled in by panics. Missing Brotli on the CDN. LTO disabled.
- **Fix:** Use `opt-level = "z"` or `"s"`, `lto = true`, `codegen-units = 1`, and `panic = "abort"`. Remove heavy crates, or do date parsing in JS with `Intl`. Lazy-load the engine on first use. Enable Brotli for `.wasm`.

```toml
[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"
```

- **Prevention:** Set a CI size budget on the compressed `.wasm`. Require size-impact notes in PR templates.
- **Communication:** Tell the PR author constructively. Share the twiggy output as a teaching moment.
- **What interviewers listen for:** You know that compressed size and compile/instantiate time both matter, and you know `instantiateStreaming` helps overlap download and compile.

## Scenario 13 — Chart freezes on live tick bursts (backpressure) [Senior]

- **Severity:** SEV-2 for a trading desk.
- **Situation:** During market open, the price chart lags several seconds and then jumps. The CPU is pegged.
- **First 15 minutes:** Check the message rate versus render rate. Enable a "reduced update rate" flag.
- **Diagnosis path:** The Performance panel shows `onmessage` handlers queued back to back, with each tick triggering a React state update and a chart redraw. There's no coalescing.
- **Root-cause candidates:** Per-message render. Full-series `setData` with millions of points instead of decimated data. SVG renderer with too many nodes. Structured-cloning arrays of objects instead of transferring typed arrays.
- **Fix:** Accumulate ticks in a ring buffer inside the worker. Aggregate to OHLC buckets or a pixel-width decimation (min/max per pixel column) in Wasm. Post **one** frame's data per `requestAnimationFrame` on the main thread, and drop intermediate frames.

```ts
let latest: Float64Array | null = null;
worker.onmessage = (e) => { latest = e.data.frame; };
function loop() { if (latest) { chart.setData(latest); latest = null; } requestAnimationFrame(loop); }
requestAnimationFrame(loop);
```

- **Prevention:** Load-test with recorded market-open tick streams at multiples of peak rate. Alert on dropped-frame ratio.
- **What interviewers listen for:** Coalescing, latest-wins semantics, decimation to pixel resolution, and keeping React out of the hot path.
- **Communication:** Desk-facing update: the chart is temporarily throttled, and data accuracy is unaffected (only display cadence).

## Scenario 14 — Grid scroll jank after enabling "auto-size columns" [Mid]

- **Severity:** SEV-3.
- **Situation:** A virtualized grid of 200k rows stutters when scrolling after a release that auto-sizes columns.
- **First 15 minutes:** Reproduce with CPU throttling. Check whether the auto-size feature is flagged; if so, turn it off.
- **Diagnosis path:** The Performance panel shows forced reflow (purple "Layout" blocks with "Forced reflow" warnings), caused by measuring `offsetWidth` for every visible cell on scroll. Check whether the virtualizer's `estimateSize` and dynamic measurement now run per frame.
- **Root-cause candidates:** Layout thrash (read/write interleaving). Measurement of all rows instead of a sample. Expensive cell renderers.
- **Fix:** Compute column widths once, from a sample, using `canvas.measureText` (no layout) or a Wasm-side width estimate, and cache them. Use fixed row heights where possible. Memoize cell renderers.
- **Prevention:** Add a scroll performance test (frame times over a scripted scroll). Write down how to use the grid library's performance guidance (AG Grid DOM virtualisation, TanStack Virtual measurement options) in team docs.
- **Communication:** Disable the auto-size flag while fixing.
- **What interviewers listen for:** You know what causes forced synchronous layout, and you know virtualization only helps when per-row work is cheap.

## Scenario 15 — Feature-flag rollout of the Wasm engine shows a regional error spike [Senior]

- **Severity:** SEV-2.
- **Situation:** At 10% rollout, the error rate is flat globally but 5× higher in one region.
- **First 15 minutes:** Pause the ramp (don't roll back globally yet). Slice errors by region, browser, CDN POP, and corporate network.
- **Diagnosis path:** A corporate proxy at a large customer strips or blocks `application/wasm` downloads or rewrites responses. Errors are `CompileError: WebAssembly.instantiate(): expected magic word 00 61 73 6d` (the proxy returned an HTML block page).
- **Root-cause candidates:** Enterprise proxy or DLP blocking binary downloads. A regional CDN POP serving a stale or partial object. A regional ad-blocker or AV product interfering.
- **Fix:** Detect the failure, fall back to the JS engine for that session, and report the reason. Work with the customer's IT to allowlist the asset.
- **Prevention:** Use the fallback path as a first-class tested feature. Segment flag rollouts by customer tier. Add a RUM dimension for "engine variant".
- **Communication:** Contact the customer's success manager with the precise allowlist request (hostnames and paths).
- **What interviewers listen for:** You know how to read the magic-number error. You pause before rolling back, slice the data, and design for enterprise networks.

## Scenario 16 — Rollback that didn't roll back (service worker) [Senior]

- **Severity:** SEV-1 because a bad release persisted.
- **Situation:** You rolled back a bad release, but users still see the broken engine for hours.
- **First 15 minutes:** Check that the rollback is live at the origin and CDN (`curl` the HTML and version endpoint). Then check what the *clients* are running, using the release tag in error events.
- **Diagnosis path:** In DevTools → Application → Service Workers, users are still controlled by the old SW, which serves precached broken assets. The new SW is "waiting".
- **Root-cause candidates:** SW waits for all tabs to close before activating. Precache contains the broken bundle. `sw.js` itself cached by HTTP cache or CDN (it should be `no-cache`).
- **Fix:** Ship a SW that calls `skipWaiting()` and `clients.claim()` for emergency releases, plus an in-app "new version available, reload" prompt. In extreme cases, use a kill-switch SW (unregisters itself and clears caches) or a `Clear-Site-Data: "cache"` response header on a known endpoint.

```ts
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
```

- **Prevention:** Include a rollback drill in the release checklist. Keep a version endpoint that the app polls. Have a remote kill switch for the Wasm engine that doesn't depend on the asset cache.
- **Communication:** Explain the delay honestly and tell users exactly how to fix it themselves (reload twice or close all tabs).
- **What interviewers listen for:** You understand the SW lifecycle and know that a rollback isn't complete until clients are actually running the old version.

## Scenario 17 — Safari-only `RangeError` on large allocation [Mid]

- **Severity:** SEV-3.
- **Situation:** Safari users get `RangeError: Out of memory` when creating `new WebAssembly.Memory({ initial, maximum })` with a large `maximum`.
- **First 15 minutes:** Confirm it's Safari/WebKit-only in the error tracker. Check whether a recent change raised `maximum` or enabled shared memory.
- **Diagnosis path:** Some engines reserve address space based on `maximum`. The limits differ across browsers and devices.
- **Root-cause candidates:** An oversized `maximum` (especially for shared memory, which must declare one). Many instances (one per worker) each reserving memory. Device memory pressure.
- **Fix:** Use a modest `initial` and a realistic `maximum`, or omit `maximum` for non-shared memory. Let the default allocator grow. Catch the error and fall back to a "reduced dataset" mode.
- **Prevention:** Run the cross-browser matrix in CI (Playwright WebKit plus real iOS devices). Add memory configuration to the design doc.
- **Communication:** Internal; mention Safari-specific behaviour in the release notes.
- **What interviewers listen for:** You don't treat the browser as a fixed platform, and you test on WebKit.

## Scenario 18 — Wrong numbers in a locale (i18n parsing bug) [Mid]

- **Severity:** SEV-2 (silent data corruption risk).
- **Situation:** German users import CSVs with `1.234,56`. Totals are 1000× off.
- **First 15 minutes:** Treat it as a correctness incident. Disable import for affected locales or show a blocking warning. Find out how many reports were created with wrong values.
- **Diagnosis path:** The Rust parser assumes `.` as the decimal separator. Display uses `Intl.NumberFormat`, but parsing does not respect the locale.
- **Root-cause candidates:** A locale-agnostic `str::parse::<f64>()`. Thousands separators silently stripped. No validation that the parsed values look reasonable.
- **Fix:** Make the decimal and grouping separators explicit parser options chosen by the user or detected and confirmed. Never guess silently. Show a preview with parsed values before import.
- **Prevention:** Add property tests across locales and a golden test with locale fixtures. Show a data-quality warning when many cells fail to parse.
- **Communication:** Identify affected reports. If customers made decisions on wrong data, this is a customer-notification issue: involve product and legal or compliance.
- **What interviewers listen for:** You know that parsing and formatting are separate concerns, and you treat data-correctness incidents with more care than crashes.

## Scenario 19 — Long task during Wasm instantiation on low-end Android [Senior]

- **Severity:** SEV-3.
- **Situation:** RUM shows a long task of over 1 s on route entry for low-end Android, which hurts INP for the first interaction.
- **First 15 minutes:** Confirm the regression is limited to that device class and route. Check whether the engine import recently became eager.
- **Root-cause candidates:** Synchronous compile on the main thread. Engine loaded eagerly instead of lazily. Large data segments. Dataset JSON parsed on the main thread.
- **Diagnosis path:** The trace shows synchronous `new WebAssembly.Module(bytes)` or a large `instantiate` plus a big data-segment initialization on the main thread, followed by JSON parse of the dataset.
- **Fix:** Use `instantiateStreaming` (compile overlaps download), do it in a worker, prefetch on idle or hover, and cache the compiled module where your platform allows. Parse data in the worker.
- **Prevention:** Run lab tests with CPU throttling (4× or 6×) and segment field data by device memory or class.
- **What interviewers listen for:** You know that cost depends on the device. You measure the p75 on real devices, not on your MacBook.
- **Communication:** Include the device-class breakdown in the perf review so product sees who is affected.

## Scenario 20 — Supply-chain alert on a transitive crate/npm package [Architect]

- **Severity:** SEV-2 (security), depending on exploitability.
- **Situation:** An advisory lands for a transitive dependency of the Wasm engine and a compromised npm package in the build toolchain.
- **First 15 minutes:** Run `cargo audit` and `npm audit`. Find out whether the vulnerable code is reachable in the shipped binary or only at build time. Get security involved.
- **Diagnosis path:**

```shell
cargo audit
cargo tree -i vulnerable-crate
npm ls compromised-package
cargo deny check advisories bans licenses sources
```

- **Root-cause candidates:** A known vulnerability in a transitive crate pulled in by a parsing dependency. A typosquatted or hijacked npm package in the build chain. Unpinned versions letting a malicious release in.
- **Fix:** Pin or patch the version (`[patch.crates-io]`), rebuild, and redeploy. Rotate any CI secrets if a build-time compromise is possible.
- **Prevention:** Use `cargo-deny` in CI, lockfiles committed, `npm ci`, Subresource Integrity for third-party scripts, provenance or attestations for published packages, and least-privilege CI tokens.
- **Communication:** Follow the security incident process. Limit details in public channels until it's fixed.
- **What interviewers listen for:** You separate build-time from runtime exposure, and you know both ecosystems' tooling.

## Scenario 21 — XSS through chart tooltips / grid cell renderer [Senior]

- **Severity:** SEV-1 (security).
- **Situation:** A pentest shows that a CSV cell containing `<img src=x onerror=…>` executes when shown in a chart tooltip.
- **First 15 minutes:** Engage security. Disable rich tooltips through a flag. Check whether shared or exported reports can carry the payload to other users (stored XSS).
- **Diagnosis path:** The tooltip formatter returns an HTML string and the chart library inserts it as HTML. The grid cell renderer uses `innerHTML`.
- **Root-cause candidates:** HTML-string formatters, `innerHTML` cell renderers, missing Trusted Types, permissive CSP.
- **Fix:** Escape or treat as text (`textContent`), use library options that render text, add Trusted Types, and use a strict CSP without `'unsafe-inline'`.
- **Prevention:** Add a lint rule banning `dangerouslySetInnerHTML`/`innerHTML` without a sanitizer. Add an E2E test with malicious fixtures. Remember that Wasm parsing does not sanitize; data is untrusted until it's encoded for its output context.
- **Communication:** Follow the security disclosure process and record whether there's evidence of exploitation.
- **What interviewers listen for:** You know that Wasm's sandbox doesn't protect the DOM, and you encode output for its context.

## Scenario 22 — On-call handoff and postmortem for a multi-day perf incident [Architect]

- **Severity:** SEV-2 that ran across multiple shifts.
- **Situation:** A slow-burning INP regression across many routes was traced to a shared Wasm analytics SDK upgrade used by several product teams.
- **First 15 minutes (of taking over):** Read the incident doc timeline. Confirm the current mitigation. Restate the hypothesis and next checks in the channel. Name a single incident commander.
- **Diagnosis path:** Correlate RUM by SDK version (emit `sdk_version` as a RUM dimension). Diff the SDK changelog. Bisect with flags per team.
- **Root-cause candidates:** The SDK upgrade moved a kernel back onto the main thread, increased boundary copies, or grew the binary. No per-version RUM dimension, so it was detected late. No canary channel for consumers.
- **Fix:** Pin the previous SDK version for affected teams and fix forward in the SDK with a regression test.
- **Prevention:** Run a canary channel for the SDK, perf budgets enforced in the SDK's CI, and consumer contract tests. Publish a deprecation policy.
- **Communication / postmortem template:**

```text
Title / Severity / Duration / Customer impact (quantified)
Timeline (detection → mitigation → resolution), times in one timezone
Root cause (technical) and contributing factors (process, org, tooling)
What went well / what was hard / where we got lucky
Action items: owner, priority, tracking link; split into detect / mitigate / prevent
Blameless language: "the deploy pipeline allowed X" not "Alice broke X"
```

- **What interviewers listen for:** Blameless culture, structural fixes over heroics, versioning and telemetry for shared platforms, and clear ownership.

---

## Cross-cutting guardrails checklist

- Content-hashed `.wasm` + JS glue; `application/wasm`; Brotli; `immutable` caching; `no-cache` HTML.
- Loader with streaming → non-streaming → JS-engine fallback; `LinkError`/`CompileError` reported with an engine-variant tag.
- Kill switch for the engine that doesn't depend on cached assets.
- Worker supervision: request IDs, timeouts, restart, panic hook, `Result` at the boundary.
- Memory: no long-lived views over `memory.buffer`; explicit `.free()`; soak tests; RUM memory gauges.
- Shadow-mode parity comparator plus a golden corpus, run on every toolchain bump.
- CSP with `'wasm-unsafe-eval'` tested in E2E; COOP/COEP asserted if threads are used.
- RUM: INP with attribution, LoAF, custom marks for `wasm_init`, `kernel`, `transfer`, `render`.

## Sources

- https://developer.mozilla.org/en-US/docs/WebAssembly
- https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static
- https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
- https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer
- https://rustwasm.github.io/docs/wasm-bindgen/
- https://rustwasm.github.io/docs/book/reference/code-size.html
- https://web.dev/articles/inp
- https://web.dev/articles/optimize-long-tasks
- https://web.dev/articles/off-main-thread
- https://web.dev/articles/coop-coep
- https://web.dev/articles/webassembly-threads
- https://developer.chrome.com/blog/wasm-debugging-2020
- https://www.ag-grid.com/javascript-data-grid/dom-virtualisation/
- https://tanstack.com/virtual/latest/docs/introduction
- https://react.dev/reference/react/useTransition
