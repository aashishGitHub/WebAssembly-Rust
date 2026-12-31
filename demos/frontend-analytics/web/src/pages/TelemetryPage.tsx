import { useMemo, useState } from "react";
import { EngineBar } from "../components/EngineBar.tsx";
import { UPlotChart } from "../components/UPlotChart.tsx";
import { useScenario } from "../components/useScenario.ts";
import { latencyOptions, percentileOptions, toPercentileData } from "../adapters/uplotTelemetry.ts";
import { DATASET_SIZES, type QueryResult, type TelemetryQuery } from "../worker/protocol.ts";

type TelemetryResult = Extract<QueryResult, { scenario: "telemetry" }>;

export function TelemetryPage() {
  const [threshold, setThreshold] = useState(2_000);
  const [buckets, setBuckets] = useState(96);
  const query = useMemo<TelemetryQuery>(() => ({ scenario: "telemetry", threshold, buckets }), [threshold, buckets]);
  const state = useScenario<TelemetryResult>("telemetry", query);
  const result = state.result;

  const lineOptions = useMemo(() => latencyOptions(900, 280), []);
  const bandOptions = useMemo(() => percentileOptions(900, 220), []);
  const lineData = useMemo(() => (result ? ([result.xs, result.ys] as [Float64Array, Float64Array]) : undefined), [result]);
  const bandData = useMemo(() => (result ? toPercentileData(result.percentiles) : undefined), [result]);
  const reduction = result ? 100 - (result.indices.length / result.sourceLength) * 100 : 0;

  return (
    <article className="scenario">
      <header>
        <h2>Observability: LTTB downsampling and latency percentiles</h2>
        <p>
          A chart cannot show more points than it has pixels. LTTB keeps the visually significant samples
          (spikes survive, noise is thinned) so uPlot renders a few thousand points instead of millions.
        </p>
      </header>
      <EngineBar state={state} sizes={DATASET_SIZES.telemetry} unit="samples" />
      <div className="controls">
        <label>
          Points to draw: {threshold.toLocaleString()}
          <input type="range" min={200} max={10_000} step={100} value={threshold} onChange={(event) => setThreshold(Number(event.currentTarget.value))} />
        </label>
        <label>
          Percentile buckets
          <select value={buckets} onChange={(event) => setBuckets(Number(event.currentTarget.value))}>
            {[24, 96, 288, 1440].map((count) => (
              <option key={count} value={count}>{count}</option>
            ))}
          </select>
        </label>
        <span className="hint">
          {result ? `${result.indices.length.toLocaleString()} of ${result.sourceLength.toLocaleString()} samples drawn (${reduction.toFixed(2)}% reduction)` : ""}
        </span>
      </div>
      <section className="panel">
        <h3>API latency (downsampled)</h3>
        {lineData ? <UPlotChart options={lineOptions} data={lineData} label="API latency over time" /> : <p className="placeholder">Loading…</p>}
      </section>
      <section className="panel">
        <h3>p50 / p95 / p99 per bucket</h3>
        {bandData ? <UPlotChart options={bandOptions} data={bandData} label="Latency percentiles over time" /> : <p className="placeholder">Loading…</p>}
      </section>
    </article>
  );
}
