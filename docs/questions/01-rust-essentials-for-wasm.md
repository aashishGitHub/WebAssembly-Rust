# 01 — Rust Essentials for Wasm

The Rust you need for frontend WebAssembly is a small, practical subset: ownership and borrowing (so you know when data is copied or moved across the boundary), slices (the natural shape of numeric buffers), `Result`/`Option` (so errors become proper JS exceptions instead of panics), iterators and `chunks_exact` (for tight, bounds-check-friendly loops over packed data), careful integer arithmetic, unit tests, and a pattern for keeping state alive between calls. This file teaches those pieces through code you would actually write for charts, tables and parsers.

**Prerequisites:** basic programming in TypeScript/JavaScript; Rust installed is helpful but not required to read along. If Rust syntax is new to you, work through [Rust Basics](../rust-basics/README.md) first. It compares every topic with Go and TypeScript.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. What does "ownership" mean in Rust, and why should a frontend developer care? ⭐ Frequently asked

Every value in Rust has exactly one owner. When the owner goes out of scope, the value is dropped (memory freed). Assigning or passing a non-`Copy` value **moves** ownership; the old variable can no longer be used.

```rust
fn consume(v: Vec<f64>) -> usize {
    v.len()
} // v is dropped here

fn main() {
    let prices = vec![101.5, 102.0, 99.8];
    let n = consume(prices);       // ownership moved into `consume`
    // println!("{:?}", prices);   // compile error: value used after move
    println!("{n}");
}
```

Why it matters for Wasm: when a `#[wasm_bindgen]` function takes `Vec<f64>`, the JS array is **copied** into Wasm memory and Rust owns that copy. When it takes `&[f64]`, Rust only borrows. Knowing who owns what tells you where copies and frees happen.

### Q2. What is borrowing, and what are the two borrowing rules? ⭐ Frequently asked

A borrow is a reference (`&T` or `&mut T`) that lets you use a value without taking ownership.

1. You can have **any number of shared** references (`&T`) **or exactly one mutable** reference (`&mut T`) at a time — not both.
2. References must never outlive the value they point to.

```rust
fn sum(values: &[f64]) -> f64 {
    values.iter().sum()
}

fn scale(values: &mut [f64], k: f64) {
    for v in values.iter_mut() {
        *v *= k;
    }
}

fn main() {
    let mut data = vec![1.0, 2.0, 3.0];
    let total = sum(&data);   // shared borrow ends after this line
    scale(&mut data, 2.0);    // now a mutable borrow is allowed
    println!("{total} {:?}", data);
}
```

These rules are what make data races impossible in safe Rust and let the compiler optimise aggressively.

### Q3. What is a slice, and why is `&[f64]` usually a better parameter type than `&Vec<f64>`?

A slice `&[T]` is a pointer plus a length into contiguous memory. A `&Vec<T>` derefs to `&[T]` automatically, so accepting `&[T]` works for vectors, arrays and sub-ranges.

```rust
fn mean(xs: &[f64]) -> Option<f64> {
    if xs.is_empty() {
        None
    } else {
        Some(xs.iter().sum::<f64>() / xs.len() as f64)
    }
}

fn main() {
    let v = vec![1.0, 2.0, 3.0, 4.0];
    let arr = [10.0, 20.0];
    println!("{:?}", mean(&v));        // whole Vec
    println!("{:?}", mean(&v[1..3]));  // a sub-slice, no copy
    println!("{:?}", mean(&arr));      // fixed array
}
```

In Wasm, slices map naturally to typed-array views over linear memory, which is exactly how numeric data should flow.

### Q4. What are `Option` and `Result`, and when do you use each? ⭐ Frequently asked

- `Option<T>` = a value may be absent (`Some(t)` or `None`). Example: the max of an empty list.
- `Result<T, E>` = an operation can fail with a reason (`Ok(t)` or `Err(e)`). Example: parsing a number from CSV.

