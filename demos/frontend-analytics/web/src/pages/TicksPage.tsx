import { useMemo, useState, type CSSProperties } from "react";
import { flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { EChart } from "../components/EChart.tsx";
import { EngineBar } from "../components/EngineBar.tsx";
import { useScenario } from "../components/useScenario.ts";
import { toCandlestickOption } from "../adapters/echartsCandles.ts";
import { orderBookColumns, spread, toOrderBookRows } from "../adapters/orderBookTable.ts";
import { DATASET_SIZES, type QueryResult, type TicksQuery } from "../worker/protocol.ts";

type TicksResult = Extract<QueryResult, { scenario: "ticks" }>;

const TIMEFRAMES = [
  { label: "1 second", ms: 1_000 },
  { label: "5 seconds", ms: 5_000 },
  { label: "1 minute", ms: 60_000 },
  { label: "5 minutes", ms: 300_000 },
  { label: "15 minutes", ms: 900_000 },
];

export function TicksPage() {
  const [bucketMs, setBucketMs] = useState(60_000);
  const [tickSize, setTickSize] = useState(0.01);
  const query = useMemo<TicksQuery>(() => ({ scenario: "ticks", bucketMs, tickSize, levels: 15 }), [bucketMs, tickSize]);
  const state = useScenario<TicksResult>("ticks", query);
  const result = state.result;
  // Label candles with the timeframe they were computed for, not the one just selected.
  const resultBucketMs = state.resultQuery?.scenario === "ticks" ? state.resultQuery.bucketMs : bucketMs;

  const option = useMemo(() => (result ? toCandlestickOption(result.bars, resultBucketMs) : undefined), [result, resultBucketMs]);
  const rows = useMemo(() => (result ? toOrderBookRows(result.depth) : []), [result]);
  const table = useReactTable({ data: rows, columns: orderBookColumns, getCoreRowModel: getCoreRowModel(), getRowId: (row) => row.id });
  const currentSpread = spread(rows);

  return (
    <article className="scenario">
      <header>
        <h2>Market data: OHLC candles, VWAP, and order-book depth</h2>
        <p>
          Every timeframe change re-buckets the full tick history in the worker. Rust keeps the ticks in a
          retained <code>TickStore</code>, so only the compact bar array crosses back to JavaScript.
        </p>
      </header>
      <EngineBar state={state} sizes={DATASET_SIZES.ticks} unit="ticks" />
      <div className="controls">
        <label>
          Timeframe
          <select value={bucketMs} onChange={(event) => setBucketMs(Number(event.currentTarget.value))}>
            {TIMEFRAMES.map((frame) => (
              <option key={frame.ms} value={frame.ms}>{frame.label}</option>
            ))}
          </select>
        </label>
        <label>
          Price grouping
          <select value={tickSize} onChange={(event) => setTickSize(Number(event.currentTarget.value))}>
            {[0.01, 0.05, 0.1, 0.5].map((size) => (
              <option key={size} value={size}>{size.toFixed(2)}</option>
            ))}
          </select>
        </label>
        <span className="hint">{result ? `${(result.bars.length / 7).toLocaleString()} candles` : ""}</span>
      </div>
      <div className="split">
        <section className="panel grow">
          {option ? <EChart option={option} height={460} label="Candlestick price chart with VWAP and volume" /> : <p className="placeholder">Loading…</p>}
        </section>
        <section className="panel order-book" aria-label="Order book">
          <h3>Order book {currentSpread !== undefined && <small>spread {currentSpread.toFixed(2)}</small>}</h3>
          <table>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => (
                    <th key={header.id} scope="col">{flexRender(header.column.columnDef.header, header.getContext())}</th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className={row.original.side}
                  // Depth bar drawn with a gradient: no extra DOM nodes per row.
                  style={{ "--depth": `${row.original.depthPercent}%` } as CSSProperties}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </article>
  );
}
