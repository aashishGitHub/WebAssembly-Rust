# 09 — Error, Loading and Empty States

A data-heavy UI spends a surprising amount of time *not* showing normal data: it's loading, recomputing, partially failed, filtered down to nothing, or out of date. Handling these states well is what separates a production UI from a demo. Wrong-but-confident data is the worst outcome of all.

**Prerequisites:** [04 Workers and async UI](04-workers-and-async-ui.md). [← Testing](08-testing-ui.md) · [Index](README.md) · [Next: Security →](10-security-in-ui.md)

---

## Beginner

### Q1. Name the states every data widget must handle. ⭐
**Idle/initial**, **loading** (first time), **refreshing** (data shown, update in progress), **success**, **empty** (the query worked but matched nothing), **error** (with retry), **partial** (some parts failed), and **stale** (data shown no longer matches the inputs). Draw all eight in the design before building.

### Q2. Skeleton vs spinner?
Use a skeleton when you know the layout (cards, rows): it reduces layout shift (CLS) and feels faster. Use a spinner for short, unknown-shape waits. For a refresh, keep the existing content, dim it slightly, and show "Updating…" rather than a skeleton.

### Q3. Empty vs zero vs error: why distinguish them?
"No matching subjects" (empty) needs a "clear filters" action. "0 enrolled" is a real data value, so show 0. "Couldn't load" (error) needs a retry. Showing "—" for all three hides important differences, especially in clinical and financial reporting.

### Q4. What is an error boundary?
A React component that catches errors thrown while rendering its children and shows a fallback instead of unmounting the whole app. Wrap each independent panel (chart, grid, page) so one broken chart doesn't blank the dashboard. It doesn't catch errors in async code or event handlers; handle those in state.

## Mid level

### Q1. Model widget state so impossible states can't happen. ⭐
```ts
type Remote<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: T; query: Query; refreshing: boolean }
  | { status: "error"; error: string; query: Query };
```
A discriminated union means there's no `data` together with `error` and no `loading` without a query. Storing the `query` with the data lets the UI detect staleness: `data.query !== currentQuery`.

### Q2. What should happen to old data when a refresh fails? ⭐
Never silently keep showing it as current. Either clear it (what clinical-ops now does, F3 in [00](00-ui-review.md)), or keep it **visibly marked as stale** ("Showing results for Country = Spain from 10:42; refresh failed. Retry"). Choose by domain: clinical and financial data should clear or warn loudly, while a social feed can keep the stale data quietly.

### Q3. Retry strategies?
Use a manual retry button for user-visible failures, and automatic retry with exponential backoff and jitter for transient ones (a busy network or worker), capped at about 3 attempts. Make the request idempotent. Remember what failed: per page in a grid (the failed-page set in [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx)), per widget on a dashboard.

### Q4. Partial failure on a dashboard?
Each widget handles its own state. Five charts loaded and one failed means five charts plus one error card with retry, not a full-page error. A summary banner can say "1 of 6 panels failed".

## Senior

### Q1. Design loading UX for a 3-second query over 50M rows. ⭐
Return a quick estimate first (sampled or cached aggregates) labelled "approximate". Show progress if the backend or worker can report it. Allow cancelling. Stream partial results (by region or chunk). Keep the controls usable, and make new input supersede the old query. Show how fresh the data is ("as of 10:42:05").

### Q2. Optimistic updates in data grids: when, and how to roll back?
Use them for low-risk edits (rename, tag) where the server usually agrees. Apply the edit locally with a pending marker, and on failure roll back **that row** and show an inline error. Avoid them for financial amounts and clinical values; show a "saving…" state and confirm instead.

### Q3. Offline and degraded modes?
Detect `navigator.onLine` together with failing requests. Show cached data with an "offline — last synced" banner, queue writes, and turn off actions that need the server. Wasm analytics in a worker can keep working offline over cached data, which is a selling point (see [Q13 prompt 8](../questions/13-frontend-system-design-architect.md)).

### Q4. Error messages for data users?
Say what failed, why (if known) and what to do next: "Couldn't load rows 2,000–2,199: the analysis worker restarted. Retry". Avoid stack traces and raw error codes, but log them with a correlation ID that support can search for.

## Architect

### Q1. Standardise states across products.
Provide a shared `Remote<T>` type and `useRemote` hook, standard components (Skeleton, EmptyState with an action, ErrorState with retry, StaleBanner), copy guidelines for messages, and telemetry for error rate, retry success and time spent loading. Design reviews must show all eight states.

### Q2. Observability for UI errors?
Report error-boundary catches, unhandled rejections (`window.onunhandledrejection`), worker crashes and failed requests to an error tracker such as Sentry, with release, route and data-size tags. Alert on spikes after a deploy.

## In this repo
- Error row with Retry for failed pages (F1): [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx)
- Clearing stale metrics on error (F3): [clinical App.tsx](../../demos/clinical-ops/web/src/App.tsx)
- Busy state that always ends, including on worker crash (F2): [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx)

## Industry use cases
- **Clinical:** never show the previous site's enrolment under a new site filter.
- **Trading:** a "stale price" indicator when the feed lags more than 2 s, and blocking order entry.
- **Observability:** partial results for 3 of 4 clusters, with the failed one named.

## Production scenarios
**P1. An executive screenshot showed last quarter's revenue under this quarter's filter.** *Cause:* the refresh failed and the old data stayed. *Fix:* store the query with the data and show a stale banner. *Prevention:* a stale-state test.

**P2. The whole app is white after a malformed chart option.** *Cause:* no error boundary. *Fix:* a boundary for each panel. *Prevention:* a fault-injection test.

## Don't-miss checklist
- Design all eight states, using a discriminated union for state.
- Store the query together with its data, so staleness can be detected and shown.
- Handle failure per widget and per page, with a retry that works.
- Never leave wrong data looking confident.