```rust
fn parse_price(field: &str) -> Result<f64, String> {
    field
        .trim()
        .parse::<f64>()
        .map_err(|e| format!("invalid price {field:?}: {e}"))
}

fn first_positive(xs: &[f64]) -> Option<f64> {
    xs.iter().copied().find(|&x| x > 0.0)
}
```

Use `?` to propagate errors: `let p = parse_price(s)?;`. Avoid `.unwrap()` on user input — in Wasm a panic becomes an opaque `RuntimeError: unreachable` in the browser.

### Q5. How do iterators work, and are they slower than `for` loops?

Iterators are lazy chains (`map`, `filter`, `zip`, `sum`…) that compile down to the same machine code as hand-written loops in release builds (they are "zero-cost abstractions"). They often remove bounds checks because the compiler can prove indices are in range.

```rust
fn notional(prices: &[f64], qty: &[f64]) -> f64 {
    prices.iter().zip(qty).map(|(p, q)| p * q).sum()
}
```

In debug builds iterators can be slower; always benchmark with `--release`.

### Q6. What does `chunks_exact` do and why is it handy for packed data?

`chunks_exact(n)` yields non-overlapping slices of exactly `n` items; leftovers are available via `.remainder()`. It is perfect for interleaved buffers like RGBA pixels or `[x, y, x, y, …]` points.

```rust
/// Convert RGBA pixels to grayscale in place (alpha untouched).
pub fn grayscale(rgba: &mut [u8]) {
    for px in rgba.chunks_exact_mut(4) {
        let y = (0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32) as u8;
        px[0] = y;
        px[1] = y;
        px[2] = y;
    }
}
```

Because every chunk is guaranteed length 4, the compiler can often drop the per-index bounds checks.

### Q7. What happens on integer overflow in Rust, and what should you use instead?

