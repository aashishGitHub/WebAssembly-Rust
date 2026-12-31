import { useMemo, useState } from "react";
import { EChart } from "../components/EChart.tsx";
import { EngineBar } from "../components/EngineBar.tsx";
import { useScenario } from "../components/useScenario.ts";
import { toClusterOption, toHeatmapOption } from "../adapters/echartsGeo.ts";
import { DATASET_SIZES, type GeoQuery, type QueryResult } from "../worker/protocol.ts";

type GeoResult = Extract<QueryResult, { scenario: "geo" }>;

const REGIONS = {
  World: { minLon: -180, minLat: -60, maxLon: 180, maxLat: 75 },
  "North America": { minLon: -130, minLat: 20, maxLon: -60, maxLat: 55 },
  Europe: { minLon: -12, minLat: 35, maxLon: 30, maxLat: 62 },
  "East Asia": { minLon: 100, minLat: 15, maxLon: 150, maxLat: 50 },
  "New York metro": { minLon: -76, minLat: 39.5, maxLon: -72, maxLat: 42 },
} as const;

type RegionName = keyof typeof REGIONS;

export function GeoPage() {
  const [region, setRegion] = useState<RegionName>("World");
  const [resolution, setResolution] = useState(72);
  const [view, setView] = useState<"heatmap" | "clusters">("heatmap");
  const query = useMemo<GeoQuery>(() => {
    const bounds = REGIONS[region];
    // Keep cells roughly square in degrees.
    const rows = Math.max(1, Math.round((resolution * (bounds.maxLat - bounds.minLat)) / (bounds.maxLon - bounds.minLon)));
    return { scenario: "geo", ...bounds, cols: resolution, rows };
  }, [region, resolution]);
  const state = useScenario<GeoResult>("geo", query);
  const result = state.result;
  const viewport = state.resultQuery?.scenario === "geo" ? state.resultQuery : undefined;

  const option = useMemo(() => {
    if (!result || !viewport) {
      return undefined;
    }
    return view === "heatmap" ? toHeatmapOption(result.counts, viewport) : toClusterOption(result.clusters, viewport);
  }, [result, view, viewport]);
  const visible = result ? result.counts.reduce((sum, count) => sum + count, 0) : 0;

  return (
    <article className="scenario">
      <header>
        <h2>Geospatial: viewport heatmap binning and grid clustering</h2>
        <p>
          Every pan/zoom re-bins all points for the new viewport. Drawing 2 million markers is impossible;
          drawing a few thousand aggregated cells is cheap — the aggregation is the hot loop.
        </p>
      </header>
      <EngineBar state={state} sizes={DATASET_SIZES.geo} unit="points" />
      <div className="controls">
        <label>
          Viewport
          <select value={region} onChange={(event) => setRegion(event.currentTarget.value as RegionName)}>
            {Object.keys(REGIONS).map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Columns
          <select value={resolution} onChange={(event) => setResolution(Number(event.currentTarget.value))}>
            {[24, 48, 72, 120, 200].map((cols) => (
              <option key={cols} value={cols}>{cols}</option>
            ))}
          </select>
        </label>
        <fieldset className="segmented">
          <legend>View</legend>
          {(["heatmap", "clusters"] as const).map((name) => (
            <label key={name} className={view === name ? "active" : ""}>
              <input type="radio" name="geo-view" checked={view === name} onChange={() => setView(name)} />
              {name}
            </label>
          ))}
        </fieldset>
        <span className="hint">
          {result ? `${visible.toLocaleString()} points in view · ${(result.clusters.length / 3).toLocaleString()} non-empty cells` : ""}
        </span>
      </div>
      <section className="panel">
        {option ? <EChart option={option} height={520} label={`Point density ${view} for ${region}`} /> : <p className="placeholder">Loading…</p>}
      </section>
    </article>
  );
}
