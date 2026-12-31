# 10 — Deployment and Security

Shipping Wasm to production adds a few details that teams often discover through incidents: the server must send `application/wasm`, caches must never mix a new JS glue file with an old `.wasm`, the Content Security Policy must explicitly allow Wasm compilation, and untrusted modules or inputs must be treated as hostile. This file covers MIME types, streaming instantiation, hashed filenames and caching, CSP `'wasm-unsafe-eval'`, integrity checks, the capability model of imports, input limits and privacy in demos.

**Prerequisites:** [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md); basic HTTP caching and headers.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Why must the server send `Content-Type: application/wasm`? ⭐ Frequently asked

`WebAssembly.instantiateStreaming` and `compileStreaming` require the response to have the `application/wasm` MIME type; otherwise they reject with a `TypeError` ("Incorrect response MIME type"). Streaming compilation is the fastest path (compile while downloading), so a wrong MIME type either breaks loading or forces a slower fallback.

```text
# nginx (mime.types usually already includes this)
types { application/wasm wasm; }
```

```xml
<!-- IIS web.config -->
<configuration>
  <system.webServer>
    <staticContent>
      <remove fileExtension=".wasm" />
      <mimeMap fileExtension=".wasm" mimeType="application/wasm" />
    </staticContent>
  </system.webServer>
</configuration>
```

### Q2. What is `instantiateStreaming`, and how do you fall back if it fails?

It compiles and instantiates directly from a `fetch` `Response` as bytes arrive.

```ts
async function loadWasm(url: string, imports: WebAssembly.Imports) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`failed to fetch ${url}: ${res.status}`);
  try {
    return await WebAssembly.instantiateStreaming(res, imports);
  } catch (e) {
    // Only fall back for a wrong MIME type; real compile errors must surface.
    if (res.headers.get("Content-Type") === "application/wasm") throw e;
    console.warn("instantiateStreaming failed (wrong MIME type), falling back:", e);
    const bytes = await res.arrayBuffer(); // body is unread when the MIME check fails
    return await WebAssembly.instantiate(bytes, imports);
  }
}
```

wasm-bindgen's `--target web` glue already implements this pattern. Note: the fallback hides misconfiguration — log it so you can fix the server.

### Q3. Why use content-hashed filenames for `.wasm` files? ⭐ Frequently asked

A hashed name (`analytics_bg.3f9a1c.wasm`) changes whenever the content changes, so you can cache it "forever" and never serve a stale version. The HTML entry point is not cached long-term, so it always references the current hashed JS, which references the matching hashed `.wasm`.

```text
index.html                     Cache-Control: no-cache
assets/app.8c21e0.js           Cache-Control: public, max-age=31536000, immutable
assets/analytics_bg.3f9a1c.wasm Cache-Control: public, max-age=31536000, immutable
```

Vite and other bundlers hash assets automatically when the `.wasm` is imported via `new URL("./x.wasm", import.meta.url)` or `?url` imports.

### Q4. What is CSP `'wasm-unsafe-eval'`? ⭐ Frequently asked

A Content Security Policy keyword that allows WebAssembly compilation without allowing JavaScript `eval()`. A strict CSP without it (and without `'unsafe-eval'`) blocks `WebAssembly.compile/instantiate` in browsers that enforce CSP for Wasm.

```text
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'
```

Prefer `'wasm-unsafe-eval'` over `'unsafe-eval'`, which would also allow JS string evaluation (a major XSS risk).

### Q5. Should `.wasm` files be compressed?

Yes — Wasm compresses well. Serve Brotli (or gzip) with correct `Content-Encoding`, keeping `Content-Type: application/wasm`. Pre-compress at build time for best ratios. Report compressed size in budgets because that is what users download.

### Q6. Is Wasm itself "secure"?

