# 4. JavaScript API: load, link, and operate

**Level:** beginner to senior  
**Outcome:** load a module deliberately, satisfy imports, inspect exports, and manage memory and errors.

## The startup pipeline

It helps to treat loading as separate stages rather than one opaque “Wasm failed” event:

1. **Fetch:** the URL, status, CORS, and response body must be correct.
2. **Compile:** the bytes must be a valid module and use features supported by the host.
3. **Link:** each declared import must be supplied with a compatible value.
4. **Initialize and run:** start functions or exported functions may trap or throw.

This is why `validate()` is useful but not a complete health check: valid bytes can still have unresolved imports, and a successfully linked module can still fail when executed.

## Loading and compilation

| Question | Answer |
| --- | --- |
| What's the usual best browser loading path? | `WebAssembly.instantiateStreaming(fetch(url), imports)` streams, compiles, and instantiates. Serve a valid Wasm response with `application/wasm`. |
| When should I use `compile()`? | When you need a reusable compiled `Module`, to instantiate it with different imports, or to separate compilation from linking. It consumes bytes/BufferSource, not a streaming `Response`. |
| When is `compileStreaming()` useful? | When you want a compiled `Module` from a response but will instantiate it later or more than once. It also relies on a correctly served Wasm MIME type. |
| What does `instantiate()` return? | Given bytes, its promise resolves to an object containing `module` and `instance`; given a compiled `Module`, it resolves to an `Instance`. Be clear which overload you use. |
| What does `validate()` answer? | Whether supplied bytes form a valid Wasm module for the implementation. It does not prove imports will link or runtime execution will succeed. |
| What is `promising()`? | A newer interop facility for adapting async JavaScript imports to Wasm's synchronous calling conventions. Check browser/runtime support and the API's constraints before depending on it. |

- [`compile()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/compile_static)
- [`compileStreaming()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/compileStreaming_static)
- [`instantiate()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiate_static)
- [`instantiateStreaming()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static)
- [`promising()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/promising_static)
- [`validate()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/validate_static)

```js
const imports = {
  host: {
    log(value) {
      console.log("module says:", value);
    },
  },
};

try {
  const { module, instance } = await WebAssembly.instantiateStreaming(
    fetch("./module.wasm"),
    imports,
  );
  console.log(WebAssembly.Module.exports(module));
  console.log(instance.exports);
} catch (error) {
  // Show a useful user-facing message; preserve details for diagnostics.
  console.error("Wasm startup failed:", error);
}
```

The property structure in `imports` mirrors the module's import namespace and import name. If the Wasm import is `host.log`, then the object needs `imports.host.log`; a similarly named top-level function will not satisfy it. Use `WebAssembly.Module.imports(module)` to inspect what a built artifact actually requires.

## Core objects

### `WebAssembly.Module`

**Q: Is a Module stateful?**  
**A:** No; it represents compiled code and declarations. Instances carry runtime state. A module can be reused, including in workers, where platform transfer rules permit.

This distinction is useful for caching: compile once when practical, then instantiate with the imports and state required by each consumer. Reuse is safe only when the module's feature requirements, cache policy, and deployment version are also correct.

- [`Module()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Module/Module) constructs a module from bytes.
- [`Module.customSections()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Module/customSections_static) reads custom-section payloads (for example, tool metadata); it is not a way to execute those sections.
- [`Module.exports()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Module/exports_static) lists declared exports.
- [`Module.imports()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Module/imports_static) lists required imports so the host can diagnose link requirements before instantiation.

### `WebAssembly.Instance`

**Q: Why can instantiation fail even after compilation succeeds?**  
**A:** The host imports may be missing or have incompatible kinds/types. Compilation validates the module; linking verifies that the supplied import object matches it.

- [`Instance()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Instance/Instance) creates an instance with imports.
- [`Instance.exports`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Instance/exports) provides the callable functions and other exported values.

### Globals, memory, and tables

These objects are explicit parts of the module/host contract. A memory is byte-addressable storage, a table stores references, and a global is one typed value. They are not interchangeable containers.

| Object/member | Practical answer |
| --- | --- |
| [`Global()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Global/Global) | Creates a typed global; mutability is explicit. Use it where a Wasm global is the intended interface, not as a general JS object container. |
| [`Global.value`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Global/value) | Reads or sets a mutable global's value. |
| [`Global.valueOf()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Global/valueOf) | Converts the global wrapper to its primitive value. |
| [`Memory()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory/Memory) | Creates linear memory with initial/optional maximum pages; one page is 64 KiB. |
| [`Memory.buffer`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory/buffer) | Exposes bytes as `ArrayBuffer` or, for shared memory, `SharedArrayBuffer`; refresh views after growth. |
| [`Memory.grow()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Memory/grow) | Adds pages subject to the maximum. A successful grow can invalidate old non-shared JS views. |
| [`Table()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Table/Table) | Creates a typed growable collection of references, commonly function references. |
| [`Table.get()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Table/get) | Gets a reference by index. |
| [`Table.set()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Table/set) | Sets a compatible reference at an index. |
| [`Table.grow()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Table/grow) | Extends the table, subject to its declared maximum. |
| [`Table.length`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Table/length) | Returns the current number of entries. |

```js
const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
let bytes = new Uint8Array(memory.buffer);
bytes[0] = 42;

memory.grow(1);
bytes = new Uint8Array(memory.buffer); // Recreate the view after growth.
console.log(bytes[0]);
```

The typed-array view is a JavaScript window over the current memory buffer. If a Wasm call can grow memory, do not retain the old view indefinitely; reacquire `memory.buffer` and rebuild the view after that call.

### Exceptions and tags

**Q: How do Wasm exceptions differ from JavaScript exceptions?**  
**A:** Core Wasm exception handling uses typed tags and Wasm exception instructions. JavaScript's `try/catch` still catches API failures and propagated host exceptions, but do not assume every trap is a recoverable application exception.

- [`Tag()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Tag/Tag) creates a typed exception tag; [`Tag.type`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Tag/type) describes its argument types.
- [`Exception()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Exception/Exception) constructs a tagged exception.
- [`Exception.getArg()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Exception/getArg) reads a payload argument.
- [`Exception.is()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Exception/is) checks whether the exception has a given tag.
- [`Exception.stack`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Exception/stack) provides stack information where supported.
- [`Suspending()`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Suspending/Suspending) adapts a JS function for suspension-related interop; it is an advanced feature with runtime support constraints.

### Error classes

- [`CompileError`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/CompileError/CompileError): bytes could not be compiled as a valid module.
- [`LinkError`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/LinkError/LinkError): imports could not be matched or linked.
- [`RuntimeError`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/RuntimeError/RuntimeError): execution trapped or otherwise failed at runtime.
- [`SuspendError`](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/SuspendError/SuspendError): invalid/unsupported suspension operation.

Use the error stage to pick a remedy: a `CompileError` points toward bytes/features, a `LinkError` toward import shape/types, and a `RuntimeError` toward execution/input/invariants. Preserve the original exception in diagnostics; do not collapse these into a generic success-shaped fallback.

**Senior Q: How should telemetry classify a failed startup?**  
**A:** Preserve the stage (`fetch`, response/MIME, compile, link, start/runtime), error class, module/build identifier, and browser/runtime version. Do not log sensitive inputs or turn all failures into “module unavailable.”

## MDN reading

- [JavaScript API guide](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Using_the_JavaScript_API)
- [Loading and running](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)
- [JavaScript interface reference](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface)
