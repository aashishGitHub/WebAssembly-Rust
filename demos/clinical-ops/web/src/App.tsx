import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EChart, LibrarySubjectGrid } from "./LibraryViews";
import { toSiteBarOption, toSiteSummaryRows, toTrendOption, toTrendSummaryRows } from "./libraryAdapters";
import {
  COUNTRIES,
  getVirtualPageWindow,
  HEADER_WIDTH,
  PAGE_SIZE,
  ROW_HEIGHT,
  ROW_WIDTH,
  SITE_COUNT,
  SITE_WIDTH,
  SUMMARY_LENGTH,
  VISIBLE_ROWS,
  WEEK_COUNT,
  type DashboardSummary,
  type SiteMetric,
  type SubjectRow,
} from "./model";
import type {
  WorkerRequestPayload,
  WorkerResponse,
} from "./workerProtocol";

const DATASET_SIZES = [10_000, 100_000, 250_000];
const SEED = 27_120_26;

interface PendingRequest {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
}

interface BenchmarkResult {
  jsMedianMs: number;
  wasmMedianMs: number;
  wasmInitMs: number;
  parity: boolean;
  repetitions: number;
}

function decodeSummary(packed: Uint32Array): DashboardSummary {
  if (packed.length !== SUMMARY_LENGTH) {
    throw new Error("Analytics result did not match the expected schema");
  }

  const sites: SiteMetric[] = [];
  const siteStart = HEADER_WIDTH + WEEK_COUNT;
  for (let index = 0; index < SITE_COUNT; index += 1) {
    const offset = siteStart + index * SITE_WIDTH;
    sites.push({
      site: index,
      screened: packed[offset + 1],
      enrolled: packed[offset + 2],
      screenFailed: packed[offset + 3],
      adherenceTotal: packed[offset + 4],
    });
  }

  return {
    screened: packed[0],
    enrolled: packed[1],
    screenFailed: packed[2],
    active: packed[3],
    completed: packed[4],
    adherenceTotal: packed[5],
    adherenceCount: packed[6],
    weekly: Array.from(packed.slice(HEADER_WIDTH, HEADER_WIDTH + WEEK_COUNT)),
    sites,
  };
}

