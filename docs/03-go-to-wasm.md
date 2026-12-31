# 3. Go to WebAssembly

**Level:** beginner to senior  
**Outcome:** understand that Go supports Wasm, identify the browser and WASI targets, and run a small browser program.

## What the Go browser target means

`js/wasm` is a Go port whose host is JavaScript. It is not simply a small standalone function module: Go's runtime support is part of startup and provides the JS bridge. The HTML starts that runtime, and `syscall/js` lets Go inspect and call JavaScript values. This is a different integration shape from a Rust library whose generated exports are called from JS.

## Browser target (`js/wasm`)

Go's `js/wasm` target runs through JavaScript and Go's browser support file. Keep `wasm_exec.js` from the same Go installation/version as the compiler.

```go
// main.go
package main

import (
	"syscall/js"
)

func main() {
	document := js.Global().Get("document")
	button := document.Call("getElementById", "run")
	output := document.Call("getElementById", "result")

	callback := js.FuncOf(func(this js.Value, args []js.Value) any {
		output.Set("textContent", "Hello from Go/Wasm")
		return nil
	})
	button.Call("addEventListener", "click", callback)

	// Keep the Go program and callback alive while the page is open.
	select {}
}
```

Build from a Go module/package containing `package main`:

```powershell
$env:GOOS = "js"
$env:GOARCH = "wasm"
go build -o main.wasm .
Copy-Item (Join-Path (go env GOROOT) "lib\wasm\wasm_exec.js") .
```

```html
<!doctype html>
<meta charset="utf-8">
<button id="run">Run</button>
<output id="result"></output>
<script src="./wasm_exec.js"></script>
<script>
  const go = new Go();
  WebAssembly.instantiateStreaming(fetch("./main.wasm"), go.importObject)
    .then(({ instance }) => go.run(instance))
    .catch((error) => console.error("Could not start Go/Wasm:", error));
</script>
```

Serve the files over HTTP. For production, handle startup errors in the application UI, not only in the console. Go callbacks retained for later events need an appropriate lifetime; release callbacks with `js.Func.Release()` when they are no longer used.

### Read the Go example step by step

- `js.Global()` returns the JavaScript global object; from a browser page that is normally `window`/`globalThis`.
- `Get` reads a JS property, while `Call` invokes a JS method. These are dynamic operations, so validate assumptions at the boundary when values come from outside your program.
- `js.FuncOf` wraps a Go callback so JavaScript can call it later. Keep the `js.Func` alive while the listener is registered, then remove the listener and release the function during teardown.
- `select {}` blocks the Go `main` goroutine so the program remains alive for events. A production app should define how it shuts down or navigates rather than treating a permanent block as a complete lifecycle strategy.
- `go.run(instance)` starts the Go runtime; it is asynchronous in this browser integration. Add explicit UI states for loading, ready, and failure.

## WASI target

Go's `GOOS=wasip1 GOARCH=wasm` target is for a WASI Preview 1 host/runtime, not for calling `document` in a browser. Build only after checking the Go version and the WASI runtime's supported imports. The browser `js/wasm` example above is not a WASI program.

At the systems-design level, identify the host contract before choosing a target: available imports, filesystem/network permissions, lifecycle, and deployment runtime. A binary that compiles is not necessarily runnable in an arbitrary Wasm host.

## Questions and answers

**Q: Can WebAssembly be done with Go?**  
**A:** Yes. Go can compile programs to Wasm. In browsers, the `js/wasm` target uses JavaScript host support and `wasm_exec.js`; for a WASI runtime, use the appropriate WASI target. Choose based on the host APIs and runtime requirements.

**Q: Is Go a drop-in alternative to Rust's browser bindings?**  
**A:** No. The language, runtime, interoperability model, artifact size, startup profile, and tooling differ. Rust's `wasm-bindgen` provides generated high-level bindings; Go's browser route uses its JS runtime support and `syscall/js`. Benchmark and evaluate the ecosystem needed by the project.

**Q: Why does the sample block with `select {}`?**  
**A:** The Go program must remain alive for registered callbacks to run. A real app needs a deliberate lifecycle/shutdown design rather than an unexplained permanent block.

**Q: Why must `wasm_exec.js` match the compiler version?**  
**A:** The support runtime is version-coupled to the Go-produced module. A mismatch can cause startup/runtime failures even if the `.wasm` downloaded successfully.

**Q: Can I compile an arbitrary Go package and load it as a library?**  
**A:** The standard browser execution workflow builds a `main` package. For reusable functionality, structure packages under a `main` entry point or use a project-specific embedding/export approach.

## Practical comparison

| Concern | Rust browser library | Go browser program |
| --- | --- | --- |
| Common browser path | `wasm-pack` + generated JS bindings | `GOOS=js GOARCH=wasm` + `wasm_exec.js` |
| Interop | Generated binding ABI; convenient exported functions | `syscall/js` values/calls in a Go program |
| App shape | Commonly a library called by existing JS | Commonly a Go `main` program started by JS |
| Host choice | Browser bindings or a separate WASI build | Browser `js/wasm` or separate `wasip1/wasm` build |
| Decision criterion | Types, dependencies, performance, team expertise | Same, plus Go runtime/startup/interop trade-offs |

In an interview, explain the comparison with the workload in mind. For example: if a team already has a Go service library, test whether the browser target's runtime and JS integration meet bundle and startup budgets. If the goal is a small function imported into a JavaScript product, compare that cost against a Rust library binding and optimized JS. The language name alone is not a performance result.

## Troubleshooting exercises

**Scenario:** `instantiateStreaming` rejects with a MIME-type error.  
**Answer:** Inspect the response headers. Serve `.wasm` as `application/wasm`; don't rename or return an HTML fallback body.

**Scenario:** The browser reports a missing `Go` constructor.  
**Answer:** Verify `wasm_exec.js` loads before the startup script and inspect its Network/Console errors.

**Scenario:** A callback stops firing after `main` returns.  
**Answer:** Keep the Go runtime alive for the callback lifecycle and retain the `js.Func`; release it only after removing its listener.

## Sources

- [Go WebAssembly wiki](https://go.dev/wiki/WebAssembly)
- [Go `syscall/js` package](https://pkg.go.dev/syscall/js)
- [MDN WebAssembly concepts](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts)
- [MDN loading and running](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)
