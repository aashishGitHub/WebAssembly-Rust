/** Telemetry reference kernels mirroring `rust/src/telemetry.rs`. */

export const PERCENTILE_WIDTH = 5;

export function validateSeries(xs: Float64Array, ys: Float64Array): void {
  if (xs.length !== ys.length) {
    throw new Error("x and y series must have the same length");
  }
  let previous = -Infinity;
  for (let index = 0; index < xs.length; index += 1) {
    if (!Number.isFinite(xs[index]) || !Number.isFinite(ys[index])) {
      throw new Error("Series must contain only finite numbers");
    }
    if (xs[index] < previous) {
      throw new Error("x values must be non-decreasing");
    }
    previous = xs[index];
  }
}

/** Largest-Triangle-Three-Buckets downsampling. Returns indices of retained samples. */
export function lttbIndices(xs: Float64Array, ys: Float64Array, threshold: number): Uint32Array {
  const n = xs.length;
  if (!Number.isInteger(threshold) || threshold < 3) {
    throw new Error("LTTB threshold must be at least 3");
  }
  if (threshold >= n) {
    return Uint32Array.from({ length: n }, (_, index) => index);
  }

  const every = (n - 2) / (threshold - 2);
  const sampled = new Uint32Array(threshold);
  let a = 0;
  let write = 1;

  for (let i = 0; i < threshold - 2; i += 1) {
    const avgStart = Math.floor((i + 1) * every) + 1;
    const avgEnd = Math.min(Math.floor((i + 2) * every) + 1, n);
    const span = avgEnd - avgStart;
    let avgX = 0;
    let avgY = 0;
    for (let j = avgStart; j < avgEnd; j += 1) {
      avgX += xs[j];
      avgY += ys[j];
    }
    avgX /= span;
    avgY /= span;

    const rangeStart = Math.floor(i * every) + 1;
    const rangeEnd = Math.floor((i + 1) * every) + 1;
    let maxArea = -1;
    let nextA = rangeStart;
    for (let j = rangeStart; j < rangeEnd; j += 1) {
      const area =
        Math.abs((xs[a] - avgX) * (ys[j] - ys[a]) - (xs[a] - xs[j]) * (avgY - ys[a])) * 0.5;
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }
    sampled[write] = nextA;
    write += 1;
    a = nextA;
  }

  sampled[write] = n - 1;
  return sampled;
}

/** Rows of `[startX, count, p50, p95, p99]` using nearest-rank percentiles; empty buckets are NaN. */
export function bucketPercentiles(xs: Float64Array, ys: Float64Array, bucketCount: number): Float64Array {
  if (!Number.isInteger(bucketCount) || bucketCount < 1 || bucketCount > 10_000) {
    throw new Error("Bucket count must be between 1 and 10,000");
  }
  if (xs.length === 0) {
    return new Float64Array(0);
  }

  const min = xs[0];
  const max = xs[xs.length - 1];
  const width = (max - min) / bucketCount;
  const buckets: number[][] = Array.from({ length: bucketCount }, () => []);
  for (let index = 0; index < xs.length; index += 1) {
    const bucket = width === 0 ? 0 : Math.min(Math.floor((xs[index] - min) / width), bucketCount - 1);
    buckets[bucket].push(ys[index]);
  }

  const result = new Float64Array(bucketCount * PERCENTILE_WIDTH);
  buckets.forEach((values, index) => {
    values.sort((left, right) => left - right);
    result.set(
      [
        min + width * index,
        values.length,
        nearestRank(values, 50),
        nearestRank(values, 95),
        nearestRank(values, 99),
      ],
      index * PERCENTILE_WIDTH,
    );
  });
  return result;
}

function nearestRank(sorted: number[], percentile: number): number {
  if (sorted.length === 0) {
    return NaN;
  }
  const rank = Math.floor((percentile * sorted.length + 99) / 100);
  return sorted[Math.max(rank, 1) - 1];
}