In **debug** builds, overflow of `+`, `-`, `*` panics. In **release** builds it wraps silently (two's complement). Neither is what you want for pixel math or counters, so be explicit:

```rust
fn main() {
    let a: u8 = 250;
    assert_eq!(a.saturating_add(10), 255);     // clamp
    assert_eq!(a.wrapping_add(10), 4);         // wrap on purpose
    assert_eq!(a.checked_add(10), None);       // detect
    let (v, overflowed) = a.overflowing_add(10);
    assert_eq!((v, overflowed), (4, true));
}
```

Use `saturating_*` for brightness/contrast adjustments, `checked_*` for sizes computed from untrusted input (e.g. `width.checked_mul(height)`).

---

## Mid level

### Q1. How do you write unit tests that run with plain `cargo test` (no browser)?

Put pure logic in normal functions and test them in a `#[cfg(test)]` module. The module is compiled only for tests, so it adds nothing to the `.wasm` size.

```rust
pub fn clamp_bucket(x: f64, min: f64, max: f64, buckets: usize) -> usize {
    if buckets == 0 || !(max > min) {
        return 0;
    }
    let t = ((x - min) / (max - min)).clamp(0.0, 1.0);
    ((t * buckets as f64) as usize).min(buckets - 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edges_land_in_valid_buckets() {
        assert_eq!(clamp_bucket(0.0, 0.0, 10.0, 5), 0);
        assert_eq!(clamp_bucket(10.0, 0.0, 10.0, 5), 4); // max goes in last bucket
        assert_eq!(clamp_bucket(-3.0, 0.0, 10.0, 5), 0);
    }
}
```

```powershell
cargo test            # runs on the host (x86_64/arm64), fast feedback
```

Keep `#[wasm_bindgen]` wrappers thin so the interesting logic is host-testable.

### Q2. How do you keep state alive between calls from JS (e.g. a loaded dataset) without `static mut`?

Two common options:

1. **Return a `#[wasm_bindgen]` struct** (a handle) — preferred; see file 02.
2. **`thread_local!` + `RefCell`** for module-level state.

```rust
use std::cell::RefCell;
use wasm_bindgen::prelude::*;

thread_local! {
    static TICKS: RefCell<Vec<f64>> = RefCell::new(Vec::new());
}

#[wasm_bindgen]
pub fn load_ticks(prices: &[f64]) {
    TICKS.with(|t| {
        let mut t = t.borrow_mut();
        t.clear();
        t.extend_from_slice(prices);
    });
}

#[wasm_bindgen]
pub fn tick_count() -> usize {
    TICKS.with(|t| t.borrow().len())
}
```

`static mut` requires `unsafe` and is easy to misuse. `RefCell` moves borrow checking to runtime: a second `borrow_mut()` while one is active panics instead of corrupting memory.

### Q3. Why can't you use `std::thread::spawn` in a normal `wasm32-unknown-unknown` build? ⭐ Frequently asked

The plain `wasm32-unknown-unknown` target has no OS threads. In the standard library shipped for that target, `std::thread::spawn` is unsupported and fails at runtime. Browser parallelism comes from **Web Workers**, and true shared-memory Wasm threads require:

- the `atomics` and `bulk-memory` target features,
- a rebuilt standard library (nightly `-Z build-std`),
- `SharedArrayBuffer`, which requires cross-origin isolation (COOP/COEP headers),
- a helper like `wasm-bindgen-rayon` to start workers.

For most frontend work, run separate single-threaded Wasm instances in multiple workers instead (see file 04).

### Q4. When should a function take `&[T]`, `&mut [T]`, `Vec<T>`, or return `Vec<T>`?

| Signature | Meaning | Boundary cost in wasm-bindgen |
|-----------|---------|-------------------------------|
| `&[T]` | read-only input | JS typed array copied into Wasm memory for the call |
| `&mut [T]` | in-place update | copied in, then copied back out to the same JS array |
| `Vec<T>` (param) | Rust takes ownership | copied in, Rust owns it (e.g. to store it) |
| `-> Vec<T>` | new output | copied out into a new JS typed array |

Pick `&[T]` for stateless computations, `Vec<T>` if you need to keep the data in a handle, and avoid both on hot paths by keeping data resident in Wasm (file 03).

### Q5. Explain `iter()`, `iter_mut()` and `into_iter()`.

- `iter()` yields `&T` (borrow).
- `iter_mut()` yields `&mut T` (mutable borrow).
- `into_iter()` yields `T` (consumes the collection).

```rust
fn main() {
    let mut v = vec![1u32, 2, 3];
    let doubled: Vec<u32> = v.iter().map(|x| x * 2).collect();
    for x in v.iter_mut() {
        *x += 1;
    }
    let owned: Vec<String> = v.into_iter().map(|x| x.to_string()).collect();
    // v is no longer usable here
    println!("{doubled:?} {owned:?}");
}
```

### Q6. Debugging: your Wasm function throws `RuntimeError: unreachable` in the browser. What happened and how do you get a readable message? ⭐ Frequently asked

A Rust panic (e.g. `unwrap()` on `None`, index out of bounds, `RefCell` double borrow) compiles to the Wasm `unreachable` instruction. Install a panic hook in development to forward the message to `console.error`:

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn init() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}
```

```toml
[features]
default = ["console_error_panic_hook"]

[dependencies]
console_error_panic_hook = { version = "0.1", optional = true }
```

Then fix the root cause: replace `unwrap()` on inputs with `Result` and return a `JsValue` error.

### Q7. How do you convert between numeric types safely?

`as` casts never fail but can truncate or saturate silently (`300_i32 as u8 == 44`; `f64::NAN as u32 == 0`; floats → ints saturate). Use `TryFrom` when a failure is meaningful:

```rust
use std::convert::TryFrom;

