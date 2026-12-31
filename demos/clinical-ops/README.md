# Clinical operations analytics: senior showcase

This standalone dashboard demonstrates how to keep a realistic large-data workload responsive in a browser. It generates deterministic synthetic trial-operation records locally, transfers them to a module worker, loads them into Rust/Wasm once, and reuses that worker-owned dataset for filtering, aggregation, paging, and an illustrative enrollment trend.

**This is a technical demonstration, not clinical decision support.** It contains no real patient data, identifiers, Bluefin code, branding, or proprietary assets. Forecast values are educational examples, not validated predictions.

## Workload and architecture

- Select 10,000, 100,000, or 250,000 synthetic subject/site records.
- Filter by country and latest operational status.
- Compute screened/enrolled/screen-failure/active/completed totals, weekly enrollments, adherence averages, and site-level metrics.
- Fit a small ordinary least-squares trend to the last eight weekly enrollment counts and project four illustrative points.
- Show charts and a virtualized record grid; a bounded worker page is returned to the UI, overlapping page windows prevent gaps at scroll boundaries, and stale responses are ignored.
- **Pre-aggregation:** at load, both engines build summaries for all 42 country/status filter combinations in one pass (each record updates four summaries). Dashboard filter clicks then become O(1) lookups (`cached_dashboard`). The full-scan `analyze_dashboard` remains for the like-for-like JS/Wasm benchmark.
- **Filtered-index paging:** the first page request after a filter change builds a row-id index (one O(N) scan). Every later scroll page is an O(page size) slice instead of a rescan.
- **Rendering toggle:** switch between the hand-built SVG charts plus custom virtual grid (learning) and Apache ECharts plus TanStack Virtual with lazily fetched worker pages and a bounded page cache (production libraries).
- Run the same deterministic operations in a JavaScript baseline and Rust/Wasm kernel.
- Generate and analyze records in a Web Worker. A main-thread frame-gap indicator makes the responsiveness benefit of offloading visible.

The Rust interface receives a flat `u32` row buffer once. Each record has six columns in this order: synthetic subject number, site index, country index, status code, study week, adherence percentage (zero for records not yet enrolled). Rust validates it and retains normalized records for later queries, avoiding a full dataset copy across the JS/Wasm boundary for every filter change. Small result arrays cross the boundary for charts and the visible grid. The adherence KPI is averaged only over enrolled, completed, and withdrawn records.

The dashboard's benchmark first warms both paths, then runs repeated measurements on the same loaded data and reports the median kernel time and parity. Initialization and dataset-load time are reported separately. This is a per-browser/device observation, not a guarantee that Wasm is faster. A worker prevents the long operation from blocking the main UI thread; it does not by itself make the kernel faster.

## Build and run

From the repository root in PowerShell:

```powershell
Set-Location .\demos\clinical-ops\rust
cargo test
rustup target add wasm32-unknown-unknown
Set-Location ..\web
npm install
npm run test:js
npm run dev
```

`npm run dev` generates the `wasm-bindgen` package with `wasm-pack --target web` before starting Vite. Open the Vite URL printed in the terminal. `npm run build` produces the production frontend bundle and rebuilds the Wasm package first.

## Senior interview walkthrough

1. Start with the host contract: the browser owns UI/rendering; the worker owns CPU-intensive requests; the Wasm instance owns its retained dataset.
2. Explain why one-time loading amortizes transfer/copy cost across repeated filters.
3. Demonstrate result parity before comparing timing.
4. Discuss data-size/memory trade-offs, virtualized rendering, worker lifecycle, and error states.
5. State the tested browser/device and dataset size, distinguish initialization from warm compute, and avoid extrapolating one result to every user.
6. Explain why synthetic records and an explicitly illustrative forecast are necessary for a safe portfolio demo.
