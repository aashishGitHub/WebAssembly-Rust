# 10 — Security in Data-Heavy UI

Data UIs render untrusted text everywhere: CSV cells, log lines, tooltips and user-named dashboards. They also load Wasm, talk to workers and export files. Each of those is an attack surface. Deployment and CSP basics for Wasm are covered in [Q10 Deployment and security](../questions/10-deployment-and-security.md).

**Prerequisites:** basic XSS. [← States](09-error-loading-empty-states.md) · [Index](README.md) · [Next: i18n →](11-i18n-and-formatting.md)

---

## Beginner

### Q1. Where does XSS hide in a dashboard? ⭐
In tooltip formatters that return HTML strings (ECharts `tooltip.formatter` renders HTML), grid cell renderers that use `innerHTML`, `dangerouslySetInnerHTML` for "rich" labels, Markdown descriptions, and SVG uploads. React escapes `{text}` automatically, but chart libraries and raw DOM APIs don't.

### Q2. Why is "no innerHTML" a good default?
Text set through React children or `textContent` can't run scripts. The reviewed demos don't use `innerHTML` at all (see [00](00-ui-review.md)). If you need HTML, sanitise it with DOMPurify, ideally through Trusted Types.

### Q3. What is CSV/formula injection?
A cell value like `=HYPERLINK("http://evil","click")` or `=cmd|...` runs as a formula when an exported CSV is opened in Excel. Escape exports: prefix cells starting with `= + - @ \t \r` with `'`, and quote every field.

### Q4. Is data in a Web Worker "safe"?
A worker runs in the same origin with the same privileges. It's a performance boundary, not a security boundary. Data sent to it is still in the user's browser and visible in DevTools. Never put secrets or other users' data in the client.

## Mid level

### Q1. Make an ECharts tooltip formatter safe. ⭐
```ts
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
tooltip: { formatter: (p) => `${escape(p.name)}: ${numberFormat.format(p.value as number)}` }
```
Or return plain text and use `renderMode: 'richText'`. Treat series names, category labels and any user-entered field as untrusted.

### Q2. What CSP does a Wasm + worker app need?
`script-src 'self' 'wasm-unsafe-eval'` (to compile Wasm without allowing JS `eval`), `worker-src 'self' blob:` if workers come from blob URLs, `connect-src` restricted to your APIs, and no `'unsafe-inline'`. Add `require-trusted-types-for 'script'` once your HTML sinks are cleaned up.

### Q3. Validate messages between the main thread and workers?
Yes. Check types, enums and sizes (as [protocol.ts](../../demos/frontend-analytics/web/src/worker/protocol.ts) does). This protects against bugs and against out-of-memory errors from huge inputs. For `window.postMessage` between frames, **always check `event.origin`** and the message shape.

### Q4. Uploading files (CSV, images) safely in the browser?
Process files locally where possible: the image lab never uploads. Cap the file size and dimensions before decoding, decode in a worker, and treat file names and content as untrusted text. For SVG uploads, sanitise them or rasterise them before displaying.

## Senior

### Q1. Threat-model a browser BI tool that loads customer CSVs. ⭐
| Threat | Mitigation |
|--------|------------|
| XSS via cell or header text | React text rendering, escaped tooltips, Trusted Types |
| Formula injection on export | Escape the leading characters, quote fields |
| DoS via huge or malicious files | Size caps, streaming parser, worker isolation, timeouts |
| Data exfiltration by third-party scripts | Strict CSP `connect-src`, subresource integrity, minimal third parties |
| Shared dashboard links leaking data | Server-side authorisation, no data in URLs, short-lived tokens |
| Supply chain (chart or grid libraries) | Lockfiles, audit, pinned versions, SRI for CDN assets |

### Q2. Client-side filtering and authorisation?
Hiding rows in the UI is **not** access control. If the client received the data, the user can read it. Filter by permission on the server and send only authorised rows, or aggregates for restricted data.

### Q3. Sensitive data in a clinical or financial UI?
Minimise what's sent (de-identify, aggregate). Don't log PHI/PII to the console or to error trackers (scrub breadcrumbs). Mask values until the user reveals them, with an audit trail. Clear caches on logout. Be careful with screenshots and print styles.

### Q4. Cross-origin isolation (COOP/COEP) for SharedArrayBuffer: security trade-offs?
It enables threads and precise timers, but forces every cross-origin resource to opt in with CORP/CORS, which can break third-party embeds, analytics and ads. Isolate only the app that needs it, perhaps on a separate subdomain.

## Architect

### Q1. Security standards for UI teams?
Use a default CSP template with `wasm-unsafe-eval`, Trusted Types enforced, a shared `escapeHtml` and safe tooltip helpers, the CSV export helper, a lint ban on `innerHTML`/`dangerouslySetInnerHTML` without a reviewed exception, a dependency policy, and threat-model sign-off for features that handle uploads or sharing.

### Q2. Compliance contexts (HIPAA, GDPR, PCI)?
The UI layer has to support data minimisation, consent, audit logging of access and export, retention (clearing local caches), and accessibility (also a legal requirement). Document where data lives in the browser: memory, IndexedDB, caches.

## In this repo
- Runtime validation and size caps at the worker boundary: [protocol.ts](../../demos/frontend-analytics/web/src/worker/protocol.ts)
- Local-only image processing with a size cap: [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx)
- No `innerHTML` anywhere in the reviewed UI: [00 review](00-ui-review.md)

## Industry use cases
- **Healthcare portals:** PHI minimisation, audit trails of access.
- **Fintech:** no data in URLs, strict CSP, PCI scope reduction.
- **B2B BI:** customer-uploaded CSVs, export escaping, tenant isolation on the server.

## Production scenarios
**P1. A log viewer runs a script from a log line.** *Cause:* the cell renderer used `innerHTML` to highlight matches. *Fix:* highlight by splitting the text into React `<mark>` elements. *Prevention:* a lint ban plus an XSS test fixture.

**P2. An exported CSV opens a link in the finance team's Excel.** *Cause:* formula injection. *Fix:* escape leading characters. *Prevention:* a shared export helper with tests.

## Don't-miss checklist
- Treat all data text as untrusted, including what goes into chart tooltips.
- CSP with `wasm-unsafe-eval`, plus Trusted Types.
- Escape CSV exports, and cap and isolate file parsing.
- Client-side filtering is not authorisation.
