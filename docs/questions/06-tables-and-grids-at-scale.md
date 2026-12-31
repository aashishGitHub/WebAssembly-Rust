# 06 — Tables and Grids at Scale

Data grids are the other place large datasets hurt: rendering 500,000 rows as DOM, sorting an array of objects on every header click, or asking a grid library to pivot millions of rows on the main thread. The winning pattern is to treat the grid as a **window** onto data that lives elsewhere — in a worker-held Wasm index — and to render only visible rows. This file covers virtualization with TanStack Virtual, headless TanStack Table vs AG Grid Community (including what Community does *not* include), server-style paging against a Wasm-held index, sorting via index permutations, filter indexes, stable sort and generated column definitions.

**Prerequisites:** [03 — Memory and data layout](03-memory-and-data-layout.md), [04 — Workers and concurrency](04-workers-and-concurrency.md); React basics.

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Why is rendering 100,000 table rows slow, even with simple cells?

Each row creates several DOM nodes (row, cells, text). 100k rows × 10 columns ≈ 1M+ nodes: slow initial render, heavy memory, and every scroll/resize triggers expensive style and layout work. The user can only see ~30–60 rows at once, so almost all of that work is wasted.

### Q2. What is virtualization? ⭐ Frequently asked

Render only the rows inside (or near) the viewport, and use a spacer of the full height so the scrollbar behaves as if all rows exist. As the user scrolls, reuse DOM for newly visible rows.

```tsx
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

export function VirtualList({ count, getRow }: { count: number; getRow: (i: number) => string }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 10,
  });

  return (
    <div ref={parentRef} style={{ height: 600, overflow: "auto" }}>
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: item.size, transform: `translateY(${item.start}px)` }}
          >
            {getRow(item.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
```

Virtualization fixes **rendering**. It does not fix sorting/filtering 5M rows, which is where Wasm can help.

### Q3. What does "headless" mean for TanStack Table?

TanStack Table provides state and logic (columns, sorting, filtering, pagination, grouping models) but **no markup or styles**. You render the `<table>` (or divs) yourself. Benefits: full control, small bundle, easy to combine with TanStack Virtual and custom data sources. Cost: you build UI features (resizing handles, menus, keyboard navigation) yourself.

### Q4. What does AG Grid Community give you, and what does it not? ⭐ Frequently asked

AG Grid is a batteries-included grid with its own rendering, built-in row and column virtualization, sorting, filtering, editing, column resizing/moving and theming. **Community** (MIT) includes the Client-Side and Infinite row models. **Enterprise** (commercial licence) adds, among others, the Server-Side Row Model, **row grouping with aggregation, pivot mode**, Excel export and integrated charts. If you need pivoting on Community, compute the pivot yourself (e.g. in Wasm) and feed the grid a flat result with generated columns.

### Q5. What is an index permutation and why sort that instead of the rows? ⭐ Frequently asked

A permutation is a `Uint32Array` of row ids in display order, e.g. `[3, 0, 2, 1]`. Sorting the permutation by a key column means you never move the actual row data (columns stay in place), the sort moves 4-byte ids instead of whole records, and switching sort keys or resetting is cheap.

```rust
pub fn sort_perm_by_f64(col: &[f64]) -> Vec<u32> {
    let mut perm: Vec<u32> = (0..col.len() as u32).collect();
    perm.sort_by(|&a, &b| col[a as usize].total_cmp(&col[b as usize]));
    perm
}
```

### Q6. What is a stable sort and why does a grid need one?

A stable sort keeps equal elements in their previous relative order. Users expect "sort by status, then by date" (click date, then click status) to keep dates ordered within each status. Rust's `sort_by` is stable; `sort_unstable_by` is faster but does not guarantee order of equal keys. JS `Array.prototype.sort` has been required to be stable since ES2019.

### Q7. Client-side vs server-style paging: what's the difference?

