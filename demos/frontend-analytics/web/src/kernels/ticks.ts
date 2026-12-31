/**
 * Market-data reference kernels. These mirror `rust/src/ticks.rs` operation-for-operation
 * so JavaScript and Wasm results can be compared bit-for-bit in parity checks.
 */

export const TICK_WIDTH = 3;
export const BAR_WIDTH = 7;
export const ORDER_WIDTH = 3;
export const DEPTH_WIDTH = 4;
export const SIDE_BID = 0;
export const SIDE_ASK = 1;

export function validateTicks(ticks: Float64Array): void {
  if (ticks.length % TICK_WIDTH !== 0) {
    throw new Error("Tick buffer length must be a multiple of three");
  }
  let previousTime = -Infinity;
  for (let offset = 0; offset < ticks.length; offset += TICK_WIDTH) {
    const time = ticks[offset];
    const price = ticks[offset + 1];
    const size = ticks[offset + 2];
    if (!Number.isFinite(time) || !Number.isFinite(price) || !Number.isFinite(size)) {
      throw new Error("Ticks must contain only finite numbers");
    }
    if (price <= 0 || size < 0) {
      throw new Error("Tick price must be positive and size non-negative");
    }
    if (time < previousTime) {
      throw new Error("Ticks must be sorted by time");
    }
    previousTime = time;
  }
}

/** Rows of `[start, open, high, low, close, volume, vwap]`; empty buckets are omitted. */
export function ohlcBars(ticks: Float64Array, bucketMs: number): Float64Array {
  if (!Number.isFinite(bucketMs) || bucketMs <= 0) {
    throw new Error("Bucket size must be a positive number of milliseconds");
  }

  const bars: number[] = [];
  let start = NaN;
  let open = 0;
  let high = 0;
  let low = 0;
  let close = 0;
  let volume = 0;
  let notional = 0;

  const pushBar = () => {
    const vwap = volume > 0 ? notional / volume : close;
    bars.push(start, open, high, low, close, volume, vwap);
  };

  for (let offset = 0; offset < ticks.length; offset += TICK_WIDTH) {
    const time = ticks[offset];
    const price = ticks[offset + 1];
    const size = ticks[offset + 2];
    const bucket = Math.floor(time / bucketMs) * bucketMs;
    if (bucket !== start) {
      if (!Number.isNaN(start)) {
        pushBar();
      }
      start = bucket;
      open = price;
      high = price;
      low = price;
      volume = 0;
      notional = 0;
    }
    high = Math.max(high, price);
    low = Math.min(low, price);
    close = price;
    volume += size;
    notional += price * size;
  }
  if (!Number.isNaN(start)) {
    pushBar();
  }
  return Float64Array.from(bars);
}

/** Rows of `[side, price, size, cumulative]`: best bids (descending) then best asks (ascending). */
export function orderBookDepth(orders: Float64Array, tickSize: number, levels: number): Float64Array {
  if (orders.length % ORDER_WIDTH !== 0) {
    throw new Error("Order buffer length must be a multiple of three");
  }
  if (!Number.isFinite(tickSize) || tickSize <= 0) {
    throw new Error("Tick size must be positive");
  }

  const bids = new Map<number, number>();
  const asks = new Map<number, number>();
  for (let offset = 0; offset < orders.length; offset += ORDER_WIDTH) {
    const side = orders[offset];
    const price = orders[offset + 1];
    const size = orders[offset + 2];
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size < 0) {
      throw new Error("Orders must have a positive price and non-negative size");
    }
    // Prices are positive, so Math.round matches Rust's f64::round here.
    const key = Math.round(price / tickSize);
    const book = side === SIDE_BID ? bids : side === SIDE_ASK ? asks : undefined;
    if (!book) {
      throw new Error("Order side must be 0 (bid) or 1 (ask)");
    }
    book.set(key, (book.get(key) ?? 0) + size);
  }

  const depth: number[] = [];
  const appendSide = (book: Map<number, number>, side: number, descending: boolean) => {
    const keys = [...book.keys()].sort((a, b) => (descending ? b - a : a - b));
    let cumulative = 0;
    for (const key of keys.slice(0, levels)) {
      const size = book.get(key) ?? 0;
      cumulative += size;
      depth.push(side, key * tickSize, size, cumulative);
    }
  };
  appendSide(bids, SIDE_BID, true);
  appendSide(asks, SIDE_ASK, false);
  return Float64Array.from(depth);
}
