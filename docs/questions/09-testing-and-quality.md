# 09 — Testing and Quality

Wasm code sits between two worlds, so it needs tests in both: fast Rust unit tests on the host, browser tests for the real boundary, and — most importantly for frontend data work — **differential tests** that prove the Wasm path returns the same answers as a simple JavaScript reference. This file covers Rust unit tests, shared fixtures, property-based testing with `proptest`, `wasm-bindgen-test` in headless browsers, seeded generators that produce identical data in Rust and TS, Node's built-in test runner for pure TS adapters, and a practical CI layout.

**Prerequisites:** [01 — Rust essentials](01-rust-essentials-for-wasm.md), [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md); basic unit testing in any language.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Where should most tests for a Rust/Wasm module live? ⭐ Frequently asked

In plain Rust unit tests that run on the host with `cargo test`. Keep logic in pure functions (no `wasm-bindgen`, no `web-sys`) and keep the `#[wasm_bindgen]` layer thin. Host tests are fast, debuggable and need no browser. Add a smaller number of browser tests for the boundary itself.

```rust
pub fn vwap(price: &[f64], qty: &[f64]) -> Option<f64> {
    let (num, den) = price
        .iter()
        .zip(qty)
        .fold((0.0, 0.0), |(n, d), (p, q)| (n + p * q, d + q));
    (den > 0.0).then(|| num / den)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vwap_basic_and_empty() {
        assert_eq!(vwap(&[10.0, 20.0], &[1.0, 3.0]), Some(17.5));
        assert_eq!(vwap(&[], &[]), None);
    }
}
```

### Q2. What is differential testing? ⭐ Frequently asked

Running two implementations of the same function (e.g. a simple JS reference and the optimised Wasm version) on the same inputs and asserting identical (or within-tolerance) outputs. It catches subtle bugs (off-by-one buckets, NaN handling, sorting ties) without having to hand-compute expected values for large inputs.

### Q3. What is a fixture, and why share fixtures between Rust and TS?

A fixture is a stored input (and often expected output) used by tests. Storing fixtures as JSON (or binary files) in one folder lets both `cargo test` and the TS tests read **the same cases**, so semantics stay aligned across languages.

```text
fixtures/
  ohlc/
    gap-and-spike.json      # { "ts": [...], "price": [...], "qty": [...], "bucketMs": 60000, "expected": [...] }
    unsorted-input.json
```

```rust
#[cfg(test)]
mod fixture_tests {
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct Case {
        ts: Vec<f64>,
        price: Vec<f64>,
        qty: Vec<f64>,
        #[serde(rename = "bucketMs")]
        bucket_ms: f64,
        expected: Vec<f64>,
    }

    #[test]
    fn ohlc_gap_and_spike() {
        let case: Case = serde_json::from_str(include_str!("../../fixtures/ohlc/gap-and-spike.json")).unwrap();
        assert_eq!(crate::ohlcv(&case.ts, &case.price, &case.qty, case.bucket_ms), case.expected);
    }
}
```

`serde`/`serde_json` go in `[dev-dependencies]` so they don't bloat the shipped `.wasm`.

### Q4. How do you test the pure TypeScript adapters without a browser?

Use Node's built-in test runner (`node:test`) — no extra framework required.

```ts
// adapters.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { toEChartsCandles } from "./adapters.js";

test("maps packed OHLCV to ECharts order [open, close, low, high]", () => {
  const packed = new Float64Array([0, 10, 15, 9, 12, 100]); // t, o, h, l, c, v
  const opt = toEChartsCandles(packed);
  assert.deepEqual(opt.series[0].data[0], [10, 12, 9, 15]);
});
```

```powershell
npx tsc -p tsconfig.test.json   # compile TS to JS (or use a Node version with type stripping)
node --test dist-test\
```

### Q5. What is `wasm-bindgen-test`? ⭐ Frequently asked

A test harness that compiles tests to Wasm and runs them in Node or a real (headless) browser, so you can test the actual boundary, `web-sys` APIs and browser behaviour.

