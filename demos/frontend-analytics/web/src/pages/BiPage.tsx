import { useMemo, useState } from "react";
import { AllCommunityModule, ModuleRegistry, type ColDef } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EngineBar } from "../components/EngineBar.tsx";
import { useScenario } from "../components/useScenario.ts";
import { formatMeasure, toPivotGrid, toStackedBars, type PivotGridRow } from "../adapters/pivotViews.ts";
import { DIMENSIONS, MEASURES } from "../kernels/csvPivot.ts";
import { DATASET_SIZES, type BiQuery, type QueryResult } from "../worker/protocol.ts";

ModuleRegistry.registerModules([AllCommunityModule]);

type BiResult = Extract<QueryResult, { scenario: "bi" }>;

const DEFAULT_COLUMN: ColDef<PivotGridRow> = { sortable: true, resizable: true, flex: 1, minWidth: 120 };

export function BiPage() {
  const [rowDimension, setRowDimension] = useState<string>("region");
  const [colDimension, setColDimension] = useState<string>("category");
  const [measure, setMeasure] = useState<string>("revenue");
  const query = useMemo<BiQuery>(() => ({ scenario: "bi", rowDimension, colDimension, measure }), [rowDimension, colDimension, measure]);
  const state = useScenario<BiResult>("bi", query);
  const result = state.result;
  // Header and formatting must describe the pivot that was computed, even mid-update.
  const computed = state.resultQuery?.scenario === "bi" ? state.resultQuery : query;

  const grid = useMemo(
    () => (result ? toPivotGrid(result, computed.rowDimension, computed.measure) : undefined),
    [result, computed.rowDimension, computed.measure],
  );
  const bars = useMemo(() => (result ? toStackedBars(result) : undefined), [result]);

  return (
    <article className="scenario">
      <header>
        <h2>E-commerce BI: CSV import, group-by, and pivot</h2>
        <p>
          The CSV is parsed and dictionary-encoded once in Rust. AG Grid Community has no pivot mode, so the
          pivot is computed in Wasm and the grid receives flat rows with generated column definitions.
        </p>
      </header>
      <EngineBar state={state} sizes={DATASET_SIZES.bi} unit="orders" />
      <div className="controls">
        <DimensionSelect label="Rows" value={rowDimension} onChange={setRowDimension} />
        <DimensionSelect label="Columns" value={colDimension} onChange={setColDimension} />
        <label>
          Measure
          <select value={measure} onChange={(event) => setMeasure(event.currentTarget.value)}>
            {MEASURES.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        {result && (
          <span className="hint">
            {result.rowCount.toLocaleString()} valid rows · {result.errorCount.toLocaleString()} rejected
          </span>
        )}
      </div>
      <section className="panel">
        <h3>Pivot (AG Grid Community)</h3>
        <div style={{ height: 380 }}>
          {grid && (
            <AgGridReact<PivotGridRow>
              rowData={grid.rowData}
              columnDefs={grid.columnDefs}
              pinnedBottomRowData={grid.pinnedBottomRowData}
              defaultColDef={DEFAULT_COLUMN}
              getRowId={(params) => String(params.data.key)}
            />
          )}
        </div>
      </section>
      <section className="panel">
        <h3>Stacked comparison (Recharts)</h3>
        {bars && (
          // Recharts renders SVG: ideal for tens of bars, not for tens of thousands of points.
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={bars.data}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis tickFormatter={(value: number) => formatMeasure(computed.measure, value)} width={90} />
              <Tooltip formatter={(value) => formatMeasure(computed.measure, Number(value))} />
              <Legend />
              {bars.series.map((series) => (
                <Bar key={series.dataKey} dataKey={series.dataKey} name={series.name} stackId="pivot" fill={series.color} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </section>
      {result && result.errors.length > 0 && (
        <details className="panel">
          <summary>Rejected rows (first {result.errors.length})</summary>
          <ul>{result.errors.map((message) => <li key={message}>{message}</li>)}</ul>
        </details>
      )}
    </article>
  );
}

function DimensionSelect({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {DIMENSIONS.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>
    </label>
  );
}