- **Client-side**: the grid has all rows in JS and pages/virtualizes locally.
- **Server-style**: the grid asks a data source for `rows[start..end]` given sort/filter state. The "server" can be an actual backend — or a **worker with a Wasm index**. The grid holds only the visible window.

---

## Mid level

### Q1. Build a Wasm-held table index that returns a page of rows.

```rust
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct GridIndex {
    price: Vec<f64>,
    qty: Vec<u32>,
    symbol_code: Vec<u32>, // dictionary-encoded strings
    view: Vec<u32>,        // current filtered + sorted row ids
}

#[wasm_bindgen]
impl GridIndex {
    #[wasm_bindgen(constructor)]
    pub fn new(price: Vec<f64>, qty: Vec<u32>, symbol_code: Vec<u32>) -> Result<GridIndex, JsError> {
        let n = price.len();
        if qty.len() != n || symbol_code.len() != n {
            return Err(JsError::new("column length mismatch"));
        }
        Ok(GridIndex { price, qty, symbol_code, view: (0..n as u32).collect() })
    }

    pub fn row_count(&self) -> usize {
        self.view.len()
    }

    /// Row ids for [start, start+count) of the current view.
    pub fn page_ids(&self, start: usize, count: usize) -> Vec<u32> {
        let s = start.min(self.view.len());
        let e = start.saturating_add(count).min(self.view.len());
        self.view[s..e].to_vec()
    }

    /// Packed [price, qty, symbol_code] for the page.
    pub fn page_values(&self, start: usize, count: usize) -> Vec<f64> {
        let s = start.min(self.view.len());
        let e = start.saturating_add(count).min(self.view.len());
        let mut out = Vec::with_capacity((e - s) * 3);
        for &r in &self.view[s..e] {
            let r = r as usize;
            out.extend_from_slice(&[self.price[r], self.qty[r] as f64, self.symbol_code[r] as f64]);
        }
        out
    }
}
```

The UI asks for ~60 rows per scroll; copying 180 numbers is negligible.

### Q2. Add sorting with a stable multi-column comparator.

```rust
use std::cmp::Ordering;

#[derive(Clone, Copy)]
pub enum Key { Price, Qty, Symbol }

pub fn sort_view(view: &mut [u32], price: &[f64], qty: &[u32], sym: &[u32], keys: &[(Key, bool)]) {
    view.sort_by(|&a, &b| {
        let (a, b) = (a as usize, b as usize);
        for &(key, desc) in keys {
            let ord = match key {
                Key::Price => price[a].total_cmp(&price[b]),
                Key::Qty => qty[a].cmp(&qty[b]),
                Key::Symbol => sym[a].cmp(&sym[b]),
            };
            let ord = if desc { ord.reverse() } else { ord };
            if ord != Ordering::Equal {
                return ord;
            }
        }
        Ordering::Equal
    });
}
```

Gotcha: sorting dictionary codes sorts by code, not alphabetically. Either assign codes in sorted string order when building the dictionary, or keep a `rank[code]` table and compare ranks.

### Q3. How do you build a filter index for categorical columns?

For each category code, store the sorted list of row ids (a posting list). Filtering "symbol IN (A, C)" = merge those lists; combining filters = intersect. Bitsets (`Vec<u64>`, one bit per row) are great for dense filters and fast AND/OR.

```rust
pub struct Bitset {
    words: Vec<u64>,
}

impl Bitset {
    pub fn new(n: usize) -> Self {
        Bitset { words: vec![0; n.div_ceil(64)] }
    }
    pub fn set(&mut self, i: usize) {
        self.words[i / 64] |= 1u64 << (i % 64);
    }
    pub fn and_assign(&mut self, other: &Bitset) {
        for (a, b) in self.words.iter_mut().zip(&other.words) {
            *a &= *b;
        }
    }
    pub fn ids(&self) -> Vec<u32> {
        let mut out = Vec::new();
        for (w, &word) in self.words.iter().enumerate() {
            let mut bits = word;
            while bits != 0 {
                let t = bits.trailing_zeros() as usize;
                out.push((w * 64 + t) as u32);
                bits &= bits - 1;
            }
        }
        out
    }
}
```

