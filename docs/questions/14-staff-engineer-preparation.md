# 14 — Staff / Principal Engineer Preparation (Beyond Coding)

Staff-plus interviews test judgment, influence, strategy, and leverage, not just whether you can write a fast Rust kernel. This guide connects those expectations to a realistic project: moving performance-critical paths of a data-heavy frontend to Rust/WebAssembly safely.

**How to use:** Read one section, then write or say your *own* version (your project, your numbers). Use the STAR answers as structure, not scripts. Finish with the checklist. Tags where useful: **[Senior] [Architect]**.

← Back to the [questions index](./README.md) · Related: [project-based senior interview](../08-project-based-senior-interview.md), [frontend-analytics demo](../../demos/frontend-analytics/), [clinical-ops demo](../../demos/clinical-ops/README.md), [learning-image demo](../../demos/learning-image/README.md)

---

## 1. What changes at staff level

| Senior | Staff / Principal |
|---|---|
| Delivers complex projects well | Chooses *which* projects matter and shapes them across teams |
| Deep in one codebase | Sets direction across codebases; owns cross-cutting quality (performance, accessibility, reliability) |
| Writes good code and reviews | Writes design docs and strategies others follow; builds paved roads |
| Solves the problem in front of them | Finds the problem nobody owns; makes the organization better at solving that class of problem |
| Influence through expertise | Influence through context, writing, relationships, and trust |

## 2. Staff archetypes (know which one you are)

From Will Larson's StaffEng guides, four common patterns:

- **Tech Lead:** guides one team's (or a few teams') approach and execution with a manager partner. *Your Wasm story:* led the analytics team's engine migration end to end.
- **Architect:** owns direction and quality for a critical area across the org. *Your story:* defined when and how any team may adopt Wasm, the shared SDK, and its governance.
- **Solver:** goes deep on hard, ambiguous problems. *Your story:* diagnosed the cross-browser memory crashes and parity drift that blocked the rollout.
- **Right Hand:** extends an executive's reach across a large org. *Your story:* rarely Wasm-specific; for example, running the org-wide performance program for a VP.

**Interview tip:** Say which archetype fits you and give one example. That shows self-awareness and helps the interviewer map you to the role.

## 3. Technical strategy and design docs

### How strategy actually gets written

A practical recipe from StaffEng: write several concrete design docs, pull out what they have in common, and that's your strategy. Look a couple of years ahead across several strategies and that's your vision. Good strategy is often boring and specific.

**Example strategy statements (data-heavy frontend):**
1. Data processing over 50k rows runs off the main thread by default.
2. Rust/Wasm is used only for kernels that are profiled as CPU-bound, have a JS fallback, and have an owning team with Rust skills.
3. Every chart ships with an accessible data-table alternative.
4. Shared numeric kernels have a written numeric contract (types, rounding, tolerance) and parity tests.

### Design doc / RFC template

```markdown
# RFC: <title>
Status: Draft | In review | Accepted | Superseded   Owner: <name>   Reviewers: <names/teams>

## Context
What problem, for whom, and with what evidence (RUM p75 INP, incident links, user research).

## Goals / Non-goals
Goals are measurable ("p75 INP on /explore under 200 ms"). Non-goals prevent scope creep.

## Proposal
Architecture diagram, data flow, APIs (TS types / Rust exports), worker protocol.

## Alternatives considered
At least: do nothing, JS-in-worker, Wasm-in-worker, server-side. A table of trade-offs.

## Performance and cost
Budgets (bundle, memory, latency); benchmark plan; cost of ownership (skills, CI time).

## Risks and mitigations
Parity drift, browser support, memory limits, team skills, supply chain.

## Rollout plan
Flags, shadow mode, canary cohorts, success metrics, kill switch, rollback steps.

## Security, privacy, accessibility, i18n
Explicit sections; "N/A" must be justified.

## Observability
Metrics, dashboards, alerts, owner.

## Open questions
Decisions needed and who decides by what mechanism.
```

## 4. Influence without authority

- **Start with their goals.** The grid team cares about scroll smoothness; product cares about a customer escalation. Frame Wasm adoption in their terms.
- **Show, don't argue.** A prototype plus a trace before and after beats a slide deck.
- **Write it down.** A short RFC gives the organization something it can comment on and remember.
- **Find allies and skeptics early.** Skeptics (for example "Rust is a hiring risk") often have the best risk list. Put their concerns in the doc.
- **Make the right thing easy.** Templates, a paved-road package, codemods, and office hours beat mandates.
- **Disagree and commit, visibly.** If the decision goes the other way, support it and record your concerns in the decision record.

