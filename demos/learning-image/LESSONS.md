# Image lab lessons: from first Wasm call to neighbourhood kernels

Three lessons, each implemented twice: in Rust ([`rust/src/lib.rs`](rust/src/lib.rs)) and in a JavaScript baseline ([`web/src/imageAlgorithms.ts`](web/src/imageAlgorithms.ts)). Both use identical integer arithmetic, so their outputs must match byte-for-byte. The tests in [`web/test/imageAlgorithms.test.mjs`](web/test/imageAlgorithms.test.mjs) and the Rust `#[cfg(test)]` module use the same fixtures.

Pick a lesson in the app, run both engines, and compare kernel time against round-trip time.

## Lesson 1 — Grayscale + histogram (per-pixel map)

**Concepts:** RGBA layout, `&mut [u8]` across the boundary, fixed-point arithmetic, returning a `Vec<u32>`.

```rust
let gray = ((77 * red + 150 * green + 29 * blue + 128) >> 8) as u8;
```

The weights 77/150/29 are BT.601 luma coefficients (0.299/0.587/0.114) scaled by 256. The `+ 128` rounds instead of truncating. Integer math makes the result identical in JS and Rust. Floating point would also match here, but integers remove any doubt.

**Exercises**

1. Why does `grayscale_and_histogram(pixels)` change the JS `Uint8Array`, even though Wasm has its own memory?
   **Answer:** For `&mut [u8]`, `wasm-bindgen` copies the bytes into linear memory, calls Rust, then copies them back into the JS array. That is two copies per call. Measure them: the round-trip time includes them, and the kernel time does not.
2. Change the weights to `(R + G + B) / 3`. Which test fails first, and why is a perceptual weighting used?
   **Answer:** The red-pixel test expects 77, but an equal-weight average gives 85. Human vision is most sensitive to green, so equal weights make reds look too bright.

## Lesson 2 — Brightness / contrast (lookup table)

**Concepts:** input validation, clamping, fixed-point factors, and precomputing a 256-entry LUT.

```rust
let factor_q8 = (259 * (contrast + 255) * 256) / (255 * (259 - contrast));
let adjusted = ((factor_q8 * (value - 128)) >> 8) + 128 + brightness;
```

A pixel channel can take only 256 values, so the result for every possible input is computed once. The per-pixel loop then becomes three table loads. This optimization works in any language, and it often matters more than the choice between JS and Wasm.

**Exercises**

1. Why must the JS version use `>>` rather than `Math.trunc(x / 256)` to match Rust?
   **Answer:** Rust's `i64 >> 8` is an arithmetic shift, which floors toward negative infinity. `Math.trunc` rounds toward zero, so the two disagree for negative values: `-21280 >> 8` is `-84`, but `trunc(-83.125)` is `-83`. The contrast test catches this.
2. Contrast is limited to 254. What happens at 259?
   **Answer:** The denominator `255 * (259 - c)` becomes zero. Validating the range at the API boundary prevents a divide-by-zero.
3. Remove the LUT and compute per pixel. Measure both engines again. Which engine benefits more from the LUT?
   **Answer outline:** Both get faster. Report numbers from your own device; the point is that a better algorithm beats a language switch.

## Lesson 3 — Box blur (neighbourhood operation)

**Concepts:** passing `width`/`height`, validating `len == w × h × 4` with overflow-safe `u64`, separable filters, edge clamping, and temporary buffers.

A 2D box blur with radius `r` reads `(2r+1)²` pixels per output pixel. Running a horizontal pass and then a vertical pass reads `2 × (2r+1)` instead, and gives the same result for a box filter.

**Exercises**

1. Why does blur need `width`, when grayscale didn't?
   **Answer:** Grayscale treats every pixel independently, so a flat buffer is enough. Blur needs to know which bytes are vertical neighbours, and that requires the row stride `width × 4`.
2. Make each pass O(1) per pixel instead of O(r).
   **Answer outline:** Keep a running sum per row or column. When the window moves, add the entering pixel and subtract the leaving one. Edge clamping still applies. Then test that the output exactly equals the naive version for all radii 1–8 (differential test).
3. Why is a flat image unchanged by blur, and why is that a good property test?
   **Answer:** The average of identical values is that value, regardless of radius or edges. Invariants like this hold for every input, so they catch indexing bugs that fixed fixtures miss.
4. A 4000 × 3000 photo freezes the page when blur runs on the main thread. What do you change?
   **Answer:** Keep the kernel in a Worker, as this app does. Transfer the buffer (zero-copy) instead of cloning it. Consider downscaling for previews. For very large images, use `OffscreenCanvas` or WebGL/WebGPU, which can run a blur on the GPU far faster than any CPU loop.

## What to say in an interview

- Pixels are a flat `Uint8Array`, never per-pixel objects.
- Every copy in the pipeline is named: canvas → `getImageData` → transfer to the worker → copy into Wasm → copy back → transfer to the UI → `putImageData`.
- Parity comes first, timing second. Measure kernel and round-trip separately.
- Algorithmic wins (a LUT, a separable or sliding-window filter) usually beat a JS-versus-Wasm switch. Wasm helps most when a hot loop is already algorithmically good and runs many times.
