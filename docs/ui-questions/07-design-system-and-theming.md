# 07 — Design System and Theming for Data-Heavy UI

A design system gives every team the same buttons, colours and spacing. Data-heavy products add harder problems: themes for **canvas charts** (which can't read CSS), dense layouts, colour scales that are meaningful and accessible, and component APIs that make the right thing easy.

**Prerequisites:** CSS custom properties. [← Performance](06-performance-and-measurement.md) · [Index](README.md) · [Next: Testing →](08-testing-ui.md)

---

## Beginner

### Q1. What are design tokens? ⭐
Named values for design decisions, such as `--color-surface`, `--space-2` or `--font-mono`, kept in one place and used everywhere. Changing a token re-themes the whole app. The demos use CSS variables in `:root` ([clinical styles.css](../../demos/clinical-ops/web/src/styles.css)).

### Q2. Primitive vs semantic tokens?
Primitive tokens are raw values (`--blue-600: #2563eb`). Semantic tokens describe meaning (`--color-positive`, `--chart-series-1`) and point at primitives. Components use only semantic tokens, so a dark theme or brand change only remaps semantics.

### Q3. Why don't canvas charts follow your CSS theme automatically?
A canvas library draws pixels with colours you pass in JS, and it never reads CSS. You must read the tokens (`getComputedStyle(root).getPropertyValue('--chart-series-1')`), build a library theme, and re-apply it when the theme changes.

### Q4. What is "density", and why do data apps need it?
Density means how much spacing rows and controls use (compact, comfortable, spacious). Analysts want compact grids with many rows on screen, and occasional users want comfortable ones. Implement it as a token set that changes padding and row height, and remember a virtual grid needs the row height in JS too.

## Mid level

### Q1. Sync dark mode into ECharts and uPlot. ⭐
```ts
function chartTheme(): ThemeOption {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return { backgroundColor: "transparent", textStyle: { color: v("--text") },
           color: [v("--chart-1"), v("--chart-2"), v("--chart-3")] };
}
const media = matchMedia("(prefers-color-scheme: dark)");
media.addEventListener("change", () => chart.setOption(chartTheme()));
```
With ECharts you can also `dispose` and `init` again with a registered theme name. Keep the chart background transparent so it picks up the card surface.

### Q2. Choose colour scales for data.
Use **categorical** palettes for series (at most about 8 distinct colours, and test them for colour-blindness), **sequential** scales for magnitude (light to dark, like viridis), and **diverging** scales for above/below a midpoint (two hues around a neutral). Never use a rainbow scale for magnitude, because it isn't perceptually uniform. Keep the meanings consistent: "red = bad" must mean the same thing everywhere.

### Q3. What makes a good data component API?
Props describe the data and the intent, not the pixels: `<KpiCard label value delta format="percent" status="warning" />`. Format with shared formatters. Use slots for extensions. Make the accessible props required (`label`, `summary`). Expose a controlled/uncontrolled pair for selection.

### Q4. CSS approach for a performance-sensitive app?
Static CSS (CSS Modules, plain CSS with tokens, or zero-runtime CSS-in-JS like vanilla-extract) avoids generating styles at run time during big renders. Runtime CSS-in-JS can add milliseconds per render across thousands of cells.

## Senior

### Q1. Design the theming architecture for a white-label analytics product. ⭐
Use three token layers: primitives → semantic → component. Each tenant overrides only the semantic layer, loaded as a CSS file. A single `useTheme()` exposes the computed tokens to canvas libraries and re-applies them on change. Check contrast in CI for every tenant's palette. Charts always take their palette from the tokens, never from hard-coded values.

### Q2. How do you keep charts visually consistent across teams?
Share chart themes (axes, grid lines, fonts, tooltip style), formatters and series palettes in the design-system package. Keep a Storybook gallery with visual regression tests. Lint against inline colour literals in chart options.

### Q3. Layout for dashboards: grid systems and responsiveness?
Use CSS Grid with named areas, and container queries so cards adapt to their own width, not the viewport. Charts resize via `ResizeObserver` (see [02](02-chart-and-canvas-wrappers.md)). Define what each card does below a minimum width, for example a chart that collapses to KPI + sparkline.

## Architect

### Q1. Build vs adopt a design system (MUI, Fluent, Carbon, own)?
Adopt one when you need speed and broad components. Carbon and Fluent have strong data-visualisation and accessibility guidance. Build your own when the brand or interaction model is unique, or the bundle budget is strict. A common middle path is headless primitives (Radix/React Aria) with your own tokens and data components.

### Q2. Govern the design system.
Give it a versioned package with a changelog and codemods for breaking changes, contribution guidelines, design and engineering co-owners, usage telemetry (which components and versions are in use), and accessibility and performance gates in its CI.

## In this repo
- CSS variable tokens, focus styles, reduced motion: [frontend-analytics styles.css](../../demos/frontend-analytics/web/src/styles.css), [clinical styles.css](../../demos/clinical-ops/web/src/styles.css)
- Recommendation in [00](00-ui-review.md): pass tokens into the chart themes

## Industry use cases
- **Fintech white-label:** each bank's brand tokens, with the same components.
- **Ops consoles:** a compact density mode for night-shift operators.
- **Healthcare:** status colours aligned with clinical meaning, plus non-colour cues.

## Production scenarios
**P1. Dark mode shows white chart backgrounds.** *Cause:* the chart theme is hard-coded. *Fix:* build the theme from tokens and re-apply it on scheme change. *Prevention:* visual regression in both themes.

**P2. Two dashboards use different reds for "error".** *Cause:* teams use raw hex values. *Fix:* semantic status tokens. *Prevention:* a lint rule that bans colour literals.

## Don't-miss checklist
- Primitive → semantic → component tokens.
- Canvas charts need the tokens passed in JS and re-applied when the theme changes.
- Categorical, sequential and diverging scales, tested for colour-blindness.
- Density and accessibility built into the components, not left to each team.
