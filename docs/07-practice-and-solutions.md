# 7. Practical labs, answers, and production scenarios

**Level:** all levels  
**How to use:** attempt each lab before reading the answer. Build only the smallest artifact that demonstrates the behavior.

## A repeatable problem-solving method

For each exercise, write down the expected inputs, outputs, and failure cases before coding. Keep the host/module boundary small, then verify three separate things: the module is valid, imports link, and the computation returns the expected result. For senior interview answers, add how you would measure the user impact and safely deploy a change.

## Beginner lab: call a Wasm export

**Task:** Compile the WAT addition function in [Foundations](01-foundations.md), load it from a local server, and call it from JavaScript. Change the input so the answer is `-1`.

**Answer:** Pass `-4` and `3` to an `i32` function using `i32.add`. The result is `-1` under signed interpretation. Wasm's `i32` is a 32-bit bit pattern; signedness is determined by the operation or how a host interprets it.

**Debugging prompt:** The request succeeds but compilation reports an error.  
**Answer:** Check that the response body is actually Wasm bytes rather than an HTML page, then validate the `.wasm` with a tool and inspect the console's exception class.

**Why this is a good first incident drill:** HTTP success only says that a response arrived; it does not say the body is a valid Wasm binary. A server-side route can return an HTML 404 page with status 200, so inspect both headers and the first bytes of the response.

## Beginner lab: distinguish compile and link

**Task:** Export a `run` function that calls an imported `host.log`. Instantiate it once with the proper import and once without it. Predict outcomes.

**Answer:** The first module compiles and links, then logs when `run` is called. The second can compile but instantiation fails with a link error because the required import is absent.

## Intermediate lab: grow memory safely

**Task:** Write byte `99` to memory, grow memory by one page, then read it back through JavaScript.

**Answer:**

```js
const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
let view = new Uint8Array(memory.buffer);
view[0] = 99;
memory.grow(1);
view = new Uint8Array(memory.buffer);
console.log(view[0]); // 99
```

The old view must not be reused after non-shared memory growth.

## Intermediate lab: Rust input validation

**Task:** Use the Rust `mean` function from [the Rust guide](02-rust-to-wasm.md). Call it with an empty array and with `[1, 2, 3]`.

**Answer:** Empty input returns an explicit error; the non-empty average is `2`. A robust UI handles the error and does not silently substitute zero.

## Intermediate lab: Go target choice

**Task:** A Go program needs `document.getElementById`. Pick `js/wasm` or `wasip1/wasm` and explain.

**Answer:** Choose `js/wasm` for browser JavaScript host interop. WASI provides a system interface for a WASI runtime, not the browser DOM. The example in [the Go guide](03-go-to-wasm.md) uses `syscall/js`.

## Senior scenario: Wasm is slower in production

**Symptoms:** A numeric routine is faster in a local microbenchmark, but the page becomes slower on mobile.

**Question:** What do you investigate before rewriting the algorithm?

**Answer:**

1. Measure the user-visible flow on representative low-end devices.
2. Separate download/compile/startup time from steady-state execution.
3. Measure bytes copied and number of JS/Wasm calls.
4. Check build mode, caching, and actual input sizes.
5. Profile JavaScript and Wasm in the browser debugger.
6. Compare optimized JS and Wasm using the same datasets and correctness checks.
7. Keep the implementation that best meets latency, memory, bundle, and maintenance goals.

**How to present this in an interview:** distinguish cold-start from steady-state behavior, cite the representative device/input, state the baseline and percentile being compared, and give a threshold that would change your decision. “It was faster on my laptop” is not enough evidence for a production architecture change.

## Senior scenario: memory corruption-like wrong output

**Symptoms:** Output changes only after a large input or after a memory-growth event.

**Answer:** Audit pointer/length conversions, integer overflow in `offset + length`, stale JS typed-array views, buffer lifetime, and copies at the binding boundary. Add boundary tests around page growth and maximum input. Do not assume the source-language slice maps to a stable JS view.

## Senior scenario: startup works locally, fails behind CDN

**Symptoms:** Local dev server works; CDN deployment rejects streaming instantiation.

**Answer:** Compare CDN response status, `Content-Type: application/wasm`, compression/content encoding, cache key, CORS where cross-origin, and whether a fallback route returns HTML. Test the actual response body/headers. A deliberate ArrayBuffer path can be used for a hosting constraint, but it is not a substitute for diagnosing an invalid response.

## Senior scenario: untrusted third-party module

**Question:** What controls do you add before instantiating it?

**Answer:** Verify provenance and integrity, inspect declared imports, pass only least-privilege host capabilities, bound memory/CPU/work where the embedding permits, validate all host inputs/outputs, isolate execution as appropriate, and record a module version. A Wasm sandbox does not make an untrusted module harmless.

## Interview answer checklist

When asked to design or troubleshoot a Wasm integration, cover these points in order:

1. **Host and target:** browser JavaScript, Node.js, or a specific WASI runtime?
2. **Interface:** imports, exports, value types, and how strings/arrays are encoded.
3. **Ownership:** who allocates, mutates, frees, or retains memory and callbacks?
4. **Failure model:** fetch, compile, link, initialization, and runtime failures.
5. **Evidence:** correctness tests, representative performance data, supported features, and artifact size.
6. **Operations:** versioning, integrity, telemetry, rollout, and rollback.

The strongest answers state assumptions and say how they would verify them in the generated artifact and deployed runtime.

## Final review questions

1. Can you explain module versus instance without saying “they are the same file”?  
   **Answer:** A module is compiled code/declarations; an instance adds imports and state.
2. Does `validate(bytes)` guarantee that an instance will work?  
   **Answer:** No; linking and runtime behavior are separate.
3. Is `instantiateStreaming()` a promise-based JavaScript wrapper around an ES module import?  
   **Answer:** No; it consumes a Wasm `Response` and returns a result containing the Wasm module and instance.
4. Is Wasm inherently faster for string-heavy UI code?  
   **Answer:** No; conversions, copying, and boundary calls may dominate.
5. Can one build target satisfy browser DOM imports and WASI system imports without changes?  
   **Answer:** No; they are different embeddings and import environments.

## Primary reading and scope

- [MDN WebAssembly Guides](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides)
- [MDN JavaScript API reference](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface)
- [MDN core reference](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference)
- [MDN SIMD reference](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/SIMD)
- [Go WebAssembly wiki](https://go.dev/wiki/WebAssembly)
