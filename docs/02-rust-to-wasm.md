# 2. Rust to WebAssembly

**Level:** beginner to senior  
**Outcome:** compile a small Rust library for a browser, call it from JavaScript, and diagnose common integration problems.

For complete runnable examples, continue with the [image-processing learning demo](../demos/learning-image/README.md) and then the [clinical-operations showcase](../demos/clinical-ops/README.md). They build on this guide's Rust-to-JavaScript boundary and add worker isolation and measured JS/Wasm comparisons.

## What you are building

The browser remains responsible for the page and click event. Rust receives a numeric slice, validates it, computes a result, and returns it through generated bindings. This split is intentional: it makes the boundary explicit and avoids moving DOM work into a low-level module before there is evidence that doing so helps.

## Browser library: a checked calculation

Create a Rust library:

```toml
# Cargo.toml
[package]
name = "wasm-learning"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
wasm-bindgen = "0.2"
```

```rust
// src/lib.rs
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn mean(values: &[f64]) -> Result<f64, JsValue> {
    if values.is_empty() {
        return Err(JsValue::from_str("values must not be empty"));
    }
    if values.iter().any(|value| !value.is_finite()) {
        return Err(JsValue::from_str("values must all be finite"));
    }

    Ok(values.iter().sum::<f64>() / values.len() as f64)
}
```

Build the browser package:

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
wasm-pack build --target web
```

Create `index.html` beside the generated `pkg` directory:

```html
<!doctype html>
<meta charset="utf-8">
<button id="run">Calculate</button>
<output id="result"></output>
<script type="module">
  import init, { mean } from "./pkg/wasm_learning.js";

  await init();
  document.querySelector("#run").addEventListener("click", () => {
    try {
      document.querySelector("#result").textContent =
        String(mean(new Float64Array([2, 4, 6])));
    } catch (error) {
      document.querySelector("#result").textContent = String(error);
    }
  });
</script>
```

Serve the directory over HTTP (for example, `python -m http.server 8000`) and open `http://localhost:8000/`. Use the browser console and Network panel when something fails.

### Read the Rust example step by step

- `wasm-bindgen` supplies attributes and glue generation; it is not part of the core Wasm instruction set.
- `#[wasm_bindgen]` marks a Rust item for the JS-facing interface.
- `&[f64]` is a borrowed slice at the Rust level. The binding layer adapts JavaScript input to the Rust view; for large arrays, check whether the chosen interface copies data and benchmark that transfer.
- `Result<f64, JsValue>` makes invalid input explicit across the boundary. It prevents empty input from looking like a valid zero result.
- `crate-type = ["cdylib"]` configures the library artifact expected by the browser packaging flow; `wasm-pack` then invokes the binding tooling and creates the JS package.
- The `web` target expects explicit browser initialization with `await init()`. Keep the generated JS and Wasm from the same build.

## Questions and answers

**Q: Why `cdylib`?**  
**A:** It asks Cargo to produce a dynamic system library artifact suitable for the WebAssembly packaging workflow. `wasm-pack` and `wasm-bindgen` produce the JavaScript-facing package and glue.

**Q: Why does JavaScript import a generated `.js` file instead of only `.wasm`?**  
**A:** The generated glue handles the binding ABI, initialization, and conversions that are not plain core Wasm values. It must be kept with the matching Wasm artifact.

**Q: Why return `Result` instead of silently returning `0`?**  
**A:** Empty input is invalid for a mean. Propagating an explicit error avoids a plausible but incorrect result; JavaScript can handle the thrown/rejected binding error at the UI boundary.

**Q: Can a Rust `&str`, `Vec<T>`, or arbitrary struct cross the Wasm boundary directly?**  
**A:** Not as native core Wasm values. Bindings translate supported types, often allocating/copying data or using handles. Inspect generated binding behavior and measure large transfers.

**Q: What is the difference between `wasm32-unknown-unknown` and “browser Wasm”?**  
**A:** The Rust target emits a Wasm artifact without a specific operating-system host. Browser compatibility and JavaScript bindings come from the APIs/imports you use and packaging such as `wasm-bindgen`; the target triple by itself does not create DOM access.

**Q: How do I make a whole Rust web application?**  
**A:** Frameworks exist, but this workbook starts with a Rust library in an existing JS app because it exposes the boundary and keeps browser APIs visible. A whole-app framework is a separate architectural choice.

## Production debugging checklist

1. Check the browser Network panel: correct URL, status, MIME type, and no HTML error page returned as `.wasm`.
2. Check JS/Wasm generated files are from the same build.
3. Distinguish compilation errors from import/link errors and runtime traps.
4. Reproduce input edge cases in Rust unit tests and browser integration tests.
5. Profile before optimizing; count boundary calls and bytes copied.
6. Build release artifacts for measurement. Debug and release performance differ.

For a senior-level incident response, capture a minimal reproduction, preserve the exact artifact and toolchain versions, identify which stage failed, and add a regression test at that same boundary. Avoid “fixing” a runtime trap by silently substituting a default value.

## Practice

1. Add `variance(values)` with the same validation. **Answer outline:** compute the mean once, then average squared differences; test empty, non-finite, and one-element inputs.
2. Add a maximum input length for an untrusted upload. **Answer outline:** make the limit explicit in the API and return a visible error before expensive work; do not rely on an allocation failure as validation.
3. Replace the JS `try/catch` with an error display that preserves useful context. **Answer outline:** catch at the UI boundary, log diagnostic detail appropriately, and show a safe actionable message.

## MDN reading

- [Compiling from Rust to WebAssembly](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Rust_to_Wasm)
- [Exported WebAssembly functions](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Exported_functions)
- [JavaScript API guide](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Using_the_JavaScript_API)
