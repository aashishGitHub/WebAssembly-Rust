import { Suspense, lazy, useState } from "react";

// Each page (and its chart/grid library) loads on demand, keeping the initial bundle small.
const pages = {
  ticks: { label: "Market data", component: lazy(() => import("./pages/TicksPage.tsx").then((m) => ({ default: m.TicksPage }))) },
  telemetry: { label: "Observability", component: lazy(() => import("./pages/TelemetryPage.tsx").then((m) => ({ default: m.TelemetryPage }))) },
  bi: { label: "BI pivot", component: lazy(() => import("./pages/BiPage.tsx").then((m) => ({ default: m.BiPage }))) },
  logs: { label: "Log search", component: lazy(() => import("./pages/LogsPage.tsx").then((m) => ({ default: m.LogsPage }))) },
  geo: { label: "Geospatial", component: lazy(() => import("./pages/GeoPage.tsx").then((m) => ({ default: m.GeoPage }))) },
} as const;

type PageKey = keyof typeof pages;

export default function App() {
  const [active, setActive] = useState<PageKey>("ticks");
  const Page = pages[active].component;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <strong>Frontend Analytics</strong>
          <span>Rust + WebAssembly · Web Worker · synthetic data only</span>
        </div>
      </header>
      <nav role="tablist" aria-label="Scenarios">
        {(Object.keys(pages) as PageKey[]).map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={active === key}
            aria-controls="scenario-panel"
            className={active === key ? "active" : ""}
            onClick={() => setActive(key)}
          >
            {pages[key].label}
          </button>
        ))}
      </nav>
      <main id="scenario-panel" role="tabpanel">
        {/* key forces a fresh page (and worker) per tab. */}
        <Suspense fallback={<p className="placeholder">Loading page…</p>}>
          <Page key={active} />
        </Suspense>
      </main>
      <footer>All data is generated in the browser from a fixed seed. Timings are local measurements, not guarantees.</footer>
    </div>
  );
}