```rust
use wasm_bindgen_test::*;

wasm_bindgen_test_configure!(run_in_browser);

#[wasm_bindgen_test]
fn sum_crosses_boundary() {
    let data = js_sys::Float64Array::from(&[1.0, 2.0, 3.0][..]);
    assert_eq!(crate::sum(&data.to_vec()), 6.0);
}
```

```powershell
wasm-pack test --headless --chrome
wasm-pack test --headless --firefox
```

### Q6. Why should test data generators be seeded?

So failures are reproducible. A random test that fails once and never again is useless. Log the seed on failure and allow re-running with it.

---

## Mid level

### Q1. Write a seeded generator that produces identical numbers in Rust and TypeScript.

`mulberry32` is a tiny 32-bit PRNG that is easy to port exactly.

```ts
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

```rust
pub struct Mulberry32(u32);

impl Mulberry32 {
    pub fn new(seed: u32) -> Self {
        Mulberry32(seed)
    }
    pub fn next_f64(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4_294_967_296.0
    }
}
```

`Math.imul` and the int32 coercion of `^` reproduce Rust's `wrapping_mul`/`wrapping_add` on `u32`, so both sides generate the same sequence. Add a test that checks the first few values match hard-coded numbers in both languages.

### Q2. How do you run a differential test of JS vs Wasm in the browser?

```ts
import init, { lttb_indices } from "../pkg/analytics.js";
import { lttbIndices } from "../src/lttb.js";
import { mulberry32 } from "../src/rng.js";

await init();

for (const seed of [1, 2, 3, 42, 1337]) {
  const rnd = mulberry32(seed);
  const n = 10_000;
  const x = new Float64Array(n).map((_, i) => i);
  const y = new Float64Array(n);
  for (let i = 1; i < n; i++) y[i] = y[i - 1] + (rnd() - 0.5);
  for (const threshold of [3, 50, 500, n - 1]) {
    const a = lttbIndices(x, y, threshold);
    const b = lttb_indices(x, y, threshold);
    if (a.length !== b.length || a.some((v, i) => v !== b[i])) {
      throw new Error(`mismatch seed=${seed} threshold=${threshold}`);
    }
  }
}
```

Run it in Playwright or `wasm-pack test` style harness in CI; always print the seed.

### Q3. What is property-based testing, and what properties fit data kernels? ⭐ Frequently asked

Instead of fixed examples, you state properties that must hold for **all** inputs and let the framework generate (and shrink) counterexamples.

```rust
#[cfg(test)]
mod props {
    use super::*;
    use proptest::prelude::*;