## 5. Leading a cross-team migration: hot paths to Wasm safely

```text
Phase 0  Measure      RUM + traces prove the kernel is the bottleneck (not render, not network)
Phase 1  Isolate      Move work into a worker in JS first (often captures most of the INP win)
Phase 2  Prototype    Rust kernel behind the same worker protocol; microbench + end-to-end bench
Phase 3  Shadow       Run both engines in production; compare outputs; report mismatches (sampled)
Phase 4  Canary       Feature flag ramps by cohort: internal -> 1% -> 10% -> 50% -> 100%
Phase 5  Strangle     Route by route, kernel by kernel; delete the old path when metrics hold
Always   Kill switch  Remote flag returns everyone to the JS engine without a deploy
```

**Strangler pattern.** Put a stable interface (the worker protocol or `AnalyticsEngine`) in front of both implementations, then move callers over one at a time.

**Shadow mode parity check (sketch):**

```ts
async function aggregate(spec: AggSpec, data: Dataset) {
  const primary = await jsEngine.aggregate(spec, data);
  if (flags.wasmShadow && Math.random() < flags.shadowSampleRate) {
    queueMicrotask(async () => {
      const candidate = await wasmEngine.aggregate(spec, data);
      const diff = compareWithTolerance(primary, candidate, { relTol: 1e-9 });
      if (!diff.equal) telemetry.send('parity_mismatch', { spec: hashSpec(spec), ...diff.summary });
    });
  }
  return flags.wasmPrimary ? await wasmEngine.aggregate(spec, data) : primary;
}
```

Note: shadow work still uses the user's CPU and battery, so sample it, run it in a worker, and never let it block the primary result.

**Exit criteria (write them down before starting):** parity mismatch rate below threshold over N sessions, p75 INP not worse in any device class, crash rate not worse, and the size budget met.

## 6. Performance budgets and frontend SLOs

| Budget / SLO | Example target | Measured by |
|---|---|---|
| INP (p75, per route) | ≤ 200 ms ("good" threshold) | RUM with attribution |
| LCP (p75) | ≤ 2.5 s | RUM |
| CLS (p75) | ≤ 0.1 | RUM |
| Long tasks on interaction routes | No task > 50 ms caused by data processing | LoAF / Long Tasks in RUM, CI traces |
| Compressed `.wasm` size | Team-set budget, enforced in CI | Bundle-size check |
| `wasm_init` p75 | Team-set budget | `performance.measure` |
| Engine error rate | e.g. < 0.1% of sessions | Error tracker tagged by engine |
| Parity mismatch rate | Defined by the numeric contract | Shadow telemetry |

**SLO thinking for frontends:** Define the user-visible indicator (for example "dashboard interactive and correct within X s"), a target percentage, and an **error budget**. When the budget is spent, reliability work takes priority over features. Staff engineers negotiate that rule with product before an incident, not during one.

## 7. Build vs buy

| Question | Lean build | Lean buy (or OSS) |
|---|---|---|
| Is it core differentiation? | Yes (your unique analytics engine) | No (generic grid, chart primitives) |
| Total cost of ownership | You have people to maintain it long term | Maintenance would distract the team |
| Requirements fit | Off-the-shelf fails key needs (e.g., data never leaves device + 2M rows) | 80%+ fit and extensible |
| Risk | Vendor lock-in, licensing, roadmap mismatch | Your bus factor, security patching |

Example: buy or adopt a grid (AG Grid or TanStack) and charts (ECharts or uPlot). Build the domain-specific aggregation kernel in Rust where it differentiates.

## 8. Mentoring and growing others

- Pair on the first Rust kernel. Make reviewing the second kernel the mentee's job.
- Write "how we do Wasm here" docs: boundary rules, memory rules, test template.
- Delegate visible work (presenting the RFC) to grow others' influence.
- Measure mentoring by what others ship without you.

## 9. Incident leadership