fn to_index(n: i64) -> Result<usize, String> {
    usize::try_from(n).map_err(|_| format!("negative or too large index: {n}"))
}
```

Note: `usize` is **32 bits** on `wasm32`. Code that assumes 64-bit `usize` (e.g. byte counts above 4 GiB) will behave differently in Wasm.

---

## Senior

### Q1. Design the Rust API for a tick-aggregation module that JS calls on every timeframe switch. What does the ownership model look like?

Keep the raw ticks **owned inside Wasm** once, and expose cheap queries:

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct TickStore {
    ts_ms: Vec<f64>,
    price: Vec<f64>,
    out: Vec<f64>, // reusable output buffer: [t, o, h, l, c] * n
}

#[wasm_bindgen]
impl TickStore {
    #[wasm_bindgen(constructor)]
    pub fn new(ts_ms: Vec<f64>, price: Vec<f64>) -> Result<TickStore, JsValue> {
        if ts_ms.len() != price.len() {
            return Err(JsValue::from_str("ts and price length mismatch"));
        }
        Ok(TickStore { ts_ms, price, out: Vec::new() })
    }

    /// Returns the number of candles; read them via `out_ptr`/`out_len`.
    pub fn candles(&mut self, bucket_ms: f64) -> usize {
        self.out.clear();
        if bucket_ms <= 0.0 {
            return 0;
        }
        let mut i = 0;
        while i < self.ts_ms.len() {
            let start = (self.ts_ms[i] / bucket_ms).floor() * bucket_ms;
            let end = start + bucket_ms;
            let (o, mut h, mut l, mut c) = (self.price[i], self.price[i], self.price[i], self.price[i]);
            i += 1; // always consume the opening tick, so bad (NaN) timestamps cannot loop forever
            while i < self.ts_ms.len() && self.ts_ms[i] < end {
                let p = self.price[i];
                h = h.max(p);
                l = l.min(p);
                c = p;
                i += 1;
            }
            self.out.extend_from_slice(&[start, o, h, l, c]);
        }
        self.out.len() / 5
    }

    pub fn out_ptr(&self) -> *const f64 {
        self.out.as_ptr()
    }

    pub fn out_len(&self) -> usize {
        self.out.len()
    }
}
```

Trade-offs: one copy on load, zero copies per query (JS builds a `Float64Array` view, file 03). The handle must be `free()`d. Assumes ticks are sorted by time — validate or sort on load and document it.

### Q2. A colleague uses `Rc<RefCell<...>>` everywhere "to make the borrow checker happy". What do you say?

`Rc<RefCell<T>>` is legitimate for shared, mutable, single-threaded state (e.g. a callback closure that needs the same store as the main handle). But overusing it:

- moves errors from compile time to **runtime panics** (`already mutably borrowed`),
- adds reference-count and borrow-flag overhead in hot loops,
- hides unclear ownership design.

Prefer: one owner (the `#[wasm_bindgen]` struct) and pass `&`/`&mut` into pure functions. Use `Rc<RefCell<_>>` only at the edges (closures, event handlers). Never hold a `borrow_mut()` across a call back into JS that might re-enter Rust.

### Q3. How do you make a hot numeric loop bounds-check-free without `unsafe`?

Give the compiler proof of lengths: slice to a common length up front, use `zip`, `chunks_exact`, or assert once.

```rust
pub fn weighted_sum(values: &[f32], weights: &[f32]) -> f32 {
    let n = values.len().min(weights.len());
    let (v, w) = (&values[..n], &weights[..n]);
    v.iter().zip(w).map(|(a, b)| a * b).sum()
}
```

Measure before reaching for `get_unchecked` — in most cases the safe version is just as fast, and `unsafe` makes review and fuzzing harder.

### Q4. What are the failure modes of `thread_local!` global state in a Wasm module used by multiple components?

- **Shared by everything in that instance:** two charts calling `load_ticks` overwrite each other.
- **Re-entrancy panics:** a `borrow_mut()` held while calling a JS callback that calls back into Rust.
- **Leaks / stale data:** nothing frees it until the instance is discarded.
- **Testing:** test order can leak state between tests.

Use handles (one struct per dataset) for multi-tenant scenarios; use globals only for truly global caches with explicit `reset()`.

### Q5. How do you handle numeric correctness (NaN, infinities, `-0.0`) in aggregations exposed to a chart?

