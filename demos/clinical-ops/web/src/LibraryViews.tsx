import { useEffect, useRef, useState } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import { useVirtualizer } from "@tanstack/react-virtual";
import { COUNTRIES, PAGE_SIZE, ROW_HEIGHT, STATUSES, type SubjectRow } from "./model";
import { evictPages, loadPageOnce, pagesForRange } from "./libraryAdapters";

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

interface EChartProps {
  option: EChartsOption;
  height: number;
  label: string;
  /** Text alternative for the canvas: rendered as a visually hidden table for screen readers. */
  summary?: { columns: [string, string]; rows: Array<[string, string]> };
}

export function EChart({ option, height, label, summary }: EChartProps) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<ReturnType<typeof echarts.init>>();

  useEffect(() => {
    const element = container.current;
    if (!element) {
      return;
    }
    const instance = echarts.init(element);
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true });
  }, [option]);

  return (
    <>
      {/* The canvas is hidden from assistive tech; the table below carries the same data. */}
      <div ref={container} style={{ height }} role="img" aria-label={label} />
      {summary ? (
        <table className="sr-only">
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{summary.columns[0]}</th>
              <th scope="col">{summary.columns[1]}</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map(([name, value]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}

const MAX_CACHED_PAGES = 12;

interface LibraryGridProps {
  rowCount: number;
  fetchPage: (offset: number, limit: number) => Promise<SubjectRow[] | undefined>;
  onError?: (error: unknown) => void;
}

/**
 * TanStack Virtual over a worker-paged dataset: the virtualizer knows the total row count,
 * and pages are fetched lazily for whatever range is on screen (server-style paging, but the
 * "server" is the Wasm worker). The parent remounts this component with a new `key` whenever
 * filters change, which resets the page cache and scroll position in one step.
 */
export function LibrarySubjectGrid({ rowCount, fetchPage, onError }: LibraryGridProps) {
  const scrollElement = useRef<HTMLDivElement>(null);
  const inFlight = useRef(new Set<number>());
  const mounted = useRef(true);
  const [pages, setPages] = useState(new Map<number, SubjectRow[]>());
  const [failedPages, setFailedPages] = useState<ReadonlySet<number>>(new Set());
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollElement.current,
    estimateSize: () => ROW_HEIGHT,
    // The sticky header occupies one row above the list, so offsets start after it.
    scrollMargin: ROW_HEIGHT,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();
  const needed = pagesForRange(items[0]?.index ?? 0, items[items.length - 1]?.index ?? -1, PAGE_SIZE);
  const neededKey = needed.join(",");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    for (const page of needed) {
      // Failed pages wait for an explicit Retry instead of refetching on every scroll.
      if (pages.has(page) || failedPages.has(page)) {
        continue;
      }
      // A mounted flag (not a per-run flag) guards updates: re-running this effect must not
      // discard pages that are still in flight. Filter changes remount the grid via `key`.
      loadPageOnce(inFlight.current, page, () => fetchPage(page * PAGE_SIZE, PAGE_SIZE))?.then(
        (rows) => {
          if (mounted.current && rows) {
            setPages((current) => evictPages(new Map(current).set(page, rows), needed, MAX_CACHED_PAGES));
          }
        },
        (error: unknown) => {
          if (mounted.current) {
            setFailedPages((current) => new Set(current).add(page));
            onError?.(error);
          }
        },
      );
    }
    // neededKey summarizes `needed`; pages is read for membership only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededKey, fetchPage, failedPages]);

  return (
    <div ref={scrollElement} className="grid-scroll" tabIndex={0} role="grid" aria-rowcount={rowCount + 1}>
      <div className="grid-content">
        <div className="data-row header-row" role="row">
          {["Subject ref", "Site", "Region", "Status", "Study week", "Visit adherence"].map((label) => (
            <span key={label} role="columnheader">{label}</span>
          ))}
        </div>
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {items.map((item) => {
            const pageIndex = Math.floor(item.index / PAGE_SIZE);
            const row = pages.get(pageIndex)?.[item.index % PAGE_SIZE];
            return (
              <div
                key={item.key}
                className="data-row subject-row"
                role="row"
                aria-rowindex={item.index + 2}
                style={{ top: 0, transform: `translateY(${item.start - ROW_HEIGHT}px)` }}
              >
                {row ? (
                  <>
                    <span className="subject-ref">SUB-{String(row.subjectId).padStart(6, "0")}</span>
                    <span>Site {String(row.site + 1).padStart(2, "0")}</span>
                    <span>{COUNTRIES[row.country] ?? "Unknown"}</span>
                    <span>{STATUSES[row.status] ?? "Unknown"}</span>
                    <span>Week {row.week + 1}</span>
                    <span>{row.status === 0 || row.status === 2 ? "—" : `${row.adherence}%`}</span>
                  </>
                ) : failedPages.has(pageIndex) ? (
                  <span className="muted">
                    Couldn’t load these rows.{" "}
                    <button type="button" className="link-button" onClick={() => setFailedPages(new Set())}>
                      Retry
                    </button>
                  </span>
                ) : (
                  <span className="muted">Loading…</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
