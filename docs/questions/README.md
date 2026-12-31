# WebAssembly + Rust Frontend Question Bank

A practical, code-first question bank for someone who is new to Rust/WebAssembly but is preparing for a **senior frontend / WebAssembly** role. The questions focus on the places where Rust compiled to Wasm genuinely helps a frontend — large datasets, charts, tables, parsing, search, image processing, geospatial binning, financial tick aggregation and telemetry downsampling — and they are equally honest about where it does **not** help.

## How to use this bank

1. **Predict first.** Read the question, cover the answer, and write down (or say out loud) what you think. Only then read the answer. The gap between your prediction and the answer is what you are actually learning.
2. **Type the code.** Do not copy-paste. Re-typing the small snippets builds the muscle memory interviewers look for in live-coding rounds.
3. **Explain the trade-off.** For every Senior question, practise a 60–90 second spoken answer that covers *what you would measure*, *what could go wrong*, and *what you would choose instead*.
4. **Do the practice exercises.** Each file ends with three exercises and answer outlines. Attempt them before reading the outline.
5. **Connect to the repo.** Use the table below to jump to related demos and docs in this repository and see the ideas applied.

Each topic file has four tiers — **Beginner**, **Mid level**, **Senior** and **Architect** — with 5–8 questions per tier, followed by **Production scenarios** (real incidents: situation → first 15 minutes → root-cause candidates → fix and prevention → what interviewers listen for), practice exercises and further reading. Questions marked **⭐ Frequently asked** are the five most common interview questions in each file — do those first if you are short on preparation time.

> **Companion bank — UI layer:** [UI questions](../ui-questions/README.md) reviews this repo's chart, grid and worker components and covers React state, chart wrappers, virtualization, async UI, accessibility, performance, design systems, testing, UI states, security, i18n and industry use cases from Beginner to Architect.

## How tiers map to roles

| Tier | Target role | What is expected |
|------|-------------|------------------|
| Beginner | Junior / entry-level | Correct concepts and small, working code |
| Mid level | Mid-level SDE | Working implementations, debugging, practical trade-offs |
| Senior | Senior engineer | Design, measurement, failure modes, owning a feature end to end |
| Architect | Staff / principal / architect | Cross-team decisions: build vs buy, standards, versioning, governance, migration, cost/risk, budgets |

## Recommended study order

1. [01 — Rust essentials for Wasm](01-rust-essentials-for-wasm.md)
2. [02 — wasm-bindgen and the JS/Wasm boundary](02-wasm-bindgen-and-boundaries.md)
3. [03 — Memory and data layout](03-memory-and-data-layout.md)
4. [04 — Workers and concurrency](04-workers-and-concurrency.md)
5. [05 — Charts at scale](05-charts-at-scale.md)
6. [06 — Tables and grids at scale](06-tables-and-grids-at-scale.md)
7. [07 — Parsing, search and text](07-parsing-search-and-text.md)
8. [08 — Performance and benchmarking](08-performance-and-benchmarking.md)
9. [09 — Testing and quality](09-testing-and-quality.md)
10. [10 — Deployment and security](10-deployment-and-security.md)
11. [11 — When NOT to use Wasm](11-when-not-to-use-wasm.md)
12. [12 — Production incident playbook](12-production-incident-playbook.md)
13. [13 — Frontend system design (architect)](13-frontend-system-design-architect.md)
14. [14 — Staff engineer preparation](14-staff-engineer-preparation.md)
15. [15 — Modern interview question index](15-modern-interview-question-index.md)

Tip: read file 11 early as well (after file 02). Knowing when *not* to reach for Wasm is one of the strongest senior signals in an interview. Files 12–15 build on all earlier files: use them for incident drills, system-design rounds and staff-level preparation.

## Topic → related repository code

| # | Topic file | Related repo code / docs |
|---|------------|--------------------------|
| 01 | [Rust essentials for Wasm](01-rust-essentials-for-wasm.md) | [Rust to Wasm guide](../02-rust-to-wasm.md), [learning-image demo](../../demos/learning-image/README.md) |
| 02 | [wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md) | [Rust to Wasm guide](../02-rust-to-wasm.md), [JavaScript API](../04-javascript-api.md), [learning-image demo](../../demos/learning-image/README.md) |
| 03 | [Memory and data layout](03-memory-and-data-layout.md) | [JavaScript API](../04-javascript-api.md), [clinical-ops demo](../../demos/clinical-ops/README.md) |
| 04 | [Workers and concurrency](04-workers-and-concurrency.md) | [SIMD and advanced](../06-simd-and-advanced.md), [clinical-ops demo](../../demos/clinical-ops/README.md) |
| 05 | [Charts at scale](05-charts-at-scale.md) | [frontend-analytics demo](../../demos/frontend-analytics/README.md), [project-based senior interview](../08-project-based-senior-interview.md) |
| 06 | [Tables and grids at scale](06-tables-and-grids-at-scale.md) | [frontend-analytics demo](../../demos/frontend-analytics/README.md), [clinical-ops demo](../../demos/clinical-ops/README.md) |
| 07 | [Parsing, search and text](07-parsing-search-and-text.md) | [clinical-ops demo](../../demos/clinical-ops/README.md), [Rust to Wasm guide](../02-rust-to-wasm.md) |
| 08 | [Performance and benchmarking](08-performance-and-benchmarking.md) | [SIMD and advanced](../06-simd-and-advanced.md), [learning-image demo](../../demos/learning-image/README.md) |
| 09 | [Testing and quality](09-testing-and-quality.md) | [project-based senior interview](../08-project-based-senior-interview.md), [clinical-ops demo](../../demos/clinical-ops/README.md) |
| 10 | [Deployment and security](10-deployment-and-security.md) | [JavaScript API](../04-javascript-api.md), [Rust to Wasm guide](../02-rust-to-wasm.md) |
| 11 | [When NOT to use Wasm](11-when-not-to-use-wasm.md) | [project-based senior interview](../08-project-based-senior-interview.md), [frontend-analytics demo](../../demos/frontend-analytics/README.md) |
| 12 | [Production incident playbook](12-production-incident-playbook.md) | Production scenarios in files 01–11, [clinical-ops demo](../../demos/clinical-ops/README.md) |
| 13 | [Frontend system design (architect)](13-frontend-system-design-architect.md) | [project-based senior interview](../08-project-based-senior-interview.md), [frontend-analytics demo](../../demos/frontend-analytics/README.md) |
| 14 | [Staff engineer preparation](14-staff-engineer-preparation.md) | Architect tiers in files 01–11, [project-based senior interview](../08-project-based-senior-interview.md) |
| 15 | [Modern interview question index](15-modern-interview-question-index.md) | ⭐ Frequently asked questions across files 01–11 |

> The [frontend-analytics demo](../../demos/frontend-analytics/README.md) implements the chart, table, parsing, search, and geospatial patterns discussed here. Its JS/Rust kernels and library adapters are covered by tests you can run with `node scripts/check.mjs` from the repository root.

## Conventions used in the answers

- Rust examples target `wasm32-unknown-unknown` with `wasm-bindgen` unless stated otherwise.
- TypeScript examples assume an ES module build (Vite or similar) and the output of `wasm-pack build --target web` or `--target bundler`.
- Shell examples use PowerShell syntax because this repository is developed on Windows.
- All data in examples is **synthetic**. Never paste real patient, customer or trading data into a demo.
