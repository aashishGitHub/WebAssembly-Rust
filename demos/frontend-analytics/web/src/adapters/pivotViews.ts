/**
 * AG Grid Community and Recharts adapters for the BI pivot.
 *
 * Pivot keys such as "Beauty, Health" or "v1.2" become *generated* field ids (`c0`, `s0`):
 * both AG Grid `field` and Recharts `dataKey` treat dots as nested property paths, so using
 * raw business values as keys silently produces empty cells.
 */
import type { ColDef } from "ag-grid-community";
import type { Pivot } from "../kernels/csvPivot.ts";

export type PivotGridRow = Record<string, string | number>;

export interface PivotGridModel {
  columnDefs: ColDef<PivotGridRow>[];
  rowData: PivotGridRow[];
  pinnedBottomRowData: PivotGridRow[];
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const integer = new Intl.NumberFormat("en-US");

export function formatMeasure(measure: string, value: number): string {
  return measure === "revenue" ? money.format(value) : integer.format(value);
}

export function toPivotGrid(pivot: Pivot, rowDimension: string, measure: string): PivotGridModel {
  const cols = pivot.colKeys.length;
  const formatter = (params: { value: unknown }) =>
    typeof params.value === "number" ? formatMeasure(measure, params.value) : String(params.value ?? "");

  const columnDefs: ColDef<PivotGridRow>[] = [
    { field: "key", headerName: rowDimension, pinned: "left", minWidth: 160 },
    ...pivot.colKeys.map(
      (key, index): ColDef<PivotGridRow> => ({
        field: `c${index}`,
        headerName: key,
        type: "rightAligned",
        valueFormatter: formatter,
      }),
    ),
    { field: "total", headerName: "Total", type: "rightAligned", valueFormatter: formatter, pinned: "right", sort: "desc" },
  ];

  const columnTotals = new Array<number>(cols).fill(0);
  const rowData = pivot.rowKeys.map((key, rowIndex) => {
    const row: PivotGridRow = { key };
    let total = 0;
    for (let col = 0; col < cols; col += 1) {
      const value = pivot.values[rowIndex * cols + col];
      row[`c${col}`] = value;
      columnTotals[col] += value;
      total += value;
    }
    row.total = total;
    return row;
  });

  const totalsRow: PivotGridRow = { key: "Total" };
  columnTotals.forEach((value, col) => {
    totalsRow[`c${col}`] = value;
  });
  totalsRow.total = columnTotals.reduce((sum, value) => sum + value, 0);
  return { columnDefs, rowData, pinnedBottomRowData: [totalsRow] };
}

export interface StackedBarModel {
  data: Array<Record<string, string | number>>;
  series: Array<{ dataKey: string; name: string; color: string }>;
}

const PALETTE = ["#2563eb", "#16a34a", "#f59e0b", "#db2777", "#7c3aed", "#0891b2", "#65a30d", "#ea580c"];

export function toStackedBars(pivot: Pivot): StackedBarModel {
  const cols = pivot.colKeys.length;
  return {
    data: pivot.rowKeys.map((name, rowIndex) => {
      const entry: Record<string, string | number> = { name };
      for (let col = 0; col < cols; col += 1) {
        entry[`s${col}`] = Math.round(pivot.values[rowIndex * cols + col] * 100) / 100;
      }
      return entry;
    }),
    series: pivot.colKeys.map((name, col) => ({ dataKey: `s${col}`, name, color: PALETTE[col % PALETTE.length] })),
  };
}
