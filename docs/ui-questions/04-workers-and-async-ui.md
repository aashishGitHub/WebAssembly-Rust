# 04 — Workers and Async UI

Moving computation off the main thread keeps the UI responsive, but it turns every interaction into a message round-trip that can arrive late, out of order, or not at all. This file covers the async UI patterns that make that safe.

**Prerequisites:** Promises, `postMessage`. Deeper Wasm/threads topics are in [Q04 Workers and concurrency](../questions/04-workers-and-concurrency.md). [← Grids](03-grids-and-virtualization.md) · [Index](README.md) · [Next: Accessibility →](05-accessibility.md)

---

## Beginner

### Q1. Why put analytics in a Web Worker? ⭐
The main thread handles input, layout and paint. A 300 ms aggregation there freezes clicks and scrolling, which shows up as poor INP. A worker runs the same code in parallel, so the UI stays at 60 fps. The cost is that data has to be sent across, by copying or transferring.

### Q2. Structured clone vs transferable objects?
`postMessage(data)` **copies** the data with structured clone. `postMessage(data, [buffer])` **transfers** ownership of an `ArrayBuffer`, which costs nothing, but the sender's buffer becomes detached (length 0). Transfer large typed arrays, as the image lab does with pixel buffers.

### Q3. What is a request ID, and why is it needed?
A worker can receive several requests before it replies. Tag each request with an ID and keep a `Map<id, {resolve, reject}>`, so each response settles the right promise. See [worker/client.ts](../../demos/frontend-analytics/web/src/worker/client.ts).

### Q4. What happens if a worker throws or crashes?
An uncaught error fires an `error` event on the `Worker` object, and a message that can't be deserialised fires `messageerror`. If you only listen for `message`, pending promises never settle and the UI stays busy forever. That was finding F2 in [00](00-ui-review.md).

## Mid level

### Q1. Write a typed worker client with request IDs and crash handling. ⭐
```ts
const pending = new Map<number, { resolve: (r: Res) => void; reject: (e: Error) => void }>();
let nextId = 1;
worker.onmessage = ({ data }) => {
  const p = pending.get(data.id); if (!p) return;
  pending.delete(data.id);
  "error" in data ? p.reject(new Error(data.error)) : p.resolve(data);
};
const failAll = (msg: string) => { for (const p of pending.values()) p.reject(new Error(msg)); pending.clear(); };
worker.onerror = (e) => { e.preventDefault(); failAll(`Worker crashed: ${e.message}`); };
worker.onmessageerror = () => failAll("Unreadable worker message");
export function request(req: Req): Promise<Res> {
  const id = nextId++;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ id, ...req }); });
}
```

### Q2. Latest-wins vs queue vs cancel: which policy, when? ⭐
| Policy | Use for | Example |
|--------|---------|---------|
| **Latest-wins** (drop stale responses) | Filters, search-as-you-type | Dashboard refresh |
| **Queue / all** | Each request matters | Saving edits, exports |
| **Cancel** (tell the worker to stop) | Expensive work that is now irrelevant | A 2 s pivot over 3M rows |
| **Deduplicate** (share the in-flight promise) | The same request from several components | Page fetches in a grid |

### Q3. How do you validate messages crossing the worker boundary?
Treat the boundary like a network API. Check discriminants, types and sizes at run time, reject unknown types, and cap array lengths to avoid out-of-memory errors. TypeScript types alone are erased at run time. See [protocol.ts](../../demos/frontend-analytics/web/src/worker/protocol.ts).

### Q4. One worker or one per tab/widget?
One shared worker per dataset avoids holding the data twice and keeps the cache warm. One worker per scenario isolates crashes and memory and lets you terminate it with the tab, which is what frontend-analytics does on tab change. Don't create a worker per widget, because each one pays for Wasm initialisation and its own memory.

## Senior

### Q1. Implement cooperative cancellation for a long Wasm kernel.
JS can't interrupt a running Wasm call. Options: (a) split the work into chunks, check a cancel flag between chunks, and yield with `await` or `setTimeout(0)` so cancel messages get processed. (b) A `SharedArrayBuffer` cancel flag read by the kernel (needs cross-origin isolation). (c) `worker.terminate()` and respawn, which is simplest but loses state and pays for init again. Pick (a) by default.

### Q2. What must the UI show while a worker computes?
A busy indicator scoped to the affected widgets (not the whole page), with `aria-busy` on that region. Show the previous data **marked as stale** (dimmed, "Updating…") or a skeleton. Disable only the controls that would conflict. On failure, clear or flag the stale data (F3) and offer Retry.

### Q3. Debug: "sometimes the chart shows results for the previous filter".
A response raced a newer request. Check that the ticket is compared *after* the `await`, that every `setState` sits behind the check, and that the error and `finally` branches are guarded too. Write a test with a fake worker that resolves out of order.

### Q4. Workers in tests and SSR?
Inject the worker factory, and in tests use an in-process fake that implements the same `request()` contract, so you can control ordering and failures. In SSR or Node, don't create a worker at import time; create it lazily in an effect.

## Architect

### Q1. Standardise async data access across teams.
Ship one `createWorkerClient<Req, Res>()` with request IDs, timeouts, crash handling and optional cancel. On top of it, a `useWorkerQuery(key, request, { policy })` hook with latest-wins, deduplication and stale state. Add telemetry: round-trip time, queue depth and the crash rate per worker.

### Q2. Worker vs server vs Wasm in the worker?
Use the [Q13 decision table](../questions/13-frontend-system-design-architect.md). Briefly: the server for large, shared or sensitive data, a worker with JS for moderate compute, and a worker with Wasm for heavy numeric kernels where JS/Wasm parity tests pass and the Wasm init cost is worth paying.

## In this repo
- [worker/client.ts](../../demos/frontend-analytics/web/src/worker/client.ts): IDs, pending map, per-channel tickets
- [protocol.ts](../../demos/frontend-analytics/web/src/worker/protocol.ts): runtime validation, caps
- [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx): transfer pixel buffers, crash handling (F2)

## Industry use cases
- **Spreadsheets/BI:** formula recalculation in a worker, latest-wins on edits.
- **Image/video editors:** filters in a worker with transferred buffers and cancel on slider drag.
- **Maps:** tile decoding and clustering in a pool of workers.

## Production scenarios
**P1. The spinner never stops on some laptops.** *Cause:* the worker hits out-of-memory on large images, and with no `error` handler the promise hangs. *Fix:* `onerror`/`onmessageerror` reject everything pending, plus a size cap. *Prevention:* a crash test with a fake worker.

**P2. The UI is fast but the CPU fan spins.** *Cause:* latest-wins with no cancellation, so 20 stale pivots computed per second of typing. *Fix:* debounce, chunked cancellation. *Prevention:* track worker busy time.

## Don't-miss checklist
- Request IDs, runtime validation, crash handling (`error`/`messageerror`).
- Choose a concurrency policy per request type: latest-wins, queue, cancel or deduplicate.
- Transfer large buffers, and remember the source buffer becomes detached.
- Scoped busy state; never leave stale data looking current.
