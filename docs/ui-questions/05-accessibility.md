# 05 — Accessibility for Data-Heavy UI

Charts drawn on canvas, virtualized grids and live-updating numbers are the three hardest things to make accessible. In healthcare, finance and government, accessibility is a legal requirement (WCAG 2.2 AA, Section 508, the EU Accessibility Act), not optional polish.

**Prerequisites:** basic HTML semantics. [← Workers](04-workers-and-async-ui.md) · [Index](README.md) · [Next: Performance →](06-performance-and-measurement.md)

---

## Beginner

### Q1. Why is a canvas chart inaccessible by default? ⭐
A canvas is a single bitmap: screen readers see one element and none of the data, and keyboard users can't reach individual points. You need a **text alternative**: an `aria-label` summary *plus* the underlying data as a table or text.

### Q2. What does `role="img"` + `aria-label` give you, and what's missing?
It gives the chart a name, such as "Weekly enrolled subjects and trend". The values are still missing. Add a data table (visually hidden or toggled), or a text summary like "Peak 412 in week 9, trending up 3%/week". This repo's clinical charts now do this (F4 in [00](00-ui-review.md)).

### Q3. What is a visually hidden (`.sr-only`) element?
Content that is hidden on screen but still in the accessibility tree. It uses a 1×1 px clip, not `display:none` or `visibility:hidden`, because those remove it for screen readers too.

### Q4. Colour-only encoding: why is it a problem?
About 8% of men have a colour-vision deficiency. A red vs green "up/down" with no other cue fails WCAG 1.4.1. Add shapes or patterns (ECharts `aria.decal`), labels, or ▲/▼ icons, and check contrast against the background (3:1 for graphics, 4.5:1 for text).

## Mid level

### Q1. Make a status message announce updates without stealing focus. ⭐
Use a live region: `<p role="status" aria-live="polite">Dashboard refreshed</p>`. Update its text content, and don't re-mount the element. Use `assertive`/`role="alert"` only for errors that need action. Don't announce every 50 Hz tick; throttle, or announce only summaries.

### Q2. Which ARIA does a virtualized grid need?
`role="grid"` (or `table` if it's read-only and not interactive), `aria-rowcount` equal to the total rows plus the header, `aria-rowindex` on each rendered row (1-based, including the header), `role="row"`, `role="columnheader"` with `aria-sort`, and `role="gridcell"`. Without the counts, a screen reader says "row 3 of 40" when there are really 250k rows.

### Q3. Keyboard requirements for dashboards?
Every control can be reached with Tab in a logical order, and focus is always visible (`:focus-visible`). There are no keyboard traps. Inside a grid, Arrow keys move between cells (roving tabindex). Charts get keyboard alternatives for hover-only information, such as a table or focusable data points.

### Q4. How do you handle reduced motion?
Respect `prefers-reduced-motion: reduce`: turn off chart animations (`animation: false`), smooth scrolling and pulsing badges. The demos' CSS already has this media query, and the chart options turn animation off.

## Senior

### Q1. Design an accessible chart component API. ⭐
Required props: `label` (a short name) and `summary` (data rows or a description). Optional props: `onSelect` for keyboard selection and `decal` patterns. The component renders the canvas with `role="img"` and a hidden table, a "View data" toggle for sighted keyboard users, and respects reduced motion. Make `summary` **required** in the type, so nobody can ship an inaccessible chart.

### Q2. Test accessibility in CI?
Run axe-core (via `@axe-core/playwright` or jest-axe) on every page state, including loading, error and empty. Add keyboard-only Playwright tests (Tab and Arrow paths) and colour-contrast token tests. Do manual checks with NVDA/JAWS/VoiceOver every release, because automated tools catch only about 30–40% of issues.

### Q3. Live data and screen readers: what's the right balance?
Don't announce continuous changes. Offer "pause updates", announce threshold crossings ("CPU above 90% on node 4"), and give each KPI a text value with its last-updated time. For trading, provide an "announce on request" shortcut.

### Q4. What does WCAG 2.2 add that matters for dashboards?
Focus Not Obscured (2.4.11: sticky headers and footers mustn't cover the focused element), Target Size Minimum (2.5.8: 24×24 px), Dragging Movements (2.5.7: give an alternative to drag-to-zoom or drag-to-resize), and Consistent Help (3.2.6).

## Architect

### Q1. Make accessibility scale across 10 teams.
Build accessibility into the design-system primitives (Chart, Grid, Dialog, Toast) so that teams get it by default. Make text alternatives required at the type level, run lint (jsx-a11y) and axe in CI as merge gates, keep an accessibility champion in each team, and audit before each major release. Track the number of accessibility issues as a quality metric.

### Q2. Regulated domains (healthcare, gov): what's different?
You need a VPAT/ACR (accessibility conformance report) for procurement, audit trails of fixes, an accessible way to export data (CSV/table), and sometimes stricter requirements (EN 301 549). Budget for these in the architecture, not as a late fix.

## In this repo
- Hidden chart tables (F4): [LibraryViews.tsx](../../demos/clinical-ops/web/src/LibraryViews.tsx), `.sr-only` in [clinical styles.css](../../demos/clinical-ops/web/src/styles.css)
- Grid ARIA with row counts and indexes: [LogsPage.tsx](../../demos/frontend-analytics/web/src/pages/LogsPage.tsx)
- Status announcements and labelled histogram: [learning-image App.tsx](../../demos/learning-image/web/src/App.tsx)

## Industry use cases
- **Clinical trial dashboards:** auditors using screen readers must reach the enrolment numbers.
- **Banking:** statements and charts must meet the EAA from 2025.
- **Public sector:** Section 508 procurement requires an ACR.

## Production scenarios
**P1. The screen reader says "graphic" and nothing else.** *Cause:* a canvas without a label or alternative. *Fix:* `aria-label` plus a hidden table. *Prevention:* a required `summary` prop.

**P2. Keyboard users get stuck in the grid.** *Cause:* every cell is tabbable, so there are 250k tab stops, or Tab is captured. *Fix:* a roving tabindex so Tab leaves the grid. *Prevention:* a keyboard-path Playwright test.

## Don't-miss checklist
- Every canvas has a name **and** a data alternative.
- Grids declare their total row count and each row's index.
- Live regions are polite, throttled and never re-mounted.
- Never rely on colour alone, always show focus, and respect reduced motion.
