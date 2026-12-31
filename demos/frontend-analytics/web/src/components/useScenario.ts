import { useCallback, useEffect, useRef, useState } from "react";
import { AnalyticsClient } from "../worker/client.ts";
import {
  DATASET_SIZES,
  type Engine,
  type Query,
  type QueryResult,
  type Scenario,
  type WorkerResponse,
} from "../worker/protocol.ts";

type Loaded = Extract<WorkerResponse, { type: "loaded" }>;
type Benchmark = Extract<WorkerResponse, { type: "benchmark" }>;

export interface ScenarioState<R extends QueryResult> {
  size: number;
  setSize: (size: number) => void;
  engine: Engine;
  setEngine: (engine: Engine) => void;
  loaded?: Loaded;
  result?: R;
  /** The query that produced `result`; render from this, not the latest controls. */
  resultQuery?: Query;
  computeMs?: number;
  benchmark?: Benchmark;
  status: "loading" | "ready" | "querying" | "benchmarking" | "error";
  error?: string;
  runBenchmark: () => void;
}

const SEED = 20_260_105;

/**
 * One worker per mounted page: switching tabs terminates the previous worker, which releases
 * its JS heap and Wasm linear memory at once instead of relying on GC.
 */
export function useScenario<R extends QueryResult>(scenario: Scenario, query: Query): ScenarioState<R> {
  const [client, setClient] = useState<AnalyticsClient>();
  const [size, setSize] = useState(DATASET_SIZES[scenario][0]);
  const [engine, setEngine] = useState<Engine>("wasm");
  const [loaded, setLoaded] = useState<Loaded>();
  const [result, setResult] = useState<R>();
  const [resultQuery, setResultQuery] = useState<Query>();
  const [computeMs, setComputeMs] = useState<number>();
  const [benchmark, setBenchmark] = useState<Benchmark>();
  const [status, setStatus] = useState<ScenarioState<R>["status"]>("loading");
  const [error, setError] = useState<string>();
  const queryKey = JSON.stringify(query);
  const latestQuery = useRef(query);
  latestQuery.current = query;

  useEffect(() => {
    const worker = new Worker(new URL("../worker/analytics.worker.ts", import.meta.url), { type: "module" });
    const created = new AnalyticsClient(worker);
    setClient(created);
    return () => created.dispose();
  }, []);

  const fail = useCallback((reason: unknown) => {
    setStatus("error");
    setError(reason instanceof Error ? reason.message : String(reason));
  }, []);

  useEffect(() => {
    if (!client) {
      return;
    }
    setStatus("loading");
    setLoaded(undefined);
    setBenchmark(undefined);
    client
      .latest("load", { type: "load", scenario, size, seed: SEED })
      .then((response) => {
        if (response?.type === "loaded") {
          setLoaded(response);
        }
      })
      .catch(fail);
  }, [client, fail, scenario, size]);

  useEffect(() => {
    if (!client || !loaded) {
      return;
    }
    setStatus("querying");
    setBenchmark(undefined);
    const sent = latestQuery.current;
    client
      .latest("query", { type: "query", engine, query: sent })
      .then((response) => {
        if (response?.type === "result") {
          // Result and its query are committed together, so a page never pairs a new
          // viewport/timeframe with data computed for the previous one.
          setResult(response.result as R);
          setResultQuery(sent);
          setComputeMs(response.computeMs);
          setStatus("ready");
          setError(undefined);
        }
      })
      .catch(fail);
    // queryKey stands in for `query` so a new-but-equal object does not refetch.
  }, [client, engine, fail, loaded, queryKey]);

  const runBenchmark = useCallback(() => {
    if (!client || !loaded) {
      return;
    }
    setStatus("benchmarking");
    client
      .latest("benchmark", { type: "benchmark", query: latestQuery.current, repetitions: 7 })
      .then((response) => {
        if (response?.type === "benchmark") {
          setBenchmark(response);
          setStatus("ready");
        }
      })
      .catch(fail);
  }, [client, fail, loaded]);

  return { size, setSize, engine, setEngine, loaded, result, resultQuery, computeMs, benchmark, status, error, runBenchmark };
}

/** Largest gap between animation frames over the last interval: a cheap main-thread jank signal. */
export function useFrameGap(intervalMs = 750): number {
  const [gap, setGap] = useState(0);
  useEffect(() => {
    let frame = 0;
    let last = 0;
    let reportAt = 0;
    let max = 0;
    const tick = (now: number) => {
      if (last > 0) {
        max = Math.max(max, now - last);
      }
      last = now;
      if (now - reportAt >= intervalMs) {
        setGap(max);
        max = 0;
        reportAt = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [intervalMs]);
  return gap;
}