1M rows = 15,625 words = 125 KB per bitset — cheap to keep one per common filter.

### Q4. Connect a Wasm/worker data source to AG Grid Community's Infinite Row Model.

```ts
import type { GridOptions, IDatasource, IGetRowsParams } from "ag-grid-community";

const datasource: IDatasource = {
  getRows: async (params: IGetRowsParams) => {
    try {
      const { rows, total } = await request<{ rows: object[]; total: number }>({
        type: "page",
        start: params.startRow,
        end: params.endRow,
        sortModel: params.sortModel,
        filterModel: params.filterModel,
      });
      params.successCallback(rows, total);
    } catch {
      params.failCallback();
    }
  },
};

export const gridOptions: GridOptions = {
  rowModelType: "infinite",
  cacheBlockSize: 100,
  datasource,
};
```

The worker applies sort/filter in Wasm (only when the models change), then serves blocks of 100 rows converted to objects — 100 objects, not 5M.

### Q5. Connect the same data source to TanStack Table + TanStack Virtual.

Use **manual** sorting/pagination so TanStack Table only holds state, and fetch the visible window from the worker.

```tsx
const table = useReactTable({
  data: windowRows,              // only the visible window
  columns,
  manualSorting: true,
  manualFiltering: true,
  state: { sorting },
  onSortingChange: setSorting,
  getCoreRowModel: getCoreRowModel(),
});

useEffect(() => {
  const ticket = ++latest.current;
  request({ type: "sort", sorting }).then(() => {
    if (ticket === latest.current) refetchWindow();
  });
}, [sorting]);
```

The virtualizer's `count` is the **total** row count from the worker; `windowRows` is keyed by absolute index (a sparse cache), so items outside the fetched window render placeholders until loaded.

### Q6. How do you generate column definitions from data?

When columns are dynamic (uploaded CSV, pivot output), derive them from a schema the Wasm side returns: name, type, and suggested formatting.

```ts
type ColumnSchema = { key: string; type: "number" | "string" | "date" };

export function toAgGridColumns(schema: ColumnSchema[]) {
  return schema.map((c) => ({
    field: c.key,
    headerName: c.key,
    type: c.type === "number" ? "numericColumn" : undefined,
    valueFormatter:
      c.type === "date" ? (p: { value: number }) => new Date(p.value).toISOString().slice(0, 10) : undefined,
  }));
}
```

Keep formatting (locale, currency) in TS with `Intl`; keep schema inference (sniffing types over sampled rows) in Wasm when it scans large data.

### Q7. Debugging: after sorting by price, row details show the wrong record. What's wrong?

The UI mapped `displayIndex → row data` using the **original** order, or a cached page from before the sort. Fixes: always resolve rows via the current `view[displayIndex] → rowId`, key React rows by `rowId` (not display index), and invalidate cached pages when sort/filter changes (AG Grid: `api.purgeInfiniteCache()`; TanStack: clear your window cache).

---

## Senior

### Q1. Product needs a pivot table (region × month, sum of revenue) over 3M rows, and the team uses AG Grid Community. What do you propose? ⭐ Frequently asked

Pivot mode is Enterprise-only, so compute the pivot in the worker-held Wasm index and render the result as a flat grid with generated columns.

```rust
use std::collections::HashMap;

/// Returns (row_keys, col_keys, values) where values is row-major [rows * cols].
pub fn pivot_sum(row_code: &[u32], col_code: &[u32], measure: &[f64]) -> (Vec<u32>, Vec<u32>, Vec<f64>) {
    let mut rows: Vec<u32> = row_code.to_vec();
    rows.sort_unstable();
    rows.dedup();
    let mut cols: Vec<u32> = col_code.to_vec();
    cols.sort_unstable();
    cols.dedup();
    let r_ix: HashMap<u32, usize> = rows.iter().enumerate().map(|(i, &c)| (c, i)).collect();
    let c_ix: HashMap<u32, usize> = cols.iter().enumerate().map(|(i, &c)| (c, i)).collect();
    let mut values = vec![0.0; rows.len() * cols.len()];
    for ((&r, &c), &m) in row_code.iter().zip(col_code).zip(measure) {
        values[r_ix[&r] * cols.len() + c_ix[&c]] += m;
    }
    (rows, cols, values)
}
```