function decodeRows(packed: Uint32Array): SubjectRow[] {
  if (packed.length % ROW_WIDTH !== 0) {
    throw new Error("Grid page had an invalid row shape");
  }

  const result: SubjectRow[] = [];
  for (let offset = 0; offset < packed.length; offset += ROW_WIDTH) {
    result.push({
      subjectId: packed[offset],
      site: packed[offset + 1],
      country: packed[offset + 2],
      status: packed[offset + 3],
      week: packed[offset + 4],
      adherence: packed[offset + 5],
    });
  }
  return result;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatDuration(value: number): string {
  return value < 10 ? `${value.toFixed(2)} ms` : `${value.toFixed(1)} ms`;
}

export default function App() {
  const workerRef = useRef<Worker | undefined>(undefined);
  const requestId = useRef(1);
  const pending = useRef(new Map<number, PendingRequest>());
  const initializeTicket = useRef(0);
  const analysisTicket = useRef(0);
  const benchmarkTicket = useRef(0);
  const [datasetSize, setDatasetSize] = useState(100_000);
  const [ready, setReady] = useState(false);
  const [recordCount, setRecordCount] = useState(0);
  const [generationMs, setGenerationMs] = useState(0);
  const [wasmInitMs, setWasmInitMs] = useState(0);
  const [wasmLoadMs, setWasmLoadMs] = useState(0);
  const [country, setCountry] = useState(-1);
  const [statusFilter, setStatusFilter] = useState(-1);
  const [summary, setSummary] = useState<DashboardSummary>();
  const [forecast, setForecast] = useState<Float64Array>();
  const [analysisMs, setAnalysisMs] = useState(0);
  const [benchmark, setBenchmark] = useState<BenchmarkResult>();
  const [benchmarkBusy, setBenchmarkBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState("Preparing deterministic synthetic data…");
  const [frameGapMs, setFrameGapMs] = useState(0);
  // "svg" = hand-built learning version; "library" = ECharts + TanStack Virtual.
  const [renderer, setRenderer] = useState<"svg" | "library">("svg");
  const reportGridError = useCallback((error: unknown) => {
    setStatusMessage(error instanceof Error ? error.message : String(error));
  }, []);

  function invalidateBenchmark(): void {
    // A completed comparison is only meaningful for the dataset and filters it measured.
    benchmarkTicket.current += 1;
    setBenchmark(undefined);
    setBenchmarkBusy(false);
  }

  const request = useCallback((payload: WorkerRequestPayload): Promise<WorkerResponse> => {
    const worker = workerRef.current;
    if (!worker) {
      return Promise.reject(new Error("Analytics worker is not available"));
    }

    const id = requestId.current++;
    return new Promise((resolve, reject) => {
      pending.current.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id });
    });
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL("./analytics.worker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      const requestState = pending.current.get(message.id);
      if (!requestState) {
        return;
      }
      pending.current.delete(message.id);
      if (message.type === "error") {
        requestState.reject(new Error(message.message));
      } else {
        requestState.resolve(message);
      }
    });
    worker.addEventListener("error", (event) => {
      const error = new Error(event.message || "Analytics worker failed");
      for (const requestState of pending.current.values()) {
        requestState.reject(error);
      }
      pending.current.clear();
    });

    return () => {
      worker.terminate();
      workerRef.current = undefined;
      for (const requestState of pending.current.values()) {
        requestState.reject(new Error("Analytics worker stopped"));
      }
      pending.current.clear();
    };
  }, []);

  useEffect(() => {
    let lastFrame = 0;
    let lastReport = 0;
    let maxGap = 0;
    let animationId = 0;

    function measureFrame(now: number): void {
      if (lastFrame > 0) {
        maxGap = Math.max(maxGap, now - lastFrame);
      }
      lastFrame = now;
      if (now - lastReport >= 750) {
        setFrameGapMs(maxGap);
        maxGap = 0;
        lastReport = now;
      }
      animationId = requestAnimationFrame(measureFrame);
    }

    animationId = requestAnimationFrame(measureFrame);
    return () => cancelAnimationFrame(animationId);
  }, []);

  useEffect(() => {
    const ticket = ++initializeTicket.current;
    setReady(false);
    setSummary(undefined);
    setForecast(undefined);
    setStatusMessage(`Generating ${formatNumber(datasetSize)} synthetic records…`);

    void request({ type: "initialize", size: datasetSize, seed: SEED })
      .then((response) => {
        if (ticket !== initializeTicket.current) {
          return;
        }
        if (response.type !== "ready") {
          throw new Error("Worker did not return the expected dataset-ready message");
        }
        setRecordCount(response.recordCount);
        setGenerationMs(response.generationMs);
        setWasmInitMs(response.wasmInitMs);
        setWasmLoadMs(response.wasmLoadMs);
        setReady(true);
        setStatusMessage("Dataset ready. Filters and charts are calculated in the worker.");
      })
      .catch((error: unknown) => {
        if (ticket === initializeTicket.current) {
          setStatusMessage(error instanceof Error ? error.message : String(error));
        }
      });

    return () => {
      initializeTicket.current += 1;
    };
  }, [datasetSize, request]);

  useEffect(() => {
    if (!ready) {
      return;
    }

    const ticket = ++analysisTicket.current;
    setBusy(true);
    void request({
      type: "dashboard",
      mode: "wasm",
      filters: { country, status: statusFilter },
    })
      .then((response) => {
        if (ticket !== analysisTicket.current) {
          return;
        }
        if (response.type !== "dashboard") {
          throw new Error("Worker did not return dashboard metrics");
        }
        setSummary(decodeSummary(response.summary));
        setForecast(response.forecast);
        setAnalysisMs(response.computeMs);
        setStatusMessage("Dashboard refreshed with the selected filters.");
      })
      .catch((error: unknown) => {
        if (ticket === analysisTicket.current) {
          // Clear the previous filters' metrics so they are never shown as if they matched the new ones.
          setSummary(undefined);
          setForecast(undefined);
          setStatusMessage(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (ticket === analysisTicket.current) {
          setBusy(false);
        }
      });
  }, [country, ready, request, statusFilter]);

  async function runBenchmark(): Promise<void> {
    const ticket = ++benchmarkTicket.current;
    const filters = { country, status: statusFilter };
    setBenchmarkBusy(true);
    setBenchmark(undefined);
    setStatusMessage("Warming both implementations, then measuring seven paired runs…");
    try {
      const response = await request({
        type: "benchmark",
        filters,
      });
      if (ticket !== benchmarkTicket.current) {
        return;
      }
      if (response.type !== "benchmark") {
        throw new Error("Worker did not return benchmark results");
      }
      setBenchmark({
        jsMedianMs: response.jsMedianMs,
        wasmMedianMs: response.wasmMedianMs,
        wasmInitMs: response.wasmInitMs,
        parity: response.parity,
        repetitions: response.repetitions,
      });
      setStatusMessage(
        response.parity
          ? "Benchmark complete. Results match; interpret timings for this device only."
          : "Benchmark stopped: JavaScript and Wasm results did not match.",
      );
    } catch (error: unknown) {
      if (ticket === benchmarkTicket.current) {
        setStatusMessage(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (ticket === benchmarkTicket.current) {
        setBenchmarkBusy(false);
      }
    }
  }

  const meanAdherence =
    summary && summary.adherenceCount > 0
      ? summary.adherenceTotal / summary.adherenceCount
      : undefined;
  const trendOption = useMemo(
    () => (summary && forecast ? toTrendOption(summary.weekly, forecast) : undefined),
    [summary, forecast],
  );
  const siteOption = useMemo(() => (summary ? toSiteBarOption(summary.sites) : undefined), [summary]);
  const fetchLibraryPage = useCallback(
    async (offset: number, limit: number) => {
      const response = await request({ type: "page", mode: "wasm", filters: { country, status: statusFilter }, offset, limit });
      return response.type === "page" ? decodeRows(response.rows) : undefined;
    },
    [country, request, statusFilter],
  );
  const speedRatio =
    benchmark?.parity && benchmark.wasmMedianMs > 0
      ? benchmark.jsMedianMs / benchmark.wasmMedianMs
      : undefined;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">O</div>
          <div>
            <strong>ORBIT / TRIAL OPS</strong>
            <span>Portfolio engineering demo</span>
          </div>
        </div>
        <div className="synthetic-badge">
          <span aria-hidden="true">●</span> SYNTHETIC DATA · NO PHI
        </div>
      </header>

      <section className="page-heading">
        <div>
          <p className="eyebrow">Clinical operations analytics</p>
          <h1>Study performance</h1>
          <p className="subtitle">
            Explore site enrollment and visit adherence over a generated 26-week study.
            This is operational portfolio data, not a clinical decision tool.
          </p>
        </div>
        <div className="study-chip">
          <span className="study-dot" />
          <span>
            <strong>ORBIT-042</strong>
            <small>Phase III · Synthetic study</small>
          </span>
        </div>
      </section>

      <section className="control-panel" aria-label="Dataset and filters">
        <label>
          Synthetic records
          <select
            value={datasetSize}
            onChange={(event) => {
              invalidateBenchmark();
              setDatasetSize(Number(event.currentTarget.value));
            }}
          >
            {DATASET_SIZES.map((size) => (
              <option key={size} value={size}>
                {formatNumber(size)} records
              </option>
            ))}
          </select>
        </label>
        <label>
          Country / region
          <select
            value={country}
            onChange={(event) => {
              invalidateBenchmark();
              setCountry(Number(event.currentTarget.value));
            }}
          >
            <option value={-1}>All regions</option>
            {COUNTRIES.map((label, index) => (
              <option key={label} value={index}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Latest subject status
          <select
            value={statusFilter}
            onChange={(event) => {
              invalidateBenchmark();
              setStatusFilter(Number(event.currentTarget.value));
            }}
          >
            <option value={-1}>All statuses</option>
            <option value={0}>Screened</option>
            <option value={1}>Enrolled</option>
            <option value={2}>Screen failed</option>
            <option value={3}>Completed</option>
            <option value={4}>Withdrawn</option>
          </select>
        </label>
        <button
          className="benchmark-button"
          disabled={!ready || busy || benchmarkBusy}
          onClick={() => void runBenchmark()}
        >
          {benchmarkBusy ? "Benchmarking…" : "Compare JS vs Wasm"}
        </button>
        <label>
          Rendering
          <select value={renderer} onChange={(event) => setRenderer(event.currentTarget.value as "svg" | "library")}>
            <option value="svg">Hand-built SVG + grid (learning)</option>
            <option value="library">ECharts + TanStack Virtual (production)</option>
          </select>
        </label>
      </section>

      <div className="runtime-strip" role="status" aria-live="polite">
        <span className={ready ? "runtime-dot ready" : "runtime-dot"} />
        <span>{statusMessage}</span>
        <span className="runtime-detail">
          {ready
            ? `${formatNumber(recordCount)} rows · generated ${formatDuration(generationMs)} · Wasm init ${formatDuration(wasmInitMs)} · data load ${formatDuration(wasmLoadMs)} · last aggregate ${formatDuration(analysisMs)}`
            : "Worker and Wasm are starting"}
        </span>
      </div>

      <section className="kpi-grid" aria-label="Filtered study metrics">
        <MetricCard
          label="Subjects screened"
          value={summary ? formatNumber(summary.screened) : "—"}
          detail={`${formatNumber(recordCount)} generated records`}
          accent="teal"
        />
        <MetricCard
          label="Enrolled to date"
          value={summary ? formatNumber(summary.enrolled) : "—"}
          detail={
            summary && summary.screened
              ? `${formatNumber(summary.active)} active · ${((summary.enrolled / summary.screened) * 100).toFixed(1)}% enrolled`
              : "No matching records"
          }
          accent="blue"
        />
        <MetricCard
          label="Screen failures"
          value={summary ? formatNumber(summary.screenFailed) : "—"}
          detail="Synthetic operational status"
          accent="amber"
        />
        <MetricCard
          label="Mean visit adherence"
          value={meanAdherence === undefined ? "—" : `${meanAdherence.toFixed(1)}%`}
          detail={`${formatNumber(summary?.completed ?? 0)} completed`}
          accent="violet"
        />
      </section>

      <section className="analysis-grid">
        <article className="card trend-card">
          <div className="card-heading">
            <div>
              <p className="eyebrow">Enrollment trajectory</p>
              <h2>Weekly enrollment</h2>
            </div>
            <span className="legend"><i /> Actual <i className="forecast-key" /> Trend estimate</span>
          </div>
          {renderer === "library" && trendOption ? (
            <EChart
              option={trendOption}
              height={235}
              label="Weekly enrolled subjects and illustrative trend"
              summary={summary && forecast ? { columns: ["Week", "Enrolled"], rows: toTrendSummaryRows(summary.weekly, forecast) } : undefined}
            />
          ) : summary && forecast ? (
            <EnrollmentChart weekly={summary.weekly} forecast={forecast} />
          ) : (
            <ChartPlaceholder />
          )}
          <p className="chart-note">
            Dashed segment extrapolates a linear fit from the latest eight synthetic weeks.
            It is illustrative and not a validated forecast.
          </p>
        </article>

        <article className="card site-card">
          <div className="card-heading">
            <div>
              <p className="eyebrow">Site comparison</p>
              <h2>Top enrollment sites</h2>
            </div>
            <span className="card-kicker">BY ENROLLED</span>
          </div>
          {renderer === "library" && siteOption ? (
            <EChart
              option={siteOption}
              height={260}
              label="Top sites by enrolled subjects"
              summary={summary ? { columns: ["Site", "Enrolled"], rows: toSiteSummaryRows(summary.sites) } : undefined}
            />
          ) : summary ? (
            <SiteChart sites={summary.sites} />
          ) : (
            <ChartPlaceholder />
          )}
        </article>
      </section>

      <section className="card grid-card">
        <div className="card-heading grid-heading">
          <div>
            <p className="eyebrow">Virtualized record explorer</p>
            <h2>Subject operations grid</h2>
          </div>
          <div className="grid-meta">
            <span>{formatNumber(summary?.screened ?? 0)} filtered rows</span>
            <span>Only visible rows are rendered</span>
          </div>
        </div>
        {renderer === "library" ? (
          <LibrarySubjectGrid
            // Remount per query: a fresh page cache avoids pairing old pages with new filters.
            key={`${datasetSize}:${country}:${statusFilter}`}
            rowCount={ready ? summary?.screened ?? 0 : 0}
            fetchPage={fetchLibraryPage}
            onError={reportGridError}
          />
        ) : (
          <VirtualizedGrid
            key={datasetSize}
            ready={ready}
            rowCount={summary?.screened ?? 0}
            country={country}
            statusFilter={statusFilter}
            request={request}
            onError={reportGridError}
          />
        )}
      </section>

      <section className="engineering-row">
        <article className="card benchmark-card">
          <div>
            <p className="eyebrow">Measured on this browser</p>
            <h2>Equivalent analytics kernel</h2>
          </div>
          {benchmark ? (
            <div className="benchmark-results">
              <div>
                <span>JavaScript median</span>
                <strong>{formatDuration(benchmark.jsMedianMs)}</strong>
              </div>
              <div>
                <span>Rust / Wasm median</span>
                <strong>{formatDuration(benchmark.wasmMedianMs)}</strong>
              </div>
              <div>
                <span>Relative result</span>
                <strong>
                  {speedRatio === undefined
                    ? "—"
                    : speedRatio >= 1
                      ? `Wasm ${speedRatio.toFixed(2)}× faster`
                      : `JS ${(1 / speedRatio).toFixed(2)}× faster`}
                </strong>
              </div>
              <p className={benchmark.parity ? "parity-good" : "parity-bad"}>
                {benchmark.parity
                  ? `Output parity passed · ${benchmark.repetitions} paired runs · Wasm initialization ${formatDuration(benchmark.wasmInitMs)}`
                  : "Output parity failed; timing comparison is invalid."}
              </p>
            </div>
          ) : (
            <p className="muted">
              Run the comparison to warm both paths and measure seven paired runs on the
              current filter and dataset.
            </p>
          )}
        </article>

        <article className="card responsiveness-card">
          <div>
            <p className="eyebrow">Main-thread pulse</p>
            <h2>UI frame gap</h2>
          </div>
          <strong>{frameGapMs.toFixed(1)} <small>ms max observed</small></strong>
          <p className="muted">
            A lightweight animation-frame monitor continues while analytics execute in
            the worker. This is a responsiveness signal, not a kernel benchmark.
          </p>
        </article>
      </section>

      <footer className="app-footer">
        <span>ORBIT-042 is fictional. All rows are generated locally from a fixed seed.</span>
        <span>Rust/Wasm compute · TypeScript UI · Worker-owned analytics state</span>
      </footer>
    </main>
  );
}

interface VirtualizedGridProps {
  ready: boolean;
  rowCount: number;
  country: number;
  statusFilter: number;
  request: (payload: WorkerRequestPayload) => Promise<WorkerResponse>;
  onError: (error: unknown) => void;
}

const VirtualizedGrid = memo(function VirtualizedGrid({
  ready,
  rowCount,
  country,
  statusFilter,
  request,
  onError,
}: VirtualizedGridProps) {
  const scrollElement = useRef<HTMLDivElement>(null);
  const requestTicket = useRef(0);
  const previousFilters = useRef({ country, statusFilter });
  const [scrollTop, setScrollTop] = useState(0);
  // Keep the query identity with the page so stale rows are never rendered under new filters.
  const [loadedPage, setLoadedPage] = useState<{
    offset: number;
    country: number;
    status: number;
    rows: SubjectRow[];
  }>();

  useEffect(() => {
    if (
      previousFilters.current.country !== country ||
      previousFilters.current.statusFilter !== statusFilter
    ) {
      scrollElement.current?.scrollTo({ top: 0 });
      setScrollTop(0);
      previousFilters.current = { country, statusFilter };
    }
  }, [country, statusFilter]);

  const firstVisibleRecord = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 1);
  const { offset: pageOffset, localStart: pageLocalStart } =
    getVirtualPageWindow(firstVisibleRecord);

  useEffect(() => {
    const ticket = ++requestTicket.current;
    if (!ready || rowCount === 0 || pageOffset >= rowCount) {
      return;
    }

    void request({
      type: "page",
      mode: "wasm",
      filters: { country, status: statusFilter },
      offset: pageOffset,
      limit: PAGE_SIZE,
    })
      .then((response) => {
        if (ticket !== requestTicket.current) {
          return;
        }
        if (response.type !== "page") {
          throw new Error("Worker did not return a grid page");
        }
        setLoadedPage({
          offset: pageOffset,
          country,
          status: statusFilter,
          rows: decodeRows(response.rows),
        });
      })
      .catch((error: unknown) => {
        if (ticket === requestTicket.current) {
          onError(error);
        }
      });
  }, [country, onError, pageOffset, ready, request, rowCount, statusFilter]);

  const pageRows =
    ready &&
    rowCount > 0 &&
    pageOffset < rowCount &&
    loadedPage &&
    loadedPage.offset === pageOffset &&
    loadedPage.country === country &&
    loadedPage.status === statusFilter
      ? loadedPage.rows
      : [];
  const visibleRows = pageRows.slice(pageLocalStart, pageLocalStart + VISIBLE_ROWS);

  return (
    <div
      ref={scrollElement}
      className="grid-scroll"
      tabIndex={0}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div
        className="grid-content"
        style={{ height: Math.max(1, (rowCount + 1) * ROW_HEIGHT) }}
        role="table"
        aria-label="Synthetic subject operations"
        aria-rowcount={rowCount + 1}
      >
        <div className="data-row header-row" role="row">
          <span role="columnheader">Subject ref</span>
          <span role="columnheader">Site</span>
          <span role="columnheader">Region</span>
          <span role="columnheader">Status</span>
          <span role="columnheader">Study week</span>
          <span role="columnheader">Visit adherence</span>
        </div>
        {visibleRows.map((row, index) => (
          <div
            className="data-row subject-row"
            key={row.subjectId}
            role="row"
            aria-rowindex={pageOffset + pageLocalStart + index + 2}
            style={{
              top: (pageOffset + pageLocalStart + index + 1) * ROW_HEIGHT,
            }}
          >
            <span className="subject-ref">SUB-{String(row.subjectId).padStart(6, "0")}</span>
            <span>Site {String(row.site + 1).padStart(2, "0")}</span>
            <span>{COUNTRIES[row.country] ?? "Unknown"}</span>
            <span><StatusPill status={row.status} /></span>
            <span>Week {row.week + 1}</span>
            <span>{row.status === 0 || row.status === 2 ? "—" : `${row.adherence}%`}</span>
          </div>
        ))}
        {rowCount === 0 && (
          <p className="empty-grid">No synthetic records match these filters.</p>
        )}
      </div>
    </div>
  );
});

function MetricCard({
  label,
  value,
  detail,
  accent,
}: {
  label: string;
  value: string;
  detail: string;
  accent: string;
}) {
  return (
    <article className={`metric-card metric-${accent}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

function StatusPill({ status }: { status: number }) {
  const label = ["Screened", "Enrolled", "Screen failed", "Completed", "Withdrawn"][status] ?? "Unknown";
  return <span className={`status-pill status-${status}`}>{label}</span>;
}

function ChartPlaceholder() {
  return <div className="chart-placeholder" aria-label="Metrics are loading">Calculating analytics…</div>;
}

function EnrollmentChart({
  weekly,
  forecast,
}: {
  weekly: number[];
  forecast: Float64Array;
}) {
  const width = 680;
  const height = 235;
  const paddingX = 34;
  const paddingY = 24;
  const values = [...weekly, ...forecast];
  const maxValue = Math.max(1, ...values);
  const x = (index: number) =>
    paddingX + (index / Math.max(1, values.length - 1)) * (width - paddingX * 2);
  const y = (value: number) =>
    height - paddingY - (value / maxValue) * (height - paddingY * 2);
  const actualPoints = weekly.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  const forecastPoints = [
    `${x(weekly.length - 1)},${y(weekly[weekly.length - 1] ?? 0)}`,
    ...Array.from(forecast, (value, index) =>
      `${x(weekly.length + index)},${y(value)}`,
    ),
  ].join(" ");

  return (
    <svg className="trend-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Weekly enrolled subjects and illustrative four-week linear trend">
      {[0, 1, 2, 3].map((line) => {
        const lineY = paddingY + (line / 3) * (height - paddingY * 2);
        return <line key={line} x1={paddingX} x2={width - paddingX} y1={lineY} y2={lineY} className="chart-gridline" />;
      })}
      <polyline points={actualPoints} className="actual-line" />
      <polyline points={forecastPoints} className="forecast-line" />
      {weekly.map((value, index) => (
        <circle key={index} cx={x(index)} cy={y(value)} r="2.3" className="actual-point" />
      ))}
      <text x={paddingX} y={height - 4}>Week 1</text>
      <text x={width - paddingX} y={height - 4} textAnchor="end">Week 30</text>
    </svg>
  );
}

function SiteChart({ sites }: { sites: SiteMetric[] }) {
  const topSites = [...sites]
    .sort((left, right) => right.enrolled - left.enrolled)
    .slice(0, 8);
  const maxEnrolled = Math.max(1, ...topSites.map((site) => site.enrolled));

  return (
    <div className="site-chart">
      {topSites.map((site) => (
        <div className="site-bar-row" key={site.site}>
          <span>Site {String(site.site + 1).padStart(2, "0")}</span>
          <div className="site-bar-track">
            <i style={{ width: `${(site.enrolled / maxEnrolled) * 100}%` }} />
          </div>
          <strong>{formatNumber(site.enrolled)}</strong>
        </div>
      ))}
    </div>
  );
}
