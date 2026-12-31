import type { ScenarioState } from "./useScenario.ts";
import { useFrameGap } from "./useScenario.ts";
import type { QueryResult } from "../worker/protocol.ts";

const number = new Intl.NumberFormat("en-US");
const ms = (value: number | undefined) => (value === undefined || Number.isNaN(value) ? "—" : `${value.toFixed(value < 10 ? 2 : 1)} ms`);

interface EngineBarProps<R extends QueryResult> {
  state: ScenarioState<R>;
  sizes: readonly number[];
  unit: string;
}

/** Shared controls: dataset size, engine toggle, timings, a parity-gated benchmark, and a jank meter. */
export function EngineBar<R extends QueryResult>({ state, sizes, unit }: EngineBarProps<R>) {
  const frameGap = useFrameGap();
  const { loaded, benchmark } = state;
  const ratio = benchmark?.parity && benchmark.wasmMedianMs > 0 ? benchmark.jsMedianMs / benchmark.wasmMedianMs : undefined;

  return (
    <section className="engine-bar" aria-label="Engine and dataset controls">
      <label>
        Dataset
        <select value={state.size} onChange={(event) => state.setSize(Number(event.currentTarget.value))}>
          {sizes.map((size) => (
            <option key={size} value={size}>
              {number.format(size)} {unit}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="segmented">
        <legend>Engine</legend>
        {(["wasm", "js"] as const).map((engine) => (
          <label key={engine} className={state.engine === engine ? "active" : ""}>
            <input
              type="radio"
              name="engine"
              value={engine}
              checked={state.engine === engine}
              onChange={() => state.setEngine(engine)}
            />
            {engine === "wasm" ? "Rust / Wasm" : "JavaScript"}
          </label>
        ))}
      </fieldset>

      <button type="button" onClick={state.runBenchmark} disabled={!loaded || state.status === "benchmarking"}>
        {state.status === "benchmarking" ? "Benchmarking…" : "Benchmark JS vs Wasm"}
      </button>

      <dl className="metrics">
        <div><dt>Status</dt><dd role="status">{state.error ?? state.status}</dd></div>
        <div><dt>Generate</dt><dd>{ms(loaded?.generateMs)}</dd></div>
        <div><dt>Load JS / Wasm</dt><dd>{ms(loaded?.jsLoadMs)} / {ms(loaded?.wasmLoadMs)}</dd></div>
        <div><dt>Wasm init</dt><dd>{ms(loaded?.wasmInitMs)}</dd></div>
        <div><dt>Last query</dt><dd>{ms(state.computeMs)}</dd></div>
        <div><dt>UI frame gap</dt><dd className={frameGap > 50 ? "warn" : ""}>{ms(frameGap)}</dd></div>
      </dl>

      {benchmark && (
        <p className={benchmark.parity ? "benchmark ok" : "benchmark bad"}>
          {benchmark.parity
            ? `Median of ${benchmark.repetitions}: JS ${ms(benchmark.jsMedianMs)} · Wasm ${ms(benchmark.wasmMedianMs)}${
                ratio ? ` · ${ratio >= 1 ? `Wasm ${ratio.toFixed(2)}× faster` : `JS ${(1 / ratio).toFixed(2)}× faster`}` : ""
              } (this device only)`
            : `Parity failed — timings withheld. First difference: ${benchmark.mismatch}`}
        </p>
      )}
    </section>
  );
}