`f64::max`/`min` ignore NaN (they return the other operand), whereas `>` comparisons with NaN are always false. Sorting `f64` needs `total_cmp` or `partial_cmp` with a policy.

```rust
pub fn finite_min_max(xs: &[f64]) -> Option<(f64, f64)> {
    let mut it = xs.iter().copied().filter(|x| x.is_finite());
    let first = it.next()?;
    Some(it.fold((first, first), |(lo, hi), x| (lo.min(x), hi.max(x))))
}

pub fn sort_prices(xs: &mut [f64]) {
    xs.sort_by(|a, b| a.total_cmp(b)); // NaN sorted to a deterministic place
}
```

Decide and document a policy (drop, count, or surface invalid values) and test it with fixtures shared with the JS implementation (file 09).

### Q6. When would you use generics vs. trait objects in a Wasm library, considering code size?

Generics are monomorphised: each concrete type gets its own copy of the code — fast, but increases `.wasm` size. Trait objects (`&dyn Trait`, `Box<dyn Trait>`) use one copy plus a vtable — smaller, with an indirect call.

For a frontend bundle, use generics in tight numeric kernels (`f32`/`f64` only) and trait objects for pluggable, infrequently called parts (e.g. different export formatters). Check the effect with `twiggy top` on the release build.

### Q7. Why is `usize` being 32-bit on wasm32 a real-world concern?

- Linear memory is capped at 4 GiB in wasm32 (and browsers often allow less), so `len * size_of::<T>()` overflows earlier than on desktop.
- Serialising a `usize` to JS gives a `number`, but a `u64`/`i64` becomes a `BigInt` — mismatched expectations cause bugs.
- File formats with 64-bit offsets must be parsed as `u64` and converted with `usize::try_from`.

```rust
pub fn bytes_needed(rows: u32, cols: u32) -> Option<usize> {
    let cells = (rows as usize).checked_mul(cols as usize)?;
    cells.checked_mul(std::mem::size_of::<f64>())
}
```

---

## Architect

### Q1. Your organisation has three frontend teams and none know Rust. Should the platform adopt Rust for Wasm modules?

Frame it as a portfolio decision, not a language preference:

- **Value**: list the concrete workloads (tick aggregation, CSV import, image filters) and their measured JS baselines. If JS already meets the performance budget, Rust adds cost without benefit.
- **Cost**: hiring/training, a second toolchain in CI, code review capacity, on-call knowledge, slower onboarding.
- **Risk mitigation**: a small **platform team** owns the Rust crates; product teams consume a typed TS facade and never need to touch Rust for routine work.
- **Exit strategy**: keep a JS reference implementation for every kernel (you need it for parity tests anyway), so the Wasm path can be disabled or removed.

Recommendation pattern: adopt for a narrow, measured set of kernels with an owning team, not as a general frontend language.

### Q2. How would you set Rust coding standards for Wasm crates used across many apps?

- `#![forbid(unsafe_code)]` by default; exceptions require a reviewed `// SAFETY:` comment and a dedicated module.
- No `unwrap()`/`expect()` on external input (enforce with `clippy::unwrap_used` in library code).
- Public API returns `Result<_, JsError>`; panics are bugs, tracked as incidents.
- `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` on every PR.
- Pinned toolchain via `rust-toolchain.toml` so every team builds identical artefacts.

```toml
# rust-toolchain.toml
[toolchain]
channel = "1.83.0"
targets = ["wasm32-unknown-unknown"]
components = ["clippy", "rustfmt"]
```

```rust
// lib.rs
#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used)]
```

### Q3. Monorepo crate structure: how do you organise shared Rust code consumed by several Wasm modules?

Use a Cargo **workspace**: pure-logic crates with no `wasm-bindgen` dependency (`core-agg`, `core-csv`), and thin binding crates (`wasm-analytics`, `wasm-import`) that depend on them. Benefits: core crates are host-testable and reusable on a server; each app ships only the bindings it needs (smaller `.wasm`); a single `Cargo.lock` keeps versions consistent.