    proptest! {
        #[test]
        fn lttb_is_sorted_bounded_and_keeps_endpoints(
            ys in prop::collection::vec(-1e6f64..1e6, 0..2000),
            threshold in 0usize..500,
        ) {
            let xs: Vec<f64> = (0..ys.len()).map(|i| i as f64).collect();
            let idx = lttb_indices(&xs, &ys, threshold);
            prop_assert!(idx.windows(2).all(|w| w[0] < w[1]));
            prop_assert!(idx.len() <= ys.len());
            if threshold >= 3 && threshold < ys.len() {
                prop_assert_eq!(idx.len(), threshold);
                prop_assert_eq!(idx[0], 0);
                prop_assert_eq!(*idx.last().unwrap() as usize, ys.len() - 1);
            }
        }
    }
}
```

Good properties: output sorted; length bounds; sums preserved (sum of bucket counts == input count); idempotence (sorting twice == once); round-trip (serialize then parse == original); min/max of downsampled data equal raw min/max (for M4).

### Q4. How do you test CSV parser chunk-boundary handling?

Split each fixture at **every** byte position, feed the two chunks to the streaming parser, and assert the result equals the one-shot parse. This systematically catches bugs with `\r\n` split across chunks, quotes at boundaries and multi-byte UTF-8 characters split mid-sequence.

```rust
#[test]
fn every_split_point_matches_one_shot() {
    let input = "a,b\r\n\"x,\"\"y\"\"\",é\r\n".as_bytes();
    let expected = parse_csv(input).unwrap();
    for cut in 0..=input.len() {
        let mut p = StreamingCsv::new();
        p.push_chunk(&input[..cut]).unwrap();
        p.push_chunk(&input[cut..]).unwrap();
        assert_eq!(p.finish().unwrap(), expected, "cut at {cut}");
    }
}
```

### Q5. How should floating-point comparisons be handled in parity tests?

Decide per function: exact equality when both sides perform the same operations in the same order (LTTB indices, min/max); relative tolerance when order differs (SIMD sums, parallel merges). Treat NaN explicitly (`Object.is(NaN, NaN)` is true; `NaN === NaN` is false). Document tolerances next to the fixture.

```ts
export function close(a: number, b: number, rel = 1e-12, abs = 1e-12): boolean {
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.isNaN(a) && Number.isNaN(b);
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)));
}
```

### Q6. Debugging: a test passes in `cargo test` but fails under `wasm-pack test`. Why?

- `usize` is 32-bit on wasm32 (overflow in size math).
- Release vs debug overflow semantics differ between runs.
- Floating-point formatting differences in string-based asserts.
- Code depending on `std::time::Instant`, threads or the filesystem, which aren't available on `wasm32-unknown-unknown`.
- Browser-specific APIs (`web-sys`) behaving differently from mocks.

Fix the code to be target-independent and keep target-specific code behind thin adapters.

### Q7. What should the end-to-end tests cover for a Wasm-powered dashboard?

User-level flows with synthetic data in a real browser (Playwright): load dataset → switch timeframe → chart updates; sort/filter grid → correct row opens; import a malformed CSV → clear error; worker failure → fallback message. Assert on visible outcomes and on a few metrics (no long tasks above a threshold, no console errors).

---

## Senior

### Q1. Design the test strategy for a Wasm analytics module used by a trading dashboard. ⭐ Frequently asked

- **Unit (Rust, host)**: every kernel, edge cases (empty, single item, NaN, unsorted, huge values).
- **Property tests**: invariants (counts preserved, sorted outputs, extremes preserved).
- **Differential**: Wasm vs JS reference on seeded data at multiple sizes; shared JSON fixtures for known tricky cases.
- **Boundary/browser**: `wasm-bindgen-test` in Chrome and Firefox for glue, handle lifecycle, errors-as-exceptions.
- **Adapters (Node)**: TS mapping to chart/grid formats.
- **E2E (Playwright)**: key user flows with synthetic data, including worker crash/timeout paths.
- **Performance**: benchmark suite with parity checks and size budgets.
- **Soak**: memory flat over repeated interactions.

### Q2. How do you keep a JS reference implementation from rotting?

Keep it intentionally **simple** (clarity over speed), co-located with fixtures, owned by the same team, and run it in CI on every change to either implementation. When semantics change, change the reference first, update fixtures, then the Wasm kernel. It doubles as a fallback path and as documentation.

### Q3. What does a CI pipeline for a Rust + Wasm + TS frontend look like?

```yaml
# .github/workflows/ci.yml (sketch)
name: ci
on: [pull_request]
jobs:
  rust:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
        with:
          targets: wasm32-unknown-unknown
          components: clippy, rustfmt
      - run: cargo fmt --all -- --check
      - run: cargo clippy --all-targets -- -D warnings
      - run: cargo test --all
  wasm:
    needs: rust
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
        with:
          targets: wasm32-unknown-unknown
      - run: cargo install wasm-pack
      - run: wasm-pack build crates/wasm-analytics --release --target web
      - run: wasm-pack test --headless --chrome crates/wasm-analytics
      - run: node scripts/check-wasm-size.mjs crates/wasm-analytics/pkg/wasm_analytics_bg.wasm
      - uses: actions/upload-artifact@v4
        with:
          name: pkg
          path: crates/wasm-analytics/pkg
  web:
    needs: wasm
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/download-artifact@v4
        with:
          name: pkg
          path: crates/wasm-analytics/pkg
      - run: npm ci
      - run: npm run typecheck && npm run lint
      - run: npm test               # node --test adapters + differential tests
      - run: npx playwright install --with-deps chromium && npm run e2e