Wasm is sandboxed: it can only access its own linear memory and the functions you import. It cannot touch the DOM, network or storage unless JS gives it a function that does. But it is not magic: bugs inside the module (logic errors, panics, unbounded allocations) still affect your app; memory-safety bugs in `unsafe` code can corrupt the module's own data; and anything it computes is as trustworthy as its inputs. It runs with the same origin privileges as your JS through the imports you provide.

---

## Mid level

### Q1. What does "imports as capabilities" mean? ⭐ Frequently asked

A Wasm module can only call host functions passed in its import object. Each import is a capability. If you instantiate an untrusted module (e.g. a user-provided plugin), give it only pure, minimal functions — never `fetch`, DOM access or storage.

```ts
const imports = {
  env: {
    // The only thing this plugin can do besides compute: log a number.
    log_value: (x: number) => console.debug("plugin:", x),
  },
};
const { instance } = await WebAssembly.instantiate(pluginBytes, imports);
```

Inspect what a module wants before instantiating:

```ts
const mod = await WebAssembly.compile(pluginBytes);
console.table(WebAssembly.Module.imports(mod)); // [{ module, name, kind }]
```

Reject modules whose imports are not on an allow-list.

### Q2. How do you add integrity checking (SRI) for a `.wasm` file?

`<script integrity>` covers JS files; for Wasm fetched by your code, pass `integrity` to `fetch`. A mismatch makes `fetch` reject.

```ts
const res = fetch("/assets/analytics_bg.3f9a1c.wasm", {
  integrity: "sha384-<base64 hash>",
});
const { instance } = await WebAssembly.instantiateStreaming(res, imports);
```

Compute the hash at build time:

```powershell
$bytes = [IO.File]::ReadAllBytes("pkg\analytics_bg.wasm")
$hash = [Security.Cryptography.SHA384]::Create().ComputeHash($bytes)
"sha384-" + [Convert]::ToBase64String($hash)
```

Most valuable when the `.wasm` is served from a third-party CDN. Remember to regenerate the hash whenever post-processing (`wasm-opt`) changes the bytes.

### Q3. How do you validate inputs before handing them to Wasm?

Enforce limits at the boundary and inside Rust: file size, row and column counts, field length, numeric ranges, and computed sizes with checked arithmetic. Return errors, never panic.

```rust
use wasm_bindgen::prelude::*;

const MAX_PIXELS: u32 = 40_000_000;

#[wasm_bindgen]
pub fn check_image(width: u32, height: u32, data_len: usize) -> Result<(), JsError> {
    let pixels = width
        .checked_mul(height)
        .ok_or_else(|| JsError::new("image dimensions overflow"))?;
    if pixels > MAX_PIXELS {
        return Err(JsError::new("image too large"));
    }
    let expected = (pixels as usize)
        .checked_mul(4)
        .ok_or_else(|| JsError::new("size overflow"))?;
    if data_len != expected {
        return Err(JsError::new("RGBA buffer length does not match dimensions"));
    }
    Ok(())
}
```

### Q4. Loading a `.wasm` from another origin: what's required?

`fetch` of a cross-origin `.wasm` needs CORS (`Access-Control-Allow-Origin`) on the response, and under COEP `require-corp` it also needs CORS or `Cross-Origin-Resource-Policy`. Simplest: serve `.wasm` from the same origin as the app (or the same CDN domain as the JS with CORS configured).

### Q5. Debugging: production console shows `CompileError: WebAssembly.instantiate(): ... violates the following Content Security Policy directive`. What changed?

A CSP change removed (or never included) `'wasm-unsafe-eval'`, or a new CSP header from a gateway/CDN overrides the app's. Check the effective response headers (multiple CSP headers are **all** enforced — the most restrictive combination wins). Fix by adding `'wasm-unsafe-eval'` to `script-src` in the effective policy, and add an automated header check to deployment smoke tests.

### Q6. How should Wasm-related features degrade if Wasm fails to load?