Trade-offs to state: you lose built-in drill-down/expand UI (build a simple one or accept it); evaluate an Enterprise licence cost vs engineering time; the result size is small (regions × months), so the grid is trivial to render. If codes are dense `0..k`, replace `HashMap` with direct indexing for speed. Copying `row_code` to dedupe costs 12 MB for 3M rows — fine in a worker, but mention it.

### Q2. Compare TanStack Table and AG Grid Community for a large-data product. ⭐ Frequently asked

| Concern | TanStack Table (+ Virtual) | AG Grid Community |
|---------|----------------------------|-------------------|
| Rendering | you build it | built-in, virtualized |
| Bundle | small | large |
| Features out of box | logic only | editing, filters UI, column menus, keyboard nav |
| External data source | very natural (manual modes) | Infinite Row Model |
| Pivot/grouping with aggregation | you build (logic exists for grouping) | Enterprise only |
| Accessibility | your responsibility | largely built-in |

Choose TanStack when the design system demands custom markup and you have the engineering capacity; AG Grid when you need a full-featured grid fast. In both cases, heavy compute on millions of rows belongs in a worker, not in the grid.

### Q3. How do you make sort fast enough for 5M rows, and how do you measure it?

- Sort the permutation, not rows; compare primitive columns, not objects.
- Precompute sort keys: dictionary ranks for strings, `f64` → order-preserving `u64` keys if using radix sort.
- For a single numeric key, a radix sort on `(key, id)` pairs is O(n) and often faster than comparison sorts for millions of rows; for multi-key, a stable comparison sort.
- Cache permutations per sort spec; reuse when only the filter changes (filter the cached sorted permutation with a bitset — it stays sorted).
- Measure in the worker with `performance.now()` around the call, median of several runs, and on a throttled device. Compare with a JS `Uint32Array` + comparator baseline — JS can be surprisingly competitive here.

```rust
/// Map f64 to u64 so that unsigned integer order == f64 total order.
pub fn f64_sort_key(x: f64) -> u64 {
    let bits = x.to_bits();
    if bits >> 63 == 1 { !bits } else { bits | (1 << 63) }
}
```

### Q4. Filter + sort interplay: what order of operations is best?

If the sort spec is stable and filters change often: keep a cached **sorted permutation** and apply the filter bitset to it (`perm.iter().filter(|id| bits.get(id))`) — O(n), no re-sort, order preserved. If the filter is very selective (e.g. 1% of rows): filter first, then sort the small result. Choose dynamically based on estimated selectivity (popcount of the bitset).

### Q5. Failure modes of server-style paging against a worker.

- **Out-of-order pages** after a sort change → include a `viewVersion` in each response; drop mismatches.
- **Scroll storms** → debounce/merge range requests; fetch blocks aligned to 100 rows.
- **Total count changes** during scroll after filter → reset scroll or clamp; communicate it in UI.
- **Selection by display index** breaks after re-sort → store selections as row ids.
- **Editing** → edits must update the Wasm columns and invalidate affected indexes; consider making the grid read-only and editing via a form.

### Q6. Should cell formatting happen in Wasm?

Usually no. Formatting numbers, dates and currencies for ~60 visible rows is trivial in JS, and `Intl.NumberFormat`/`Intl.DateTimeFormat` are locale-correct and already in the browser. Doing it in Rust means shipping locale data (bundle size) and creating strings in Wasm that then need UTF-8 → UTF-16 conversion. Return numbers; format in TS. Exception: exporting millions of rows to CSV, where formatting is part of a bulk byte-producing job.

---

