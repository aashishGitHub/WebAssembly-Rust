# Learn WebAssembly with Rust (and Go)

A practical, question-and-answer workbook for learning WebAssembly from first principles through production engineering. It follows the supplied MDN learning pages and reference pages, with Rust as the main hands-on path and a Go comparison.

## Learning route

0. **New to Rust?** — Start with [Rust Basics](docs/rust-basics/README.md): 14 short lessons on syntax and key terms. Each one compares the topic with Go and TypeScript and comes with runnable examples and exercises.
1. **Beginner** — Read [Foundations](docs/01-foundations.md). Learn what Wasm is, how it fits beside JavaScript, and how a module is loaded.
2. **Intermediate** — Build the browser examples in [Rust](docs/02-rust-to-wasm.md) and compare them with [Go](docs/03-go-to-wasm.md). Then work through the [JavaScript API](docs/04-javascript-api.md).
3. **Senior** — Use the [WAT and core reference](docs/05-wat-and-core-reference.md), [SIMD and advanced topics](docs/06-simd-and-advanced.md), [practice labs and solutions](docs/07-practice-and-solutions.md), and the [project-based senior interview questions](docs/08-project-based-senior-interview.md).
4. **Staff / architect** — Work through the tiered [question bank](docs/questions/README.md), including the production incident playbook, frontend system design, and staff-engineer preparation.
5. **Data-heavy UI** — Read the [UI questions](docs/ui-questions/README.md). They start with a review of these demos' components (charts, grids, workers, accessibility and states, with fixes), then give tiered Q&A on 12 UI topics, including industry use cases.

Each level contains questions, direct answers, practical tasks, and realistic failure modes. The low-level reference is deliberately concise: it accounts for each supplied MDN reference topic without reproducing MDN text.

## From first principles to senior-level answers

The workbook assumes you are new to Wasm, but it is designed to help you explain engineering decisions at a senior interview:

1. Start with the problem and host: browser UI, browser computation, or a WASI workload.
2. Explain the boundary: what is imported/exported, what data crosses it, and who owns each memory/resource.
3. Build the smallest working path and prove correctness with representative and edge-case inputs.
4. Measure the end-to-end user experience, not just a tight function loop.
5. Discuss deployment, observability, compatibility, security, and how you would roll back.

When a reference entry is brief, use its linked MDN page for exact instruction semantics. The workbook explains how to reason about those instructions in an application; it is not a substitute for the specification or browser compatibility tables.

## Prerequisites and tools

- Beginner labs assume basic programming and command-line familiarity.
- Rust browser labs use stable Rust, `wasm-pack`, a browser, and a local HTTP server.
- Go browser labs use a Go installation and the matching Go runtime support file `wasm_exec.js`.
- JavaScript examples use browser APIs. Serve `.wasm` over HTTP; opening the HTML as a `file:` URL is not equivalent.
- Use current versions of the toolchains and check their official documentation when a target or command differs.
- You do not need to memorize binary opcodes. Learn to inspect imports/exports, understand the boundary, and find exact semantics when debugging.

## Rust or Go?

Both can produce WebAssembly. For a Rust library called from an existing browser app, `wasm-bindgen` plus `wasm-pack` is a common ergonomic route with generated JavaScript glue. Go supports `GOOS=js GOARCH=wasm` for a browser/JavaScript host, using the Go runtime support file, and `GOOS=wasip1 GOARCH=wasm` for a WASI host. These are different host environments, not interchangeable builds. Go's runtime and browser glue also affect artifact size and startup cost; measure the actual application rather than assuming Wasm is faster.

| Goal | Starting point |
| --- | --- |
| Reuse a compact computation from a JavaScript UI | Rust guide |
| Bring Go application logic to a browser | Go `js/wasm` guide |
| Run command-line/server modules in a WASI runtime | Go `wasip1/wasm` or a WASI-capable Rust build |
| Manipulate the DOM | Keep UI coordination in JavaScript unless the whole app is intentionally built around another language's bindings |

## Source map

This workbook is an original study guide, not a replacement for normative specifications or up-to-date compatibility data. Its topic map follows:

- [MDN WebAssembly overview](https://developer.mozilla.org/en-US/docs/WebAssembly)
- [MDN Guides](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides), [Concepts](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts), [Rust to Wasm](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Rust_to_Wasm), [JavaScript API guide](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Using_the_JavaScript_API), and [loading and running](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Loading_and_running)
- [MDN WebAssembly Reference](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference), [JavaScript interface](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface), [value types](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Value_types), and [definitions](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/Definitions)
- [Go WebAssembly wiki](https://go.dev/wiki/WebAssembly) for Go-specific host targets; it is separate from MDN's browser API documentation.

## Runnable portfolio demos

The repository includes three standalone Rust/WebAssembly browser apps. Each runs equivalent JavaScript and Wasm work in a Web Worker and checks that both produce the same results:

| Demo | Level | What it shows |
| --- | --- | --- |
| [Image lab](demos/learning-image/README.md) + [lessons](demos/learning-image/LESSONS.md) | Beginner → mid | Grayscale, brightness/contrast (lookup table), and separable box blur, each with exercises and answers |
| [Clinical operations dashboard](demos/clinical-ops/README.md) | Senior | Worker-owned Wasm state, 42-combination pre-aggregation, filtered-index paging, and a toggle between hand-built SVG and ECharts + TanStack Virtual |
| [Frontend analytics showcase](demos/frontend-analytics/README.md) | Senior → architect | Market ticks (ECharts + TanStack Table), telemetry LTTB (uPlot), CSV pivot (AG Grid + Recharts), log search (TanStack Virtual), and geo binning (ECharts) |

All data is synthetic, and the clinical dashboard is not a clinical decision-support system. See the [demo guide](demos/README.md) for setup and benchmark notes.

## Learning roadmap

| Phase | Read | Build / run | Interview practice |
| --- | --- | --- | --- |
| 1. Foundations | [Foundations](docs/01-foundations.md), [Rust to Wasm](docs/02-rust-to-wasm.md) | Image lab, lesson 1 | [Q01 Rust essentials](docs/questions/01-rust-essentials-for-wasm.md), [Q02 boundaries](docs/questions/02-wasm-bindgen-and-boundaries.md) |
| 2. Boundaries & memory | [JavaScript API](docs/04-javascript-api.md), [WAT reference](docs/05-wat-and-core-reference.md) | Image lab, lessons 2–3 | [Q03 memory](docs/questions/03-memory-and-data-layout.md), [Q04 workers](docs/questions/04-workers-and-concurrency.md) |
| 3. Data-heavy UI | [SIMD and advanced](docs/06-simd-and-advanced.md) | Clinical dashboard | [Q05 charts](docs/questions/05-charts-at-scale.md), [Q06 tables](docs/questions/06-tables-and-grids-at-scale.md), [Q07 parsing/search](docs/questions/07-parsing-search-and-text.md) |
| 4. Senior engineering | [Project-based senior Q&A](docs/08-project-based-senior-interview.md) | Frontend analytics showcase | [Q08 performance](docs/questions/08-performance-and-benchmarking.md), [Q09 testing](docs/questions/09-testing-and-quality.md), [Q10 deployment](docs/questions/10-deployment-and-security.md), [Q11 when not to](docs/questions/11-when-not-to-use-wasm.md) |
| 5. Staff / architect | [Practice labs](docs/07-practice-and-solutions.md) | Extend a showcase scenario end to end | [Incident playbook](docs/questions/12-production-incident-playbook.md), [System design](docs/questions/13-frontend-system-design-architect.md), [Staff prep](docs/questions/14-staff-engineer-preparation.md), [Question index](docs/questions/15-modern-interview-question-index.md) |

The full [question bank](docs/questions/README.md) tiers every topic as Beginner, Mid, Senior, and Architect, and includes production scenarios.

## Verify without installing anything

```powershell
node scripts/check.mjs
```

This needs only Node 22.6+. It checks JSON, local Markdown links, code fences, and that Rust and TypeScript agree on shared layout constants. It then runs every demo's Node test suite. Rust unit tests (`cargo test`) and browser builds (`npm run build`) need a machine with those toolchains.

## How to use each Q&A

Try to predict the answer or outcome before reading it. For code exercises, run the smallest example, inspect its imports/exports, then introduce one failure at a time. Senior-level answers emphasize trade-offs and evidence to gather, not a single universal design.

For interview practice, answer in layers: give a plain-language definition, describe a concrete example, name a failure mode, and explain what you would measure or verify in production. This demonstrates both fundamentals and engineering judgment.
