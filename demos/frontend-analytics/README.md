# Frontend Analytics: industry-style Rust/WebAssembly showcase

Five realistic data-heavy frontend scenarios. Each runs equivalent JavaScript and Rust/Wasm engines inside one Web Worker and renders through a production charting or grid library. All data is generated deterministically in the browser; nothing is real and nothing is uploaded.

| Scenario | Hot loop (Rust in [`rust/src`](rust/src), TS mirror in [`web/src/kernels`](web/src/kernels)) | Library | Why it is a good Wasm candidate |
| --- | --- | --- | --- |
| **Market data** | OHLC + VWAP bucketing over up to 3M ticks; order-book depth by price level | Apache ECharts candlestick (large mode) + TanStack Table order book | Every timeframe change re-scans the full history; the output (bars) is tiny compared with the input |
| **Observability** | LTTB downsampling to N points; nearest-rank p50/p95/p99 per bucket | uPlot | Millions of samples in, only pixel-width points out; sorting per bucket is CPU-bound |
| **E-commerce BI** | Strict CSV parser → dictionary-encoded columns → pivot | AG Grid Community + Recharts | Parse once and pivot many times. AG Grid Community has no pivot mode, so the pivot is computed in Wasm |
| **Log search** | ASCII tokenizer, inverted index, AND + `prefix*` queries | TanStack Table + TanStack Virtual | Index once; each keystroke touches only matching postings |
| **Geospatial** | Viewport heatmap binning and grid clustering of up to 2M points | Apache ECharts heatmap/scatter | Each pan/zoom re-bins every point; drawing aggregated cells is cheap |

## Architecture

```text
 UI thread (React)                              Worker (one per page)
 ┌───────────────────────────┐   postMessage    ┌──────────────────────────────────────────┐
 │ Page (controls, charts)   │ ───────────────► │ validateRequest()  (runtime trust check) │
 │ useScenario()             │                  │ serial queue (no interleaved loads)      │
 │   AnalyticsClient.latest()│ ◄─────────────── │ JsEngine        WasmEngine               │
 │   (stale responses drop)  │  transferables   │  TS kernels      TickStore/LogIndex/...  │
 │ adapters/* → lib options  │                  │                  (wasm-bindgen handles)  │
 └───────────────────────────┘                  │ parity gate → alternating benchmark      │
                                                └──────────────────────────────────────────┘
```

- **Data is copied into Wasm once.** Each scenario constructs a Rust handle (`TickStore`, `TelemetrySeries`, `SalesTable`, `LogIndex`, `GeoStore`) that validates and retains the dataset. Queries pass only small parameters, and the results come back as compact typed arrays.
- **Handles are freed explicitly.** `WasmEngine.dispose()` calls `free()` before replacing a dataset, and short-lived `PivotResult` handles are freed in a `finally` block. Relying on GC finalization for Wasm memory is a common production leak.
- **Results are transferred, not cloned.** `transferablesOf()` moves whole result buffers to the UI thread, and deliberately skips views over shared or Wasm memory.
- **Latest wins.** `AnalyticsClient.latest(channel, …)` drops responses superseded by newer input, such as fast slider drags or typing. React's `useDeferredValue` keeps typing smooth on the log page.
- **Parity before performance.** The benchmark runs both engines first and withholds timings if results differ. Repetitions then alternate engine order to cancel out ordering bias.
- **Adapters are pure.** [`web/src/adapters`](web/src/adapters) turns packed arrays into library inputs. Notable gotchas covered by tests:
  - ECharts candles use `[open, close, low, high]`.
  - uPlot needs `null` (not `NaN`) for gaps.
  - AG Grid `field` and Recharts `dataKey` treat dots as nested paths, so generated keys are used.

## Parity guarantees (Rust ↔ TypeScript)

The two engines are held to the same contract through shared fixtures and identical arithmetic. Divergence traps that were designed out:

| Trap | Resolution |
| --- | --- |
| `Number("")`, `Number(" 1")`, and `Number("0x10")` succeed in JS but fail to parse in Rust | Both sides accept only `-?digits(.digits)?` |
| `String.length` counts UTF-16 units; Rust `str::len` counts UTF-8 bytes | Date check validates an ASCII `YYYY-MM` prefix byte by byte |
| `"İ".toLowerCase()` produces non-ASCII output | ASCII-only tokenizer in both languages |
| `Math.round` vs `f64::round` at negative halves | Prices validated positive before rounding |
| Float summation order | Both engines iterate in input order |
| Key ordering | Ordinal string comparison on both sides (identical for ASCII/BMP keys) |

## Run (on a machine with Rust and npm)

```powershell
Set-Location .\demos\frontend-analytics\rust
cargo test
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
Set-Location ..\web
npm install
npm run test:js
npm run dev     # runs `wasm-pack build --release --target web` first
```

## Test without npm or cargo

The TypeScript kernels, adapters, worker protocol, engine, parity checker, and client have no runtime library imports (adapters use `import type` only). They run under Node's built-in test runner:

```powershell
Set-Location .\demos\frontend-analytics\web
node --experimental-strip-types --test
```

That covers 32 tests, including an end-to-end run of the JS engine on generated data for all five scenarios. The Rust unit tests in each module use the same fixtures and expected values.

## Known limitations

- Rust and TSX are not compiled in environments without `cargo`/`npm`. `src/wasm-pkg.d.ts` lets `tsc` check the project before `wasm-pack` runs.
- The order book is a snapshot aggregation, not a live incremental feed. A production feed would apply deltas to a retained book.
- The log tokenizer treats non-ASCII characters as separators. Multilingual search needs Unicode segmentation and case folding on both sides.
- Pivot key ordering is ordinal, not locale-aware. Use `Intl.Collator` for display sorting if needed.
- A single worker processes requests serially. Cancelling a long query requires terminating the worker or chunking the kernel.

## Interview angles

See [the topic question bank](../../docs/questions/README.md), especially charts at scale, tables and grids at scale, and parsing and search, plus the [production incident playbook](../../docs/questions/12-production-incident-playbook.md).
