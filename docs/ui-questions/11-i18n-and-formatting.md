# 11 — i18n and Formatting for Data UIs

Numbers and dates are the content of a data UI. Formatting them wrongly is a correctness bug: a wrong decimal separator, a candle in the wrong time zone, a sort order that's "wrong" for German names. This file covers formatting, time and locale correctness.

**Prerequisites:** none. [← Security](10-security-in-ui.md) · [Index](README.md) · [Next: Industry use cases →](12-industry-use-cases.md)

---

## Beginner

### Q1. Why use `Intl.NumberFormat` instead of `toFixed` and string concatenation? ⭐
Locales differ in decimal and grouping separators (`1,234.5` vs `1.234,5` vs `12,34,567` in India), in percent and currency placement, and in digit systems. `Intl.NumberFormat(locale, { style, currency, maximumFractionDigits })` handles all of these.

### Q2. Compact numbers in KPIs?
`new Intl.NumberFormat(locale, { notation: "compact" }).format(1_234_567)` gives "1.2M" in English and "1,2 Mio." in German. Show the exact value in a tooltip or the accessible name.

### Q3. Why store and transport time in UTC?
UTC is unambiguous. Convert to the user's (or the business's) time zone only for display. Mixing local times in the data creates gaps and duplicates at daylight-saving changes.

### Q4. What is a locale vs a time zone?
A locale (`en-GB`, `de-DE`) controls the *format*: order, separators, month names. A time zone (`Europe/London`) controls the *clock*, meaning the offset and DST. A British user in New York may want `en-GB` formatting with `America/New_York` time.

## Mid level

### Q1. Cache formatters. Why? ⭐
Creating an `Intl.NumberFormat` is expensive, about 10–100× the cost of calling `format()`. Creating one per cell or per tooltip hover in a 100k-row grid causes jank. Create one per locale and options combination, and reuse it.
```ts
const cache = new Map<string, Intl.NumberFormat>();
export function nf(locale: string, opts: Intl.NumberFormatOptions) {
  const key = locale + JSON.stringify(opts);
  let f = cache.get(key); if (!f) cache.set(key, (f = new Intl.NumberFormat(locale, opts)));
  return f;
}
```

### Q2. Bucket time series into days or hours in the right zone?
Bucket by **the display zone's** calendar boundaries, not by UTC midnight, when users think in local days, such as trading sessions or clinic days. DST days have 23 or 25 hours, so don't assume 86,400 s. Compute the boundaries with `Intl.DateTimeFormat(..., { timeZone }).formatToParts` or a library (Temporal, date-fns-tz, Luxon). Kernels that bucket in Wasm need the zone offset passed in. See [Q05 P3, candles shifted one hour](../questions/05-charts-at-scale.md).

### Q3. Sort text correctly for users?
Use `Intl.Collator(locale, { sensitivity: "base", numeric: true })`. It handles accents (é next to e), locale rules (German ä) and natural number order ("file 2" < "file 10"). A plain `<` comparison sorts by UTF-16 code unit. See [Q06 P4](../questions/06-tables-and-grids-at-scale.md).

### Q4. Axis labels in charts?
Pass formatters into the chart's axis and tooltip options, using the cached `Intl` instances. Let the chart choose tick intervals, then format them by locale. For time axes, use the same time zone as the bucketing.

## Senior

### Q1. Design locale and zone handling for a global trading or ops dashboard. ⭐
Store data in UTC with exchange or site IDs. The user preferences hold the locale, display zone and number style, and the defaults come from the browser. Some views follow the *exchange* time zone (market sessions) and others the *user* time zone, and each view is labelled. One formatting module exposes cached formatters, and the Wasm and worker code receives offsets explicitly. Test with fixed zones: `TZ=America/New_York` in CI, plus DST-boundary fixtures.

### Q2. RTL (right-to-left) support in data UIs?
Use `dir="rtl"` on the root and CSS logical properties (`margin-inline-start`). Numbers stay left-to-right inside RTL text, so use `<bdi>` or `unicode-bidi: isolate` for mixed content. Decide whether time axes flip (often they don't, by convention), and mirror icons that show direction.

### Q3. Units and precision?
Use `Intl.NumberFormat` with `style: "unit"` (`unit: "kilobyte"`) to localise units. Choose the precision per field (prices to the instrument's tick size, percentages to 1 dp), and never round before aggregating. Show the exact values in tooltips or exports.

### Q4. Translating dynamic data-UI text?
Use ICU message format for plurals and gender ("{count, plural, one {# subject} other {# subjects}}"), and don't concatenate fragments. Let layouts grow (German is about 30% longer), and use pseudo-localisation in CI to catch hard-coded strings and truncation.

## Architect

### Q1. An i18n platform for many apps?
A shared `format` package (cached `Intl` instances, currency and unit rules, safe compact numbers), a single preferences service for locale, zone and units, a translation pipeline with ICU messages, a Temporal polyfill strategy, and test fixtures for DST, RTL and pseudo-locales. Consistent formatting across apps is a brand and trust issue.

### Q2. Server vs client formatting?
Format on the client, so the user's locale and zone apply and the data stays numeric for sorting and charts. Send raw numbers and ISO/epoch times. Use server formatting only for emails and reports, with the same rules generated from shared CLDR data.

## In this repo
- Clinical uses a fixed `en-US` formatter, while analytics uses the browser default. The recommendation to centralise them is in [00](00-ui-review.md).
- Time bucketing kernels: [ticks.ts](../../demos/frontend-analytics/web/src/kernels/ticks.ts)

## Industry use cases
- **Trading:** exchange time vs user time, and tick-size precision.
- **Clinical trials:** study weeks vs calendar dates, and sites across time zones.
- **Logistics:** ETAs shown in the destination's zone.

## Production scenarios
**P1. Daily totals are off for Sydney users.** *Cause:* bucketing at UTC midnight. *Fix:* bucket by the display zone's boundaries. *Prevention:* zone-fixture tests.

**P2. Hovering the grid makes it stutter.** *Cause:* `new Intl.NumberFormat` in each cell render. *Fix:* cached formatters. *Prevention:* a lint rule or code review.

## Don't-miss checklist
- Use `Intl` for numbers, dates, units, lists and plurals, and cache the instances.
- Keep data in UTC, bucket in the display zone, and plan for DST.
- Use `Intl.Collator` for user-visible sorting.
- Support RTL with logical properties, and isolate numbers.
