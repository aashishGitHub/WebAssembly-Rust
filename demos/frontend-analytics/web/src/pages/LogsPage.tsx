import { useDeferredValue, useMemo, useRef, useState } from "react";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { EngineBar } from "../components/EngineBar.tsx";
import { useScenario } from "../components/useScenario.ts";
import { highlightSegments, logColumns, parseLogLine, type LogRow } from "../adapters/logTable.ts";
import { DATASET_SIZES, type LogsQuery, type QueryResult } from "../worker/protocol.ts";

type LogsResult = Extract<QueryResult, { scenario: "logs" }>;

const ROW_HEIGHT = 30;
const RESULT_LIMIT = 10_000;
const EXAMPLES = ["error pay*", "service=checkout status=503", "warn slow", "upstream timeout", "region=eu-west latency_ms=9*"];

export function LogsPage() {
  const [input, setInput] = useState("error pay*");
  // Typing stays responsive: React renders keystrokes first and the query catches up.
  const deferred = useDeferredValue(input);
  const query = useMemo<LogsQuery>(() => ({ scenario: "logs", query: deferred, limit: RESULT_LIMIT }), [deferred]);
  const state = useScenario<LogsResult>("logs", query);
  const result = state.result;

  const rows = useMemo<LogRow[]>(() => (result ? result.lines.map((line, index) => parseLogLine(result.ids[index], line)) : []), [result]);
  const columns = useMemo<ColumnDef<LogRow, unknown>[]>(
    () =>
      logColumns.map((column) =>
        "accessorKey" in column && column.accessorKey === "message"
          ? {
              ...column,
              cell: (context) =>
                highlightSegments(String(context.getValue()), deferred).map((segment, index) =>
                  segment.match ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>,
                ),
            }
          : column,
      ),
    [deferred],
  );
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });
  const tableRows = table.getRowModel().rows;

  const scrollElement = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollElement.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const template = table.getVisibleLeafColumns().map((column) => `${column.getSize()}px`).join(" ");

  return (
    <article className="scenario">
      <header>
        <h2>Log search: inverted index with search-as-you-type</h2>
        <p>
          Rust tokenizes every line once into posting lists. Each keystroke intersects sorted lists (AND) and
          expands <code>prefix*</code> terms, so queries touch matching lines only — not the whole log.
        </p>
      </header>
      <EngineBar state={state} sizes={DATASET_SIZES.logs} unit="lines" />
      <div className="controls">
        <label className="grow">
          Search
          <input
            type="search"
            value={input}
            onChange={(event) => setInput(event.currentTarget.value)}
            placeholder="e.g. error pay*"
            aria-describedby="log-result-count"
          />
        </label>
        <div className="chips" aria-label="Example queries">
          {EXAMPLES.map((example) => (
            <button type="button" key={example} onClick={() => setInput(example)}>{example}</button>
          ))}
        </div>
      </div>
      <p id="log-result-count" className="hint" aria-live="polite">
        {result ? `${result.total.toLocaleString()} matching lines${result.total > RESULT_LIMIT ? ` (showing first ${RESULT_LIMIT.toLocaleString()})` : ""}` : ""}
      </p>
      <section className="panel">
        <div className="log-grid" role="grid" aria-rowcount={tableRows.length + 1} aria-colcount={columns.length}>
          <div className="log-row log-head" role="row" aria-rowindex={1} style={{ gridTemplateColumns: template }}>
            {table.getHeaderGroups()[0]?.headers.map((header) => (
              <div key={header.id} role="columnheader">{flexRender(header.column.columnDef.header, header.getContext())}</div>
            ))}
          </div>
          <div ref={scrollElement} className="log-scroll" tabIndex={0}>
            {/* Only visible rows exist in the DOM; the spacer preserves the full scroll height. */}
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((item) => {
                const row = tableRows[item.index];
                return (
                  <div
                    key={row.id}
                    role="row"
                    aria-rowindex={item.index + 2}
                    className={`log-row level-${row.original.level.toLowerCase()}`}
                    style={{ gridTemplateColumns: template, transform: `translateY(${item.start}px)`, height: ROW_HEIGHT }}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <div key={cell.id} role="gridcell">{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </article>
  );
}