- Roles: Incident Commander (coordinates, doesn't debug), Ops/Tech lead, Comms lead, Scribe.
- Cadence: regular stakeholder updates with *what we know, what we're doing, next update time*.
- Prefer **mitigate first** (flag off, rollback) over a root-cause fix during the incident.
- Blameless postmortem with action items split into detect, mitigate, and prevent. See [12 — Production incident playbook](./12-production-incident-playbook.md).

## 10. Measuring impact

- Tie technical metrics to outcomes. "p75 INP on /explore went from poor to good" should become "analysts complete pivots faster and support tickets about 'frozen page' dropped".
- Use before/after with cohorts (flagged vs not) to separate your change from seasonality.
- Count leverage: teams adopting the paved road, incidents prevented by guardrails, and onboarding time for new Rust contributors.

## 11. Topics candidates often miss

### Accessibility for canvas charts and virtualized grids
- Canvas has no semantics. Provide a data-table alternative, a text summary (trend, min/max), and keyboard-navigable focus points with an accessible description of the focused datum.
- Don't rely on color alone. Respect `prefers-reduced-motion` and `prefers-contrast`.
- Grids: follow the ARIA grid pattern. One tab stop, a roving `tabindex`, and arrow/Home/End/PageUp/PageDown keys. Use a table pattern instead when cells aren't interactive. With virtualization, set `aria-rowcount`/`aria-colcount` and `aria-rowindex`/`aria-colindex` so assistive tech knows the full size.
- Live regions: rate-limit announcements for streaming data.

### Security and privacy
- Wasm is sandboxed, but it doesn't make the DOM safe. Output encoding, Trusted Types, and CSP still apply (`script-src 'self' 'wasm-unsafe-eval'`).
- Client-side analytics can be a privacy *feature* (data stays on device). Document it and keep third-party scripts off those routes.
- Cross-origin isolation (COOP/COEP) for threads affects third-party embeds. Make it a decision, not a surprise.

### i18n and number formatting
- Keep parsing and formatting separate. Parse with explicit locale settings and format with `Intl.NumberFormat` and `Intl.DateTimeFormat`.
- Define rounding at the presentation layer. Keep full precision in the engine.
- Plan for RTL layouts in grids and charts (axis direction, column order).

### Testing strategy

| Layer | Tools / approach |
|---|---|
| Rust core | `cargo test`, property tests (proptest), fuzzing (cargo-fuzz) for parsers, criterion benchmarks |
| Wasm boundary | `wasm-bindgen-test` in headless browsers; contract tests for the worker protocol |
| Parity | Golden datasets; JS vs Wasm comparison with documented tolerance |
| UI | Component tests, Playwright E2E across Chromium/Firefox/WebKit, accessibility checks (axe) plus manual screen-reader passes |
| Performance | CI traces with CPU throttling; budgets on size and interaction latency; RUM as the source of truth |

### CI/CD and supply chain
- Pin toolchains (`rust-toolchain.toml`), commit lockfiles, `npm ci`, and `cargo build --locked`.
- Run `cargo audit` and `cargo deny` alongside `npm audit` (or an equivalent) in CI. Generate an SBOM. Use provenance or attestations for published packages.
- Use reproducible builds where possible and cache the Rust build in CI to keep feedback fast.
- Check the maintenance status of the Wasm toolchain pieces you depend on before standardizing (the Rust/Wasm tooling ecosystem has reorganized over time).

### Cost of ownership and team skills
- Rust adds a second language, toolchain, and debugging story. Budget for training, pairing, and a "Rust buddy" rotation.
- Hiring: target "strong engineers willing to learn Rust" instead of only Rust experts. Keep the Rust surface small and well tested.
- Bus factor: require at least two or three people who can review and ship Rust changes before the engine becomes critical-path.

## 12. Behavioral questions (STAR) with model answers

> Model answers use placeholder numbers in brackets. Replace them with your own real, defensible numbers.

**Q1. Tell me about a technical decision you drove across teams.**
- **S:** Three teams had slow, main-thread CSV parsing and aggregation. p75 INP on analytics routes was [poor].
- **T:** I owned the proposal for a shared approach without authority over those teams.
- **A:** Profiled real sessions. Showed that moving work to a worker fixed most of the INP problem, and Rust/Wasm halved kernel time [measured] for the heaviest pivots. Wrote an RFC with alternatives (JS worker, Wasm worker, server). Ran shadow mode for parity. Built a facade package so teams changed one import.
- **R:** INP moved to [good] on all three routes. Two more teams adopted the facade. Zero parity incidents during rollout. The RFC became the org's Wasm adoption guideline.

**Q2. Tell me about a time you were wrong.**
- **S:** I pushed to move filtering to Wasm, expecting INP gains.
- **A:** RUM showed INP got *worse*: we still ran on the main thread and created 100k JS objects at the boundary. I shared the data openly, rolled back with the flag, moved the work to a worker, and returned row indices as a typed array.
- **R:** INP improved beyond the original target. I added an "end-to-end, not kernel-only" benchmark rule to our perf checklist.

**Q3. Describe a conflict with another senior engineer.**
- **S:** The security lead blocked `'wasm-unsafe-eval'` in CSP.
- **A:** I asked for their threat model, showed that the directive allows only Wasm compilation (not JS `eval`), proposed same-origin-only hashed `.wasm` assets plus SRI on scripts, and offered a report-only trial.
- **R:** Approved with conditions. We documented them in an ADR and the security lead became a reviewer for the SDK.

**Q4. Tell me about an incident you led.**
- **S:** After a dependency upgrade, shadow telemetry flagged parity mismatches in financial aggregates.
- **A:** As incident commander, I froze the ramp, flipped the kill switch, assigned investigation and comms leads, and sent regular updates. We found a summation-order change. We fixed it with compensated summation and a golden corpus.
- **R:** No customer-visible wrong numbers. The postmortem added toolchain-bump gates to CI.

**Q5. How have you grown other engineers?**
- **S:** Only I could review Rust changes, which made me a bottleneck.
- **A:** Ran a short internal Rust-for-frontend course, paired on kernels, wrote boundary and memory rules, and rotated review ownership.
- **R:** Three engineers ship Rust kernels independently. My review load dropped and the bus factor improved.

**Q6. Tell me about a time you said no / killed a project.**
- **S:** A team wanted to rewrite the entire grid in Rust/Wasm rendering to canvas.
- **A:** Weighed it against accessibility (the canvas grid would need a full ARIA layer), team skills, and the fact that the bottleneck was data prep, not DOM. Proposed Wasm for data prep and kept the DOM grid with virtualization.
- **R:** Shipped in a fraction of the effort with accessibility intact.

**Other common behavioral prompts to prepare:** ambiguous problem you scoped; influencing a roadmap; balancing tech debt vs features; disagreement with your manager; a project that failed; driving quality (a11y/perf) as a non-functional goal; giving hard feedback.

## 13. Questions to ask the interviewer

- What are the top technical problems a staff engineer here would own in the first six months?
- How are staff engineers' scopes defined, and which archetypes exist here?
- How do architectural decisions get made and recorded (RFCs, ADRs, architecture review)?
- How is frontend performance measured today (RUM? INP by route?) and who owns it?
- What's the appetite for Rust/Wasm, and who maintains it if the champion leaves?
- How are incidents run, and do postmortem action items actually get prioritized?
- How do you balance platform work against product roadmap commitments?
- What does success look like for this role in a year?

## 14. Preparation checklist

- [ ] Two or three deep project stories with real numbers (before/after, cohort-controlled).
- [ ] One "I was wrong" story and one "I said no" story.
- [ ] One incident you led, with postmortem learnings.
- [ ] One cross-team influence story without authority.
- [ ] One mentoring/leverage story.
- [ ] A written RFC sample you can describe (redacted).
- [ ] Practise two system design prompts from [13 — Frontend system design](./13-frontend-system-design-architect.md) out loud.
- [ ] Be able to explain: event loop, INP sub-parts, workers vs Wasm, transfer vs copy, memory growth/detachment, COOP/COEP, CSP for Wasm.
- [ ] Be able to explain: Rust ownership, `Result` at boundaries, `Send`/`Sync`, why `.free()` exists in wasm-bindgen.
- [ ] Accessibility for charts and grids, i18n parsing vs formatting, supply-chain controls.
- [ ] Your archetype and the kind of staff role you want.
- [ ] Questions for each interviewer.

## Sources

- https://staffeng.com/guides/staff-archetypes/
- https://staffeng.com/guides/engineering-strategy/
- https://www.frontendinterviewhandbook.com/front-end-system-design
- https://web.dev/articles/vitals
- https://web.dev/articles/inp
- https://web.dev/articles/optimize-long-tasks
- https://web.dev/articles/off-main-thread
- https://web.dev/articles/coop-coep
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src
- https://www.w3.org/WAI/ARIA/apg/patterns/grid/
- https://rustwasm.github.io/docs/book/
- https://rustwasm.github.io/docs/wasm-bindgen/
- https://www.figma.com/blog/webassembly-cut-figmas-load-time-by-3x/
- https://web.dev/articles/ps-on-the-web
- https://echarts.apache.org/handbook/en/best-practices/canvas-vs-svg/
- https://www.ag-grid.com/javascript-data-grid/dom-virtualisation/
