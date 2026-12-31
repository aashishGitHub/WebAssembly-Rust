/** Geospatial reference kernels mirroring `rust/src/geo.rs`. */

export const POINT_WIDTH = 2;
export const CLUSTER_WIDTH = 3;
export const MAX_GRID_CELLS = 1_000_000;

export interface Viewport {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  cols: number;
  rows: number;
}

export function validatePoints(points: Float64Array): void {
  if (points.length % POINT_WIDTH !== 0) {
    throw new Error("Point buffer length must be a multiple of two");
  }
}

export function validateViewport(viewport: Viewport): void {
  const { minLon, minLat, maxLon, maxLat, cols, rows } = viewport;
  if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) {
    throw new Error("Viewport bounds must be finite");
  }
  if (minLon >= maxLon || minLat >= maxLat) {
    throw new Error("Viewport minimum must be less than maximum");
  }
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cols * rows > MAX_GRID_CELLS) {
    throw new Error("Grid must have between 1 and 1,000,000 cells");
  }
}

/** Row-major cell index (row 0 = southern edge) or -1 when outside/invalid. */
export function cellIndex(viewport: Viewport, lon: number, lat: number): number {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return -1;
  }
  const { minLon, minLat, maxLon, maxLat, cols, rows } = viewport;
  if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) {
    return -1;
  }
  const col = Math.floor(((lon - minLon) / (maxLon - minLon)) * cols);
  const row = Math.floor(((lat - minLat) / (maxLat - minLat)) * rows);
  return Math.min(row, rows - 1) * cols + Math.min(col, cols - 1);
}

export function heatmapBins(points: Float64Array, viewport: Viewport): Uint32Array {
  validateViewport(viewport);
  const counts = new Uint32Array(viewport.cols * viewport.rows);
  for (let offset = 0; offset + 1 < points.length; offset += POINT_WIDTH) {
    const cell = cellIndex(viewport, points[offset], points[offset + 1]);
    if (cell >= 0) {
      counts[cell] += 1;
    }
  }
  return counts;
}

/** Rows of `[meanLon, meanLat, count]` for each non-empty cell, in cell order. */
export function gridClusters(points: Float64Array, viewport: Viewport): Float64Array {
  validateViewport(viewport);
  const sums = new Float64Array(viewport.cols * viewport.rows * 3);
  for (let offset = 0; offset + 1 < points.length; offset += POINT_WIDTH) {
    const cell = cellIndex(viewport, points[offset], points[offset + 1]);
    if (cell >= 0) {
      sums[cell * 3] += points[offset];
      sums[cell * 3 + 1] += points[offset + 1];
      sums[cell * 3 + 2] += 1;
    }
  }
  const clusters: number[] = [];
  for (let cell = 0; cell < sums.length; cell += 3) {
    const count = sums[cell + 2];
    if (count > 0) {
      clusters.push(sums[cell] / count, sums[cell + 1] / count, count);
    }
  }
  return Float64Array.from(clusters);
}