```toml
# Cargo.toml (workspace root)
[workspace]
members = ["crates/core-agg", "crates/core-csv", "crates/wasm-analytics", "crates/wasm-import"]
resolver = "2"

[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"
```

### Q4. Should one shared Wasm module hold global state for every feature in the app?

No. Global `thread_local!` state in a shared module couples unrelated features (one feature's reset clears another's data), makes lifecycles implicit, and forces every app to ship every feature. Standard: **handle-based APIs** (one struct per dataset/session), explicit `free()`, and feature-scoped modules. Global state is allowed only for immutable lookup tables or caches with explicit invalidation.

### Q5. How do you manage the long-term maintainability risk of Rust code in a frontend org?

- Keep kernels small, pure and documented with examples and invariants (sorted input, units).
- Mirror each kernel with a JS reference implementation and shared fixtures.
- Track Rust version upgrades as routine maintenance with parity tests as the gate.
- Rotate frontend engineers through the platform team so knowledge is not concentrated in one person.
- Record architecture decisions (ADRs) explaining *why* a kernel is in Rust, with the benchmark that justified it, so it can be revisited.

### Q6. What dependency policy would you set for Wasm crates?

Every dependency costs bundle size, compile time and supply-chain risk. Policy: prefer `std`; review new crates for size (`twiggy`), maintenance, licence and `unsafe` usage; run `cargo audit` / `cargo deny` in CI; disable default features you don't need. Large crates (regex, chrono with timezone data, serde_json) need a justification in the PR.

---

## Production scenarios

### P1. Panic in production shows only `RuntimeError: unreachable`

**Situation:** Error monitoring shows a spike of `RuntimeError: unreachable executed` from the analytics page after a release; users report a blank chart. No Rust message is visible because the panic hook is disabled in production builds.

**First 15 minutes:** Check which release introduced it (error grouping by release tag); compare input characteristics from breadcrumbs (dataset size, timeframe); reproduce locally with the production build plus the panic hook enabled; consider rolling back via feature flag if the error rate is high.

**Root-cause candidates:** `unwrap()` on a parse result; slice index out of bounds on empty data; `RefCell` double borrow from a re-entrant callback; arithmetic overflow only in debug builds (behaviour differs in release).

**Fix and prevention:** Replace the panic site with `Result` → `JsError`; add a unit test with the failing input; ship a minimal panic hook in production that reports `info.to_string()` to your error tracker (no user data); enforce `clippy::unwrap_used`; after any panic, discard and re-create the Wasm instance because its state may be inconsistent.

**What interviewers listen for:** You restore service first (rollback/flag), you treat panics as bugs not as errors, you know a panicked instance is unsafe to reuse, and you add a regression test plus monitoring.

### P2. Totals differ slightly between the Wasm dashboard and the backend report

**Situation:** Finance users report that the dashboard's daily volume differs from the backend's report in the last digits for some instruments.

**First 15 minutes:** Get one concrete example (instrument, day); compute in a Node REPL with plain JS; compare Rust output on the same input; check data types (`f32` vs `f64`), summation order and rounding.

**Root-cause candidates:** `f32` storage; different summation order (parallel partitions merge in a different order); backend uses decimal/fixed-point; NaN/invalid rows dropped on one side only.

**Fix and prevention:** Use fixed-point integers (e.g. `i64` minor units) for money; document rounding rules; add differential tests against backend fixtures; display "display-only" disclaimers for downsampled data.

**What interviewers listen for:** Awareness that float sums are order-dependent, that display data must not be used for accounting, and that parity is defined with an explicit tolerance or exact integer arithmetic.

### P3. A second chart wipes the first chart's data

**Situation:** After adding a comparison chart, the original chart randomly shows the comparison dataset.

**First 15 minutes:** Search the Rust crate for `thread_local!`/`static`; check whether both charts call a global `load_*` function; reproduce by loading two datasets in sequence.

