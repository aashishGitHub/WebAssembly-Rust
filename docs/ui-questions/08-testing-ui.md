# 08 — Testing Data-Heavy UI

The hard bugs in data-heavy UIs aren't "the button is the wrong colour". They're wrong numbers, stale data, race conditions and leaks. This file covers a testing strategy that catches those cheaply. Testing Wasm kernels is covered in [Q09 Testing and quality](../questions/09-testing-and-quality.md).

**Prerequisites:** any test runner. [← Design system](07-design-system-and-theming.md) · [Index](README.md) · [Next: States →](09-error-loading-empty-states.md)

---

## Beginner

### Q1. What is the testing pyramid for a data UI? ⭐
- **Many** fast unit tests for pure logic: adapters, formatters, paging helpers, reducers.
- **Some** component tests: render, interact, check the visible output.
- **A few** end-to-end tests: a real browser, worker and Wasm, covering the key flows.
- **Plus** visual regression for charts and performance checks for budgets.

### Q2. Why extract pure functions from components?
Pure functions such as `pagesForRange`, `evictPages`, `loadPageOnce` and `toTrendOption` can be tested in milliseconds in Node, with no DOM, no mocks and no flakiness. That's where the off-by-one and stale-data bugs live. See [clinical analytics.test.mjs](../../demos/clinical-ops/web/test/analytics.test.mjs).

### Q3. What is a parity test?
It runs the same input through the JS reference and the Wasm implementation and checks the outputs match, within a tolerance for floats. It catches porting bugs and layout mismatches between Rust and TS. The demos have JS and Wasm engines for exactly this.

### Q4. Why test the failure paths?
Users hit errors in production: worker crashes, a failed page, bad CSV input. If no test exercises the failure path, it's usually broken. F1 and F2 in [00](00-ui-review.md) were both untested failure paths.

## Mid level

### Q1. Test a paging helper's failure and retry path. ⭐
```js
const inFlight = new Set();
const first = loadPageOnce(inFlight, 4, () => Promise.reject(new Error("busy")));
assert.equal(loadPageOnce(inFlight, 4, load), undefined);   // deduped while in flight
await assert.rejects(first, /busy/);
assert.equal(inFlight.has(4), false);                        // retry is possible
```
This is the real test added for finding F1.

### Q2. Test async UI ordering with a fake worker.
Inject a `request()` that returns promises you control. Fire request A, then B. Resolve B, then A. Assert the UI shows B. Also test a rejection, and an unmount while a request is pending (no `setState` warnings, no updates).

### Q3. How do you test charts?
- **Adapters:** check the series count, data and axis labels in the option object (a unit test).
- **Wrapper:** mount and unmount many times and assert `dispose` was called (with a mocked library or a real browser).
- **Rendering:** visual regression snapshots in a real browser with fixed data, fixed fonts and animation off.
- **Accessibility:** assert the hidden table matches the data.

### Q4. Component tests for a virtual grid?
JSDOM has no layout, so the virtualizer sees a height of 0. Either mock the element sizes or test in a real browser (Playwright component testing or Vitest browser mode). Assert the number of rendered rows, `aria-rowcount`, keyboard navigation, and that the loading, error and retry rows appear.

## Senior

### Q1. Design the test strategy for a dashboard product. ⭐
| Layer | Tool | What it catches |
|-------|------|-----------------|
| Pure logic | node:test / Vitest | math, paging, formatting, adapters |
| Parity | node:test over JS + Wasm | porting and layout bugs |
| Component | Testing Library / browser mode | state, races, error UI, ARIA |
| E2E | Playwright | worker + Wasm + rendering together |
| Visual | Playwright screenshots / Chromatic | chart regressions, theming |
| Performance | Playwright traces, Lighthouse CI | INP and memory budgets |
| Accessibility | axe + keyboard scripts | ARIA and focus regressions |

### Q2. Keep visual tests from being flaky.
Use fixed data seeds (the demos use a deterministic `SEED`), turn animations off, bundle fonts locally, fix the viewport and DPR, wait for a "chart rendered" event rather than a timeout, and set a small pixel tolerance. Run them in a single pinned browser version.

### Q3. Property-based tests for data UIs?
Generate random filters, page sizes and datasets, and assert invariants: the rows on all pages add up to the total, sorting is stable, the cache never exceeds its limit, and JS equals Wasm. fast-check finds edge cases that hand-written tests miss.

### Q4. Test against realistic data sizes?
Unit tests use small data. Add a nightly job with production-scale synthetic data (1M+ rows) to catch quadratic algorithms, out-of-memory errors and timeouts. Generate the data deterministically so failures can be reproduced.

## Architect

### Q1. Make quality scale across teams.
Shared test utilities (fake worker, chart mock, a11y helpers), a required failure-path test for every async component in the PR template, a coverage target on pure logic only (not on JSX), parity tests mandatory for every Wasm kernel, and a visual and performance baseline per release.

### Q2. Contract tests between the worker protocol and the UI?
Version the message schema and generate the TS types and runtime validators from one source (for example zod or JSON Schema). Run consumer tests in CI against both the old and new worker during migrations.

## In this repo
- [clinical analytics.test.mjs](../../demos/clinical-ops/web/test/analytics.test.mjs): adapters, paging, retry helper, chart text alternatives
- [frontend-analytics tests](../../demos/frontend-analytics/web/test/adapters.test.mjs): adapters, kernels, worker
- `node scripts/check.mjs` runs every demo's suite: [check.mjs](../../scripts/check.mjs)

## Industry use cases
- **Finance:** golden-file tests for P&L numbers. Every pixel of a number counts.
- **Healthcare:** validation documentation (for example computer system validation, CSV) needs traceable tests.
- **SaaS BI:** visual regression across hundreds of chart configurations.

## Production scenarios
**P1. A refactor broke retry, and no test failed.** *Cause:* only the happy path was tested. *Fix:* failure-path tests. *Prevention:* a PR checklist item.

**P2. Chart snapshots fail randomly.** *Cause:* animation and font loading. *Fix:* turn animation off, bundle fonts, wait for the render event.

## Don't-miss checklist
- Extract pure logic and test it heavily; check JS against Wasm with parity tests.
- Test ordering, failure and unmount for every async component.
- Visual tests need determinism: seed, fonts, no animation.
- Test performance and accessibility in CI too, not only behaviour.
