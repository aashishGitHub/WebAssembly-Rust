# Runnable WebAssembly demos

These are three separate React + TypeScript + Vite apps with Rust `wasm-bindgen` cores. They are deliberately data-driven and benchmarkable rather than claiming that every Wasm workload is faster than JavaScript.

| Demo | Starting point | Advanced engineering concepts |
| --- | --- | --- |
| [Image learning demo](learning-image/README.md) | Three lessons: grayscale, brightness/contrast, box blur ([LESSONS.md](learning-image/LESSONS.md)) | Typed-array boundaries, `&mut [u8]` copy-back, lookup tables, separable filters, JS/Wasm parity |
| [Clinical operations dashboard](clinical-ops/README.md) | Analyze deterministic synthetic site/subject/visit records | Worker-owned Wasm state, 42-combination pre-aggregation, filtered-index paging, stale-result suppression, SVG vs ECharts + TanStack Virtual |
| [Frontend analytics showcase](frontend-analytics/README.md) | Five industry scenarios: market ticks, telemetry, BI pivot, log search, geospatial | `wasm-bindgen` handles and `free()`, runtime-validated worker protocol, parity-gated benchmarks, ECharts / uPlot / AG Grid / Recharts / TanStack adapters |

## Why use a Web Worker?

WebAssembly is a code format/runtime, not a scheduling instruction. Calling a long-running Wasm export directly on the browser main thread can still block input and rendering. These demos start a module worker and initialize Wasm there so UI rendering stays responsive during compute. Workers and Wasm solve different parts of the problem: the worker provides isolation from the main thread, while Wasm is one implementation of the CPU kernel.

## Prerequisites

- A current stable Rust toolchain with the `wasm32-unknown-unknown` target
- `wasm-pack`
- Node.js and npm
- A current browser with WebAssembly and module Worker support
- Node.js 22.6+ to run the dependency-free JavaScript unit tests with native TypeScript type stripping

Each app has its own Rust crate and frontend package. PowerShell commands below run one demo at a time. Run `cargo test` in its `rust` directory; `npm run dev` then generates the browser binding package before starting Vite. The frontends use React but intentionally avoid a component-library dependency so the worker/data boundary remains easy to inspect.

If `wasm-pack` is not installed, install it with the official installer or `cargo install wasm-pack`. Each app's `npm run wasm:build` script uses it to generate bindings; `dev`, `check`, and `build` invoke that script automatically.

```powershell
Set-Location .\demos\learning-image\rust
cargo test
rustup target add wasm32-unknown-unknown
Set-Location ..\web
npm install
npm run dev
```

`npm run dev`, `npm run check`, and `npm run build` run the app's `wasm:build` lifecycle script first. It generates the bindings with `wasm-pack --target web`. Run the focused JS baseline tests from `web` with `npm run test:js`; they use Node's built-in test runner and do not need downloaded test packages.

For the advanced app, use the same steps with `clinical-ops` in place of `learning-image` and `clinical_core` as the output name:

```powershell
Set-Location .\demos\clinical-ops\rust
cargo test
Set-Location ..\web
npm install
npm run dev
```

Build for deployment with `npm run build` from the corresponding `web` directory. The Wasm package is generated into `web/src/wasm/pkg` and ignored by Git; the npm lifecycle script rebuilds it after Rust changes.

## Benchmark interpretation

The apps use the same input for JavaScript and Wasm and show locally measured durations. Treat measurements as evidence for that browser/device/build, not a universal speed ratio. Check result parity first, then compare cold initialization, warm compute, input/output copying, and worker/UI responsiveness. A fair report records browser, device, dataset/image dimensions, warm-up and repetition policy, and whether transfer time is included.

All clinical-shaped rows are generated deterministically in the browser. Do not import patient data or present the forecast as clinical guidance.

## Verification status and known limitations

- `node scripts/check.mjs` (repository root, Node 22.6+ only) validates JSON, links, code fences, and Rust↔TypeScript layout constants, then runs all three demos' Node test suites.
- Rust (`cargo test`), TypeScript type-checking (`npm run check`), and browser builds need a machine with the Rust toolchain and npm access. Rust kernels keep `JsValue` out of the testable functions, so `cargo test` runs natively without a browser.
- Review fixes applied during development, each a reusable interview lesson:
  - Workers use a minimal typed scope instead of `/// <reference lib="webworker" />`, because the WebWorker and DOM libs conflict in one TS project.
  - Charts render from the query that produced the result, not the latest controls. Pairing a new viewport with old bins crashed the heatmap.
  - Paged grids remount per filter (`key`) so cached pages from old filters are never reused.
  - `new Promise<T>()` is typed explicitly when `.then` is chained directly.

To practise explaining these designs, see the [project-based senior Q&A](../docs/08-project-based-senior-interview.md) and the tiered [question bank](../docs/questions/README.md).