## Architect

### Q1. Build vs buy: AG Grid Enterprise licence or build pivot/grouping in-house on Community + Wasm?

Compare total cost of ownership, not licence price alone:

- **Buy (Enterprise)**: pivot, grouping, server-side row model, Excel export, support; licence cost per developer; dependence on vendor roadmap; still need server/worker data paths for very large data.
- **Build (Community + Wasm pivot)**: engineering time to build and maintain UI (expand/collapse, totals, column groups), accessibility, tests; full control; no licence.

Decision inputs: number of apps needing pivot, required features, team capacity, and time-to-market. Often: buy for broad internal-tool needs; build a narrow pivot when only one view needs it and data must stay in a Wasm index anyway.

### Q2. What should a platform "data grid standard" define?

- One or two approved grid stacks (e.g. AG Grid for feature-rich internal tools, TanStack Table + Virtual for custom design-system tables).
- A **data source interface** (`getRows(start, end, sort, filter) → {rows, total, version}`) implemented by backend APIs or Wasm workers — grids never hold full datasets.
- Row identity rules (stable row ids), selection model, formatting via `Intl`, accessibility requirements, and performance budgets (scroll at display refresh rate on the reference device).

### Q3. Server-side vs client-side (Wasm) indexes: how do you choose per product?

Client-side Wasm indexes suit bounded datasets that users explore interactively and repeatedly (instant sort/filter, offline, privacy). Server-side suits very large, shared or permission-filtered data, and audit requirements. Hybrid: server filters to the user's working set; Wasm provides instant interactions within it. Define the size threshold per device class and route accordingly.

### Q4. How do you migrate many existing grids to a virtualized, data-source-driven model?

1. Introduce the data source interface with an in-memory implementation (wrapping existing arrays) — no behaviour change.
2. Migrate grids to virtualization one by one, keyed by stable row ids.
3. Swap in worker/Wasm data sources for the heaviest grids, behind flags.
4. Track per-grid metrics (rows, render time, scroll jank) to prioritise.

### Q5. How do you govern column definitions across apps?

Generate column definitions from a shared schema (name, type, unit, format, sortable, filterable, sensitivity), so all grids format and validate the same way. Include a **sensitivity flag** to hide or mask PII columns by default, which matters for clinical/financial data. Version the schema alongside the backend contract.

### Q6. What are the long-term maintenance risks of a custom Wasm grid engine?

Bus factor on the Rust code, feature creep (every grid feature request lands on the index), divergence from the grid library's own sort/filter semantics, and accessibility gaps in custom UI. Mitigate with a narrow, documented engine scope (index, sort, filter, page, pivot), parity tests against the grid library's client-side model on small data, and a clear owner.

---

## Production scenarios

### P1. Scrolling a large grid stutters after a feature release

**Situation:** After adding a "status badge" column, scroll on a 500k-row grid drops frames; complaints from operations staff.

**First 15 minutes:** Performance-record a scroll; look for expensive cell renderers, layout thrash (measuring DOM in renderers), and data fetch per scroll event.

**Root-cause candidates:** Heavy React cell components; dynamic row heights forcing measurement; a page request fired on every scroll event; formatting objects (`new Intl.NumberFormat`) created per cell.

**Fix and prevention:** Memoise/simplify renderers; fixed row height; debounce and block-align page requests; cache formatters; add a scroll-performance test (frame timing) in CI with synthetic data.

**What interviewers listen for:** Separating rendering cost from data cost; small, targeted fixes with a guarding test.

### P2. Wrong record opened after sort

**Situation:** A user sorted by date, clicked a row and edited a different record. This is a data-integrity incident.

**First 15 minutes:** Treat as severity-high; disable editing from the grid via flag if needed; reproduce; inspect how click handlers resolve rows (display index vs row id).

**Root-cause candidates:** Display index used as identity; stale page cache after sort; React keys by index causing reused row state.

**Fix and prevention:** Resolve by row id everywhere; key rows by id; invalidate caches on view version change; add an end-to-end test (sort → click → verify id); audit other grids for the same pattern.