**Root-cause candidates:** Module-level global state shared by all callers in the same instance.

**Fix and prevention:** Refactor to handle-based API (`TickStore` per chart) with explicit `free()`; add a test that creates two handles and checks isolation; add a lint/review rule against new globals.

**What interviewers listen for:** Recognising shared global state as an architectural smell, and migrating without breaking existing callers (keep the old global API as a deprecated wrapper over a default handle).

### P4. Release build behaves differently from debug build

**Situation:** QA (testing debug builds) never saw an issue; production shows wrong pixel colours in the image tool on very bright images.

**First 15 minutes:** Reproduce with `wasm-pack build --release`; look for arithmetic on `u8`/`u16` in the filter code.

**Root-cause candidates:** Integer overflow wraps silently in release (it panics in debug, so the debug path may have been caught and handled differently or never exercised with bright inputs).

**Fix and prevention:** Use `saturating_add`/`clamp` explicitly; add property tests for all `u8` input values; run CI tests in release mode too (`cargo test --release`) or enable `overflow-checks = true` in a test profile.

**What interviewers listen for:** Knowing debug vs release overflow semantics and making intent explicit in code.

### P5. Memory grows over a long trading session

**Situation:** Traders leave the dashboard open all day; by afternoon the tab uses several GB and crashes. Wasm memory size in telemetry grows steadily.

**First 15 minutes:** Log `wasm.memory.buffer.byteLength` over time; check whether handles are created per update without `free()`; check `Vec`s that only grow (append-only tick buffers without eviction).

**Root-cause candidates:** Unfreed `#[wasm_bindgen]` handles; unbounded `Vec` in retained state; caches without limits.

**Fix and prevention:** Ring buffers with fixed capacity; LRU caches with limits; handle ownership in one place; add a soak test (simulated 8-hour session at accelerated rate) and a monitor on Wasm memory size per session.

**What interviewers listen for:** Knowing linear memory never shrinks, so prevention (bounded structures) matters more than cleanup.

---

## Practice exercises

1. **Safe brightness.** Write `fn brighten(rgba: &mut [u8], delta: u8)` that saturates at 255 and leaves alpha untouched. Add three `#[cfg(test)]` cases (normal, saturation, empty slice).
   *Outline:* `for px in rgba.chunks_exact_mut(4) { for c in &mut px[..3] { *c = c.saturating_add(delta); } }`. Tests: `[10,10,10,255]` + 5, `[250,0,0,7]` + 10 → `[255,10,10,7]`, `&mut []`.

2. **CSV number column.** Write `fn parse_column(lines: &[&str], col: usize) -> Result<Vec<f64>, String>` that returns an error containing the line number on the first bad value.
   *Outline:* iterate with `enumerate()`, `split(',').nth(col).ok_or(...)?`, `parse::<f64>().map_err(|e| format!("line {}: {e}", i + 1))?`, collect into `Vec` with `?` inside a loop or `collect::<Result<Vec<_>, _>>()`.

3. **Retained state.** Using `thread_local!` + `RefCell`, implement `push_sample(v: f64)` and `rolling_mean(window: usize) -> f64` over the last `window` samples.
   *Outline:* store `Vec<f64>`; in `rolling_mean`, take `let s = &v[v.len().saturating_sub(window)..]`; return `NaN` (or `None` via `Option<f64>`) when empty; borrow immutably in reads.

## Further reading

- [The Rust Programming Language (the Rust book)](https://doc.rust-lang.org/book/) — chapters 4 (ownership), 6 (enums/Option), 9 (errors), 13 (iterators)
- [wasm-bindgen guide](https://rustwasm.github.io/docs/wasm-bindgen/)
- [MDN: WebAssembly concepts](https://developer.mozilla.org/en-US/docs/WebAssembly/Concepts)
- [MDN: Compiling from Rust to WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly/Rust_to_Wasm)
- Repository: [Rust to Wasm guide](../02-rust-to-wasm.md)

[← Back to the question bank index](README.md)
