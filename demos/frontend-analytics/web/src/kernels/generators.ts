/**
 * Deterministic synthetic data for every scenario. A fixed seed makes benchmarks repeatable
 * and lets JS/Wasm parity failures be reproduced exactly. No real market, customer, or user
 * data is used anywhere in this showcase.
 */

/** mulberry32: tiny, fast, seedable PRNG returning floats in [0, 1). */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), Number.EPSILON);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pick<T>(random: () => number, values: readonly T[]): T {
  return values[Math.floor(random() * values.length)];
}

export const BASE_TIME_MS = Date.UTC(2026, 0, 5, 14, 30);

/** Packed `[timeMs, price, size]` ticks from a mean-reverting random walk. */
export function generateTicks(count: number, seed: number): Float64Array {
  const random = createRandom(seed);
  const ticks = new Float64Array(count * 3);
  let time = BASE_TIME_MS;
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    time += Math.floor(random() * 120);
    price += (random() - 0.5) * 0.08 + (100 - price) * 0.0005;
    price = Math.max(0.01, Math.round(price * 100) / 100);
    ticks[index * 3] = time;
    ticks[index * 3 + 1] = price;
    ticks[index * 3 + 2] = 1 + Math.floor(random() * 500);
  }
  return ticks;
}

/** Packed `[side, price, size]` resting orders around a mid price. */
export function generateOrders(count: number, seed: number, mid = 100): Float64Array {
  const random = createRandom(seed);
  const orders = new Float64Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    const side = random() < 0.5 ? 0 : 1;
    const distance = (1 + Math.floor(random() * 60)) * 0.01;
    orders[index * 3] = side;
    orders[index * 3 + 1] = Math.round((side === 0 ? mid - distance : mid + distance) * 100) / 100;
    orders[index * 3 + 2] = 1 + Math.floor(random() * 1000);
  }
  return orders;
}

/** One sample per second of API latency with a daily-style wave, noise, and incident spikes. */
export function generateTelemetry(count: number, seed: number): { xs: Float64Array; ys: Float64Array } {
  const random = createRandom(seed);
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const startSeconds = BASE_TIME_MS / 1000;
  let incident = 0;
  for (let index = 0; index < count; index += 1) {
    if (incident === 0 && random() < 0.0002) {
      incident = 60 + Math.floor(random() * 600);
    }
    const spike = incident > 0 ? 400 + random() * 600 : 0;
    incident = Math.max(0, incident - 1);
    xs[index] = startSeconds + index;
    ys[index] = Math.max(1, 120 + 40 * Math.sin(index / 3600) + gaussian(random) * 15 + spike);
  }
  return { xs, ys };
}

export const REGIONS = ["North America", "EMEA", "APAC", "LATAM"] as const;
export const CATEGORIES = ["Electronics", "Home & Kitchen", "Toys", "Books", "Beauty, Health"] as const;
export const CHANNELS = ["Web", "Mobile App", "Store", "Marketplace"] as const;

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Orders CSV with realistic quirks: a category containing a comma (requires quoting) and a
 * deliberately malformed revenue value every `malformedEvery` rows to exercise error reporting.
 */
export function generateSalesCsv(rows: number, seed: number, malformedEvery = 997): string {
  const random = createRandom(seed);
  const lines = ["date,region,category,channel,units,revenue"];
  for (let index = 0; index < rows; index += 1) {
    const month = 1 + Math.floor(random() * 12);
    const day = 1 + Math.floor(random() * 28);
    const units = 1 + Math.floor(random() * 9);
    const unitPrice = 5 + Math.floor(random() * 49_500) / 100;
    const revenue = malformedEvery > 0 && index % malformedEvery === malformedEvery - 1 ? "N/A" : (units * unitPrice).toFixed(2);
    lines.push(
      [
        `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        pick(random, REGIONS),
        pick(random, CATEGORIES),
        pick(random, CHANNELS),
        String(units),
        revenue,
      ]
        .map(csvField)
        .join(","),
    );
  }
  return lines.join("\n");
}

const SERVICES = ["checkout", "search", "catalog", "auth", "payments", "inventory"] as const;
const LEVEL_WEIGHTS: ReadonlyArray<[string, number]> = [
  ["INFO", 0.82],
  ["WARN", 0.12],
  ["ERROR", 0.05],
  ["DEBUG", 0.01],
];
const MESSAGES: Record<string, readonly string[]> = {
  INFO: ["request completed", "cache hit", "payment authorized", "session refreshed"],
  WARN: ["slow query", "retrying upstream", "cache miss storm", "rate limit near"],
  ERROR: ["payment declined", "upstream timeout", "connection reset", "null pointer in handler"],
  DEBUG: ["feature flag evaluated", "span exported"],
};

/** Structured application logs, one event per line. */
export function generateLogs(count: number, seed: number): string {
  const random = createRandom(seed);
  const lines: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let roll = random();
    let level = "INFO";
    for (const [candidate, weight] of LEVEL_WEIGHTS) {
      if (roll < weight) {
        level = candidate;
        break;
      }
      roll -= weight;
    }
    const service = pick(random, SERVICES);
    const latency = level === "ERROR" ? 800 + Math.floor(random() * 4000) : 5 + Math.floor(random() * 400);
    const status = level === "ERROR" ? pick(random, [500, 502, 503, 504]) : level === "WARN" ? 429 : 200;
    const trace = Math.floor(random() * 0xffffffff).toString(16).padStart(8, "0");
    const timestamp = new Date(BASE_TIME_MS + index * 37).toISOString();
    lines.push(
      `${timestamp} ${level} service=${service} region=${pick(random, ["us-east", "eu-west", "ap-south"])} ` +
        `latency_ms=${latency} status=${status} trace=${trace} msg="${pick(random, MESSAGES[level])}"`,
    );
  }
  return lines.join("\n");
}

const CITY_CENTERS: ReadonlyArray<[number, number, number]> = [
  [-74.0, 40.7, 1.2], // New York
  [-0.12, 51.5, 0.8], // London
  [139.7, 35.7, 1.0], // Tokyo
  [151.2, -33.9, 0.9], // Sydney
  [-46.6, -23.5, 1.1], // São Paulo
  [72.9, 19.1, 0.9], // Mumbai
  [-122.4, 37.8, 0.7], // San Francisco
];

/** Packed `[lon, lat]` delivery/sensor points: dense city clusters plus 10% global noise. */
export function generateGeoPoints(count: number, seed: number): Float64Array {
  const random = createRandom(seed);
  const points = new Float64Array(count * 2);
  for (let index = 0; index < count; index += 1) {
    let lon: number;
    let lat: number;
    if (random() < 0.1) {
      lon = random() * 360 - 180;
      lat = random() * 140 - 70;
    } else {
      const [cityLon, cityLat, spread] = pick(random, CITY_CENTERS);
      lon = cityLon + gaussian(random) * spread;
      lat = cityLat + gaussian(random) * spread * 0.7;
    }
    points[index * 2] = Math.max(-180, Math.min(180, lon));
    points[index * 2 + 1] = Math.max(-90, Math.min(90, lat));
  }
  return points;
}
