import assert from "node:assert/strict";
import test from "node:test";
import { DATASET_SIZES, transferablesOf, validateQuery, validateRequest } from "../src/worker/protocol.ts";
import { generateDataset } from "../src/worker/engines.ts";
import { JsEngine } from "../src/worker/jsEngine.ts";
import { findMismatch, median } from "../src/worker/parity.ts";
import { AnalyticsClient } from "../src/worker/client.ts";
import { createRandom, generateSalesCsv, generateTicks } from "../src/kernels/generators.ts";
import { parseCsv } from "../src/kernels/csvPivot.ts";

test("protocol rejects malformed or out-of-policy requests", () => {
  assert.deepEqual(validateRequest({ id: 1, type: "load", scenario: "geo", size: 100_000, seed: 7 }), {
    id: 1,
    type: "load",
    scenario: "geo",
    size: 100_000,
    seed: 7,
  });
  assert.throws(() => validateRequest({ id: 1, type: "load", scenario: "geo", size: 123, seed: 7 }), /Unsupported geo dataset size/);
  assert.throws(() => validateRequest({ id: 2, type: "query", engine: "gpu", query: {} }), /engine/);
  assert.throws(() => validateRequest({ id: 3, type: "drop-tables" }), /Unknown request type/);
  assert.throws(() => validateQuery({ scenario: "logs", query: "x".repeat(513), limit: 10 }), /at most 512/);
  assert.throws(() => validateQuery({ scenario: "ticks", bucketMs: -1, tickSize: 0.01, levels: 5 }), /positive/);
  assert.throws(() => validateQuery({ scenario: "telemetry", threshold: 2, buckets: 10 }), /threshold/);
  assert.ok(Object.values(DATASET_SIZES).every((sizes) => sizes.length === 3));
});

test("only whole, non-shared buffers are transferred", () => {
  const ids = new Uint32Array(4);
  const view = new Uint32Array(new ArrayBuffer(64), 0, 2);
  assert.deepEqual(transferablesOf({ scenario: "logs", total: 4, ids, lines: [] }), [ids.buffer]);
  assert.deepEqual(transferablesOf({ scenario: "logs", total: 2, ids: view, lines: [] }), []);
});

test("generators are deterministic for a seed and differ across seeds", () => {
  const first = createRandom(42);
  const second = createRandom(42);
  assert.deepEqual([first(), first(), first()], [second(), second(), second()]);
  assert.deepEqual(generateTicks(50, 1), generateTicks(50, 1));
  assert.notDeepEqual(generateTicks(50, 1), generateTicks(50, 2));
});

test("generated sales CSV exercises quoting and malformed-row reporting", () => {
  const csv = generateSalesCsv(2000, 3, 997);
  assert.ok(csv.includes('"Beauty, Health"'), "a category with a comma must be quoted");
  const parsed = parseCsv(csv);
  assert.equal(parsed.errorCount, 0);
  assert.equal(parsed.rows.length, 2000);
  assert.equal(parsed.rows.filter((row) => row.fields[5] === "N/A").length, 2);
});

test("JS engine answers every scenario end-to-end on generated data", () => {
  const engine = new JsEngine();
  const queries = {
    ticks: { scenario: "ticks", bucketMs: 60_000, tickSize: 0.01, levels: 10 },
    telemetry: { scenario: "telemetry", threshold: 500, buckets: 24 },
    bi: { scenario: "bi", rowDimension: "region", colDimension: "category", measure: "revenue" },
    logs: { scenario: "logs", query: "error pay*", limit: 50 },
    geo: { scenario: "geo", minLon: -180, minLat: -90, maxLon: 180, maxLat: 90, cols: 72, rows: 36 },
  };
  const sizes = { ticks: 20_000, telemetry: 20_000, bi: 5_000, logs: 5_000, geo: 20_000 };

  for (const [scenario, query] of Object.entries(queries)) {
    engine.load(generateDataset(scenario, sizes[scenario], 11));
    const result = engine.query(query);
    assert.equal(result.scenario, scenario);
    // A deterministic engine must agree with itself: the parity checker's baseline case.
    assert.equal(findMismatch(result, engine.query(query)), undefined);
  }

  engine.load(generateDataset("geo", 20_000, 11));
  const geo = engine.query(queries.geo);
  assert.equal(geo.counts.reduce((sum, count) => sum + count, 0), 20_000, "world viewport bins every point");
  assert.throws(() => engine.query(queries.logs), /Loaded geo data but received a logs query/);

  engine.load(generateDataset("bi", 5_000, 11));
  const bi = engine.query(queries.bi);
  assert.equal(bi.rowCount + bi.errorCount, 5_000);
  assert.deepEqual(bi.rowKeys, ["APAC", "EMEA", "LATAM", "North America"]);
});

test("parity reports the first difference and treats NaN as equal to NaN", () => {
  const base = { scenario: "telemetry", indices: Uint32Array.of(0, 4), xs: new Float64Array(), ys: new Float64Array(), percentiles: Float64Array.of(1, NaN), sourceLength: 5 };
  assert.equal(findMismatch(base, { ...base, percentiles: Float64Array.of(1, NaN) }), undefined);
  assert.equal(findMismatch(base, { ...base, indices: Uint32Array.of(0, 3) }), "indices[1]: 4 vs 3");
  assert.equal(findMismatch(base, { ...base, percentiles: Float64Array.of(1 + 1e-12, NaN) }), undefined, "tolerates rounding noise");
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

class FakeWorker {
  listeners = { message: [], error: [] };
  posted = [];
  terminated = false;
  addEventListener(type, listener) {
    this.listeners[type].push(listener);
  }
  postMessage(message) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data) {
    this.listeners.message.forEach((listener) => listener({ data }));
  }
  crash(message) {
    this.listeners.error.forEach((listener) => listener({ message }));
  }
}

test("client correlates responses by id and drops stale 'latest' results", async () => {
  const worker = new FakeWorker();
  const client = new AnalyticsClient(worker);
  const query = (limit) => ({ type: "query", engine: "js", query: { scenario: "logs", query: "", limit } });

  const older = client.latest("logs", query(1));
  const newer = client.latest("logs", query(2));
  // Respond out of order: the newer request answers first.
  worker.reply({ id: 2, type: "result", engine: "js", computeMs: 1, result: { limit: 2 } });
  worker.reply({ id: 1, type: "result", engine: "js", computeMs: 1, result: { limit: 1 } });
  assert.equal((await newer).result.limit, 2);
  assert.equal(await older, undefined, "superseded response is dropped");

  const failing = client.request(query(3));
  worker.reply({ id: 3, type: "error", message: "boom" });
  await assert.rejects(failing, /boom/);
});

test("client fails pending and future calls when the worker crashes", async () => {
  const worker = new FakeWorker();
  const client = new AnalyticsClient(worker);
  const pending = client.request({ type: "load", scenario: "geo", size: 100_000, seed: 1 });
  worker.crash("Out of memory");
  await assert.rejects(pending, /Out of memory/);
  await assert.rejects(client.request({ type: "load", scenario: "geo", size: 100_000, seed: 1 }), /Out of memory/);
  client.dispose();
  assert.ok(worker.terminated);
});