Detect failure (load error, CSP, old browser, out-of-memory) and fall back: a JS implementation for small data, a server endpoint, or a clear message ("Advanced analytics unavailable in this environment"). Report the failure reason to monitoring. Never leave an infinite spinner.

### Q7. What privacy rules apply to demos and test data for data-heavy frontends?

Use **synthetic** data only in demos, fixtures, screenshots and bug reports — especially for clinical, financial or personal data. Generate it with seeded generators that mimic realistic distributions. Don't log raw rows or file contents to error trackers; log shapes and counts. Client-side processing in Wasm can be a privacy benefit (data never leaves the device) — but only if you don't then upload it in telemetry.

---

## Senior

### Q1. Design the deployment of a Wasm feature across CDN, caching and versioning. ⭐ Frequently asked

- Build emits hashed JS glue and hashed `.wasm`; HTML is `no-cache`.
- CDN: correct `application/wasm`, Brotli, long immutable caching for hashed assets.
- Export an `abi_version()`; facade asserts it at init.
- Optional `fetch(..., { integrity })` for the `.wasm`.
- Service worker (if any) precaches the matching pair atomically.
- Post-deploy smoke test: load the page from a clean profile, assert Wasm initialised, assert headers (`Content-Type`, CSP).
- Rollback: previous hashed assets remain on the CDN for a while so clients with old HTML still work.

### Q2. Running untrusted Wasm (user plugins): what's your isolation strategy?

Defence in depth: allow-listed imports only; instantiate in a dedicated worker (no DOM access, can be terminated); set a maximum memory where you control compilation, and terminate on timeout to stop infinite loops; consider a separate origin/iframe sandbox for stronger isolation; validate all outputs before using them; never pass secrets or tokens. Remember Spectre-class side channels: don't co-locate untrusted code with sensitive data in the same process/origin when you can avoid it.

### Q3. What are the security risks of `unsafe` Rust in a Wasm module?

Memory corruption stays **inside** the module's linear memory (it can't escape the sandbox), but it can corrupt your app's data, produce wrong results silently, or be exploited to influence what the module returns or which imports it calls with what arguments. Policies: `#![forbid(unsafe_code)]` where possible, audited `unsafe` blocks with `// SAFETY:` comments, fuzzing, and `cargo audit` for dependencies.

### Q4. CSP strategy for an app with Wasm, workers and third-party scripts.

- `script-src 'self' 'wasm-unsafe-eval'` plus nonces/hashes for any inline scripts; no `'unsafe-eval'`.
- `worker-src 'self'` (and `blob:` only if you truly create workers from blobs).
- `connect-src` restricted to your APIs and CDN (the `.wasm` fetch is governed by `connect-src`).
- Roll out with `Content-Security-Policy-Report-Only` and a reporting endpoint first.
- Ensure gateways don't append conflicting policies.

### Q5. Supply-chain risk in Rust dependencies for frontend modules.

Every crate compiles into code that runs in users' browsers. Use `cargo audit` (RustSec advisories), `cargo deny` (licences, banned crates, duplicate versions), review `build.rs` scripts (they run on build machines), pin via `Cargo.lock`, and prefer well-maintained crates. Treat updates like JS dependency updates: reviewed, tested, and size-checked.

### Q6. How do you handle a security report that a crafted CSV crashes the tab?