**What interviewers listen for:** Prioritising data integrity, containment first, and a systemic audit.

### P3. Pivot totals don't match the backend report

**Situation:** The Wasm-computed pivot shows revenue totals that differ from finance's report.

**First 15 minutes:** Pick one cell; recompute from raw rows in a script; compare filters, time zone of month boundaries, and currency handling.

**Root-cause candidates:** Month bucketing in UTC vs local; excluded NaN/invalid rows; float accumulation vs decimal; duplicate rows from a join on import.

**Fix and prevention:** Agree on semantics (time zone, inclusion rules); use integer minor units; differential tests against backend fixtures; show "computed from N rows, M excluded".

**What interviewers listen for:** Defining semantics with stakeholders, not just fixing code.

### P4. Sort by name is "wrong" for some users

**Situation:** Users in Sweden/Germany report names sorted incorrectly (e.g. `Ä`, `Ö` positions) after the Wasm sort migration.

**First 15 minutes:** Check how string ranks are computed (byte order vs locale collation).

**Root-cause candidates:** Dictionary codes ordered by UTF-8 byte order in Rust instead of `Intl.Collator` order.

**Fix and prevention:** Compute dictionary ranks in JS with `Intl.Collator(locale)` once (only unique values), pass `rank[code]` to Wasm, sort by rank; test with locale fixtures.

**What interviewers listen for:** Splitting the problem: locale-aware ordering in JS (small unique set), bulk sort in Wasm.

### P5. Grid shows an inconsistent total count while filtering

**Situation:** The "rows: N" indicator and scrollbar jump around while typing in a filter box; occasionally the grid shows blank rows at the end.

**First 15 minutes:** Log view versions in page responses; check whether total count and page data come from different requests.

**Root-cause candidates:** Count from one filter state, pages from another; no versioning; cache not purged.

**Fix and prevention:** Return `{rows, total, version}` atomically; purge caches on version change; debounce filter input; e2e test typing quickly.

**What interviewers listen for:** Consistent snapshots across async requests.

---

## Practice exercises

1. **Dictionary encoding with sorted ranks.** Given `Vec<String>` symbols, produce `codes: Vec<u32>` and `dict: Vec<String>` such that sorting by code equals alphabetical sort.
   *Outline:* collect unique strings into a `BTreeSet` (sorted), build `HashMap<&str, u32>` from enumerate, map each symbol to its code. Test: sorting codes numerically yields alphabetically sorted symbols.

2. **Range filter + bitset.** Implement `price_between(lo, hi) -> Bitset` and combine it with a symbol filter bitset using AND; return the first page of ids from a cached sorted permutation.
   *Outline:* set bits where `lo <= p && p <= hi` (NaN excluded naturally); `and_assign`; iterate the sorted perm, keep ids where bit set, stop after `count` items past `start`.

3. **AG Grid Infinite with versioning.** Add `viewVersion` to the worker's page responses and make the datasource ignore stale responses.
   *Outline:* increment version on sort/filter in the worker; include it in responses; the datasource captures the version at request time and calls `failCallback()` (or retries) if mismatched; call `purgeInfiniteCache()` on model change.

## Further reading

- [TanStack Table](https://tanstack.com/table/latest)
- [TanStack Virtual](https://tanstack.com/virtual/latest)
- [AG Grid documentation](https://www.ag-grid.com/) — Infinite Row Model, Community vs Enterprise feature comparison
- [MDN: Typed arrays](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Typed_arrays)
- [The Rust book — Common collections](https://doc.rust-lang.org/book/ch08-00-common-collections.html)
- [Rust std: slice::sort_by (stable)](https://doc.rust-lang.org/std/primitive.slice.html#method.sort_by)
- Repository: [frontend-analytics demo](../../demos/frontend-analytics/README.md), [clinical-ops demo](../../demos/clinical-ops/README.md)

[← Back to the question bank index](README.md)
