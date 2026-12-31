# 1. Foundations: what WebAssembly is

**Level:** beginner, with a senior design checkpoint  
**Outcome:** explain the module/instance model and choose a sensible boundary between JavaScript and Wasm.

## A mental model before the vocabulary

Think of Wasm as a portable program format executed by a host. A compiler turns source code into a module; the host validates and compiles that module, supplies explicitly requested imports, creates an instance, and then calls exports. In a browser, JavaScript commonly acts as the host-side coordinator. This is a useful debugging sequence too: **fetch → compile/validate → link imports → initialize → call → inspect runtime behavior**.

Wasm's core instructions use typed values and a stack-based execution model. A compiler normally hides those details, but they become useful when reading WAT or diagnosing a trap. For example, an integer addition consumes two `i32` values from the stack and leaves one result.

## Questions and answers

### Beginner

**Q: What is WebAssembly (Wasm)?**  
**A:** A portable, validated binary instruction format and execution environment. Most developers compile a language such as Rust, C, or Go to Wasm instead of writing the binary by hand. Its readable text notation is WAT. “Portable” means the format is designed to run consistently across conforming hosts; it does not mean every module's imports are available in every host.

**Q: Does Wasm replace JavaScript?**  
**A:** No. JavaScript remains the convenient browser integration layer for DOM, events, networking, and UI. Wasm is a useful target for particular computation or for applications already written in another language. Crossing the language boundary has a cost, so a small hot function is a better first experiment than moving the whole UI.

**Q: What is meant by “near-native”?**  
**A:** Wasm is designed for efficient execution, but end-to-end speed depends on download size, compilation, startup, memory copies, host calls, and the workload. Benchmark the complete user-visible path against optimized JavaScript.

**Q: What are the four key JavaScript API concepts?**

| Concept | Meaning | Analogy |
| --- | --- | --- |
| `WebAssembly.Module` | Compiled, stateless module; describes imports and exports | A reusable program image |
| `WebAssembly.Instance` | A module connected to imports and runtime state | One running copy |
| `WebAssembly.Memory` | Growable linear byte memory | A bounded byte array |
| `WebAssembly.Table` | Typed references, commonly function references | An indirect-callable reference array |

The analogy is deliberately imperfect: a `Module` is code/declarations, while an `Instance` carries the state and imports needed for one execution context. Memory holds bytes; a table holds typed references that cannot be represented as arbitrary raw bytes.

**Q: Is a module the same thing as an instance?**  
**A:** No. A compiled module can be instantiated more than once with different imports and state. Instances expose callable exports.

**Q: What is linear memory?**  
**A:** A contiguous byte range visible to a module. Wasm instructions load and store values at offsets. It is not JavaScript's object heap and does not directly contain JavaScript objects or strings as JS values. A language binding may encode a string into bytes and pass a pointer/length pair; the encoding, allocation, lifetime, and copying rules depend on that toolchain.

**Q: Is Wasm automatically secure because it is sandboxed?**  
**A:** The execution model constrains memory access to module memories and requires explicit imports for host capabilities. The embedding still grants authority through imports, and logic bugs, denial-of-service, unsafe parsers, and supply-chain risks remain. Apply normal input validation, quotas, and dependency review.

### Intermediate

**Q: How does JavaScript call Wasm and how can Wasm call JavaScript?**  
**A:** JavaScript passes an import object while instantiating. Wasm calls those imported functions. JavaScript calls functions and reads values exported by the resulting instance. Toolchains such as `wasm-bindgen` can generate higher-level string/object glue.

**Q: What changes when memory grows?**  
**A:** Memory grows in 64-KiB pages. In JavaScript, a non-shared memory's previous `ArrayBuffer` view is detached after successful growth; create fresh typed-array views from `memory.buffer` after a call that may grow memory.

**Q: Why do browsers need `.wasm` served with `application/wasm`?**  
**A:** `WebAssembly.instantiateStreaming()` compiles directly from a streamed `Response` and checks the response MIME type. Misconfigured servers commonly cause a `TypeError`. Fix the server's content type; a deliberate ArrayBuffer fallback can help older or misconfigured hosting, but should not hide unrelated failures.

**Q: What is the difference between browser Wasm and WASI?**  
**A:** Browser Wasm runs under a browser embedding and accesses browser capabilities through Web APIs/imports. WASI modules target a standardized system-interface API provided by a WASI runtime. A `.wasm` file alone does not identify which imports/host it needs.

### Senior checkpoint

**Q: A team proposes rewriting all frontend code in Wasm because an arithmetic microbenchmark is faster. What do you ask for?**  
**A:** Ask for an end-to-end benchmark including download/compile/startup, serialization and copies, host-boundary calls, memory use, low-end devices, and maintainability. Identify the real bottleneck with profiling. Keep DOM-heavy orchestration in JavaScript unless measurements justify moving it.

**Interview follow-up: what does a strong answer sound like?**  
Start by clarifying the user-visible objective (for example, reducing image-processing latency). Then propose a baseline and representative workload, identify likely boundary costs, and compare optimized JavaScript against Wasm on target devices. Finish with a decision criterion such as p95 interaction latency and bundle budget, plus a rollout/rollback plan. Avoid claiming Wasm is always faster.

## First JavaScript-only exercise

This uses a tiny module directly in WAT so the boundary is visible. Save as `add.wat`, compile it with WABT (`wat2wasm add.wat -o add.wasm`), and serve both files from a local HTTP server.

```wat
(module
  (func (export "add") (param i32 i32) (result i32)
    local.get 0
    local.get 1
    i32.add))
```

```js
const { instance } = await WebAssembly.instantiateStreaming(
  fetch("./add.wasm"),
);
console.log(instance.exports.add(20, 22)); // 42
```

**Exercise:** Change the export to accept three integers. What must change in the Wasm function type and JavaScript call?  
**Answer:** Add a third `(param i32)` and use `local.get 2`; pass three JS numbers. Wasm validates calls against the function signature.

**What this exercise teaches:** the export name is the host-facing symbol, the signature is checked, and JavaScript sees a callable wrapper. The tiny arithmetic body is not where most real integrations become difficult; the data representation and lifecycle usually matter more.

## MDN reading

- [WebAssembly overview](https://developer.mozilla.org/en-US/docs/WebAssembly)
- [Guides](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides)
- [Concepts](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts)
- [Compiling new C/C++](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/C_to_Wasm) and [existing C](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Existing_C_to_Wasm)