Triage severity (denial of service in the user's own tab is lower severity than data exfiltration, but still a bug, and higher if attackers can deliver files to victims, e.g. shared workspaces). Reproduce with the crafted input; add limits (field length, columns, total memory) and streaming; fix panics; add the input to fuzz corpora and fixtures; release; credit the reporter per policy.

---

## Architect

### Q1. Define an organisation-wide standard for serving Wasm.

A shared hosting checklist (and automated test) for every app: `application/wasm`, compression, hashed filenames, immutable caching, CSP with `'wasm-unsafe-eval'` (no `'unsafe-eval'`), CORS/CORP for cross-origin assets, optional SRI, and COOP/COEP only where threads are approved. Bake it into the platform's CDN/infra templates so teams get it by default.

### Q2. Build vs buy: self-hosting Wasm assets vs a third-party CDN.

Same-origin hosting simplifies CSP, CORS and COEP and avoids third-party trust. A shared enterprise CDN improves global latency and caching. Third-party public CDNs add supply-chain risk (use SRI) and privacy considerations. Most organisations: their own CDN fronting their own origin, with infrastructure-as-code headers.

### Q3. Plugin ecosystems: should your product allow customer-supplied Wasm?

It enables powerful extensibility (custom transforms, scoring) with a stronger sandbox than JS plugins, but it creates obligations: a stable host API (WIT/Component Model or a custom ABI), versioning, resource limits, abuse handling, support, and security review. Start with a narrow, pure-compute API (bytes in → bytes out) executed in a terminable worker; expand only with demand.

### Q4. Governance for security headers across many teams.

Central ownership of baseline headers (CSP, COOP/COEP policies, HSTS) in infrastructure templates; teams request exceptions through review; CSP violation reports aggregated in a central dashboard; automated header checks in every deployment pipeline. This prevents the classic incident of one team's header change breaking another team's Wasm.

### Q5. Risk assessment: client-side Wasm processing of sensitive data vs server-side.

Client-side: data stays on device (privacy win), no server cost; but you can't audit computations centrally, results can be tampered with by the user (never trust client-computed values for billing or compliance decisions), and devices vary. Server-side: auditable, consistent, controllable; but data transfer and storage obligations. Choose client-side for exploration and previews; server-side for authoritative records.

### Q6. Disaster planning: what if a bad `.wasm` ships to all users?

Feature flags to disable the Wasm path remotely (falling back to JS/server); keep previous artefacts deployable; versioned assets so rollback is a pointer change in HTML; monitoring on init failures and panic rates with alerting; and a runbook (see the production incident playbook).

---

## Production scenarios

### P1. CDN serves the `.wasm` with the wrong MIME type after a deploy

**Situation:** After migrating to a new CDN configuration, the analytics view loads slowly for everyone and fails completely for some users; console shows `TypeError: Failed to execute 'compile' on 'WebAssembly': Incorrect response MIME type. Expected 'application/wasm'.`

**First 15 minutes:** Check the response headers for the `.wasm` (`curl -I`); confirm the fallback path is (or isn't) working; roll back the CDN config if the impact is broad.

**Root-cause candidates:** Missing MIME mapping in the new CDN/origin; `application/octet-stream` default; a proxy rewriting content types; compression layer altering headers.

**Fix and prevention:** Add the MIME mapping in infrastructure-as-code; post-deploy synthetic check asserting `Content-Type: application/wasm`; alert on fallback usage rate.

```powershell
curl.exe -sI https://example.com/assets/analytics_bg.3f9a1c.wasm | Select-String -Pattern "content-type|content-encoding|cache-control"
```

**What interviewers listen for:** Quick header inspection, rollback first, and automated checks so it can't recur silently.

### P2. CSP blocks Wasm compilation after a security header change

**Situation:** The security team rolled out a stricter CSP at the gateway; charts using Wasm show errors and fall back to slow paths or fail.

**First 15 minutes:** Read CSP violation reports; inspect the effective headers (are there now two CSP headers?); coordinate a rollback or hotfix with the security team.

**Root-cause candidates:** `'wasm-unsafe-eval'` missing in the new policy; gateway policy combined with app policy (both enforced).

**Fix and prevention:** Add `'wasm-unsafe-eval'` to `script-src` in the central policy; report-only rollout for future changes; app-level smoke test asserting Wasm init under the production CSP.

**What interviewers listen for:** Cross-team coordination, understanding multiple CSPs intersect, and process change (report-only first).

### P3. Some users get a mismatched glue/Wasm pair after release

**Situation:** A small percentage of sessions after each release throw glue errors; refresh fixes it.

**First 15 minutes:** Check whether `.wasm` is hashed; check service worker caching strategy; inspect CDN cache keys.

**Root-cause candidates:** Unhashed `.wasm` with long caching; service worker serving old `.wasm` with new JS; CDN purge partially complete.

**Fix and prevention:** Hash both; `abi_version()` check with a reload prompt; atomic service-worker updates; keep old assets available during rollout.

**What interviewers listen for:** Atomic asset versioning and graceful handling of version skew.

### P4. SRI failure after an optimisation step

**Situation:** After adding `wasm-opt` to the pipeline, the analytics feature fails to load everywhere; console shows an integrity error.

**First 15 minutes:** Compare the integrity hash in code with the hash of the deployed file.

**Root-cause candidates:** Hash computed before `wasm-opt` modified the file.

**Fix and prevention:** Compute hashes as the final build step from the exact deployed bytes (or let the bundler generate them); add a deployment check that verifies every integrity attribute.

**What interviewers listen for:** Build-pipeline ordering awareness and automated verification.

### P5. A user-uploaded plugin hangs the application

**Situation:** In a product that supports custom Wasm transforms, one customer's plugin freezes the UI for all their users.

**First 15 minutes:** Disable the plugin via admin flag; check where plugins execute (main thread?) and whether timeouts exist.

**Root-cause candidates:** Plugin with an infinite loop run on the main thread; no resource limits.

**Fix and prevention:** Execute plugins in a dedicated worker with a timeout and `terminate()`; memory limits; allow-listed imports; plugin validation on upload (imports, size); per-plugin error metrics.

**What interviewers listen for:** Treating plugins as untrusted code with containment, timeouts and kill switches.

---

## Practice exercises

1. **Header smoke test.** Write a script that fetches the deployed HTML, finds the `.wasm` URL and asserts `Content-Type`, `Cache-Control` and CSP headers.
   *Outline:* `fetch` the page, parse asset URLs (or read the build manifest), `fetch(url, { method: "HEAD" })`, assert `application/wasm`, `immutable` for hashed assets, and that the HTML's CSP contains `'wasm-unsafe-eval'` and not `'unsafe-eval'`.

2. **Import allow-list.** Implement `safeInstantiate(bytes, allowed: Record<string, Function>)` that rejects modules importing anything not in the allow-list.
   *Outline:* `WebAssembly.compile(bytes)`, iterate `WebAssembly.Module.imports(mod)`, reject unknown `module.name` pairs or non-function kinds (memory/table/global imports allowed only if explicitly listed), then `WebAssembly.instantiate(mod, imports)` — run inside a worker with a timeout.

3. **Limits in Rust.** Add limits to the CSV parser: max field length, max columns, max rows, all returning typed errors.
   *Outline:* counters in the state machine; check before pushing bytes/fields/rows; return `CsvError::LimitExceeded { kind, line }`; tests that each limit triggers exactly at limit + 1.

## Further reading

- [MDN: WebAssembly.instantiateStreaming()](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface/instantiateStreaming_static)
- [MDN: Content-Security-Policy script-src (including 'wasm-unsafe-eval')](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/script-src)
- [MDN: Subresource Integrity](https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity)
- [MDN: HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- [MDN: WebAssembly.Module.imports()](https://developer.mozilla.org/en-US/docs/WebAssembly/JavaScript_interface/Module/imports_static)
- [wasm-bindgen guide — deployment](https://rustwasm.github.io/docs/wasm-bindgen/reference/deployment.html)
- [The Rust book (see "Unsafe Rust" in Advanced Features)](https://doc.rust-lang.org/book/)
- Repository: [JavaScript API guide](../04-javascript-api.md), [Rust to Wasm guide](../02-rust-to-wasm.md)

[← Back to the question bank index](README.md)