```

Ordering principle: fast, cheap checks first; build the `.wasm` once and reuse the artefact; size budget as a hard gate; benchmarks as a separate, non-blocking job with trend tracking.

### Q4. How do you test failure modes (panics, worker death, load failures)?

- Panic: a test-only export that panics; assert the facade reports an error and re-creates the instance.
- Worker death: in Playwright, `worker.terminate()` from a test hook or simulate no-response; assert timeout UI.
- Load failure: route the `.wasm` request to 404 or wrong MIME (`page.route`) and assert fallback/error UI.
- Memory: feed oversized synthetic data; assert a graceful limit message rather than a crash.

### Q5. How do you test performance-sensitive code without flaky tests?

Assert **algorithmic** properties deterministically (e.g. number of points sent to the chart ≤ 2 × width; no allocation growth across calls by checking `memory.buffer.byteLength` stays flat), and keep timing checks in a separate benchmark job that reports trends rather than failing on small noise.

### Q6. Fuzzing: when is it worth it for frontend Wasm?

For parsers of untrusted input (CSV, binary formats, query languages). `cargo fuzz` (libFuzzer) runs on the host against the pure Rust parser and finds panics, infinite loops and excessive allocations. Convert every crash into a fixture. Note: `cargo fuzz` requires a nightly toolchain and a Unix-like environment (WSL on Windows).

```rust
// fuzz/fuzz_targets/csv.rs
#![no_main]
use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let _ = my_crate::parse_csv(data); // must never panic or hang
});
```

---

## Architect

### Q1. Define a quality standard for all shared Wasm modules in the organisation.

Minimum bar per module: host unit tests for every exported function; a JS reference or golden fixtures for every numeric kernel; property tests for core invariants; browser tests on at least two engines; size budget; fuzzing for any parser of untrusted input; panic-free public API (clippy lints); documented semantics (units, NaN policy, sort order). Modules failing the bar can't be published to the internal registry.

### Q2. Contract testing between the Wasm platform team and product teams.

Product teams depend on packed layouts and semantics, not code. Publish **contract fixtures** (input → expected output) with each package version; product teams run them in their CI against the version they consume. Breaking a fixture requires a major version bump and migration notes.

### Q3. Build vs buy for test infrastructure (browser grids, device clouds).

Headless Chrome/Firefox in CI covers most correctness needs cheaply. Real-device coverage (iOS Safari memory limits, low-end Android) is where device clouds earn their cost. A balanced approach: headless engines on every PR; device-cloud runs nightly and before releases for a curated set of flows.

### Q4. How do you manage toolchain upgrades as a quality risk?

Treat Rust, wasm-bindgen, wasm-opt and browser updates as change-managed: dedicated upgrade PRs, full differential + fixture suites, size diff, benchmark diff, and canary rollout. Keep the previous artefact available for rollback.

### Q5. How do you measure test effectiveness rather than coverage percentage?

Track escaped defects by category (parity, lifecycle, memory, boundary); mutation testing on critical kernels (`cargo mutants`) to check that tests actually fail when logic changes; and the ratio of incidents that had a test added afterwards. Coverage numbers alone reward trivial tests.

### Q6. What is the governance for synthetic test data?

All fixtures are synthetic or irreversibly anonymised; generators are seeded and versioned; no production data in repositories, CI logs or bug reports. For clinical or financial domains, document the generator's distributions so tests stay realistic (heavy tails, gaps, duplicates) without real records.

---

## Production scenarios

### P1. Parity mismatch between JS and Wasm after a Rust upgrade

**Situation:** After a toolchain bump, the nightly differential job reports mismatches in an aggregation kernel at the last decimal places; production canary shows tiny differences in displayed totals.

**First 15 minutes:** Freeze the rollout; diff the failing seeds; compare generated code size/structure (`twiggy`) between old and new builds; check if SIMD or float-related flags changed; check dependency updates in `Cargo.lock`.

**Root-cause candidates:** Auto-vectorisation changed summation order; a dependency's numeric routine changed; a fused multiply-add or different math function implementation.

**Fix and prevention:** Decide whether exactness is required (then use deterministic summation order or integer arithmetic) or tolerance is acceptable (then document it); pin dependencies; make the differential job blocking for toolchain upgrades.

**What interviewers listen for:** Calm containment, root-cause via diffing builds, and turning an implicit assumption (bit-exactness) into an explicit, tested requirement.

### P2. Flaky browser tests block releases

**Situation:** `wasm-pack test` in headless Chrome fails intermittently; engineers re-run CI until green.

**First 15 minutes:** Collect failure logs over recent runs; identify whether failures are timeouts, ordering issues or resource limits; check for unseeded randomness and timing assertions.

**Root-cause candidates:** Unseeded generators; timing-based assertions; shared global state between tests; runner resource exhaustion.

**Fix and prevention:** Seed everything and print seeds; remove timing assertions from correctness tests; isolate state (handles per test); quarantine flaky tests with an owner and deadline-free but tracked follow-up; track flake rate as a metric.

**What interviewers listen for:** Treating flakiness as a defect, not noise.

### P3. A malformed customer file crashes the import in production

**Situation:** Error tracker shows a panic in the parser for a small number of imports; tests never covered this input.

**First 15 minutes:** Capture the error and the parser state without capturing raw customer data; reproduce with a minimised synthetic input.

**Root-cause candidates:** Unhandled edge case (e.g. quote immediately followed by EOF in streaming mode); arithmetic on lengths.

**Fix and prevention:** Fix and add a fixture; start fuzzing the parser in CI; add the "every split point" chunk test.

**What interviewers listen for:** Converting incidents into fixtures and adding a systematic technique (fuzzing) rather than one-off fixes.

### P4. Adapter regression: charts show swapped high/low

**Situation:** After a refactor of the chart adapters, candles render with inverted wicks for some instruments.

**First 15 minutes:** Check the adapter diff; compare with the ECharts candlestick value order.

**Root-cause candidates:** Index mapping error in the adapter; untested path for a new chart library.

**Fix and prevention:** Node tests for adapter mappings using fixtures; visual regression snapshot for one canonical candle set.

**What interviewers listen for:** Small, cheap tests at the right layer (adapters) instead of relying on e2e only.

### P5. Tests pass, but production users hit a Wasm load failure

**Situation:** A new deployment environment (different CDN) serves the `.wasm` incorrectly; CI was green.

**First 15 minutes:** Inspect the network response (status, `Content-Type`, size); check console errors (`Incorrect response MIME type`).

**Root-cause candidates:** CDN content-type mapping; compression misconfiguration; path rewrite.

**Fix and prevention:** Post-deploy smoke test that loads the real deployed page and asserts Wasm initialised; synthetic monitoring in each region; a fallback path for `instantiateStreaming` MIME failures.

**What interviewers listen for:** Testing the deployed system, not just the build.

---

## Practice exercises

1. **Shared fixtures.** Create three OHLCV JSON fixtures (normal, gap, single tick) and use them from both `cargo test` and `node --test`.
   *Outline:* `fixtures/ohlc/*.json`; Rust via `include_str!` + `serde_json` dev-dependency; TS via `JSON.parse(readFileSync(...))`; compare `Float64Array.from(expected)` with output.

2. **PRNG parity.** Prove `mulberry32` gives identical first 5 values in Rust and TS for seed 42.
   *Outline:* print the TS values once, hard-code them in both test suites; Rust compares `next_f64()` with exact `f64` literals (they are exact because they are integers divided by 2^32).

3. **Property test for bucketing.** For `bin_points`, assert the sum of all bins equals the number of in-bounds, non-NaN points.
   *Outline:* proptest generating `Vec<(f32, f32)>` including out-of-range and NaN values; compute the expected count with a filter; compare to `grid.iter().map(|&c| c as usize).sum()`.

## Further reading

- [The Rust book — Writing automated tests](https://doc.rust-lang.org/book/ch11-00-testing.html)
- [wasm-bindgen guide — Testing with wasm-bindgen-test](https://rustwasm.github.io/docs/wasm-bindgen/wasm-bindgen-test/index.html)
- [proptest book](https://proptest-rs.github.io/proptest/intro.html)
- [Node.js test runner](https://nodejs.org/api/test.html)
- [Playwright](https://playwright.dev/)
- [Rust Fuzz Book (cargo-fuzz)](https://rust-fuzz.github.io/book/cargo-fuzz.html)
- [MDN: WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly)
- Repository: [project-based senior interview](../08-project-based-senior-interview.md), [clinical-ops demo](../../demos/clinical-ops/README.md)

[← Back to the question bank index](README.md)
