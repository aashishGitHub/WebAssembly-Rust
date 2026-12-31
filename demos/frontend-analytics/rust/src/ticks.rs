//! Market-data kernels: OHLC/VWAP bucketing and order-book depth.
//!
//! Ticks are packed as `[time_ms, price, size]` triples so a million ticks cross the
//! JS/Wasm boundary as one `Float64Array` instead of a million objects.

use std::collections::BTreeMap;

pub const TICK_WIDTH: usize = 3;
pub const BAR_WIDTH: usize = 7;
pub const ORDER_WIDTH: usize = 3;
pub const DEPTH_WIDTH: usize = 4;
pub const SIDE_BID: f64 = 0.0;
pub const SIDE_ASK: f64 = 1.0;

pub fn validate_ticks(ticks: &[f64]) -> Result<(), String> {
    if ticks.len() % TICK_WIDTH != 0 {
        return Err("Tick buffer length must be a multiple of three".into());
    }
    let mut previous_time = f64::NEG_INFINITY;
    for tick in ticks.chunks_exact(TICK_WIDTH) {
        let (time, price, size) = (tick[0], tick[1], tick[2]);
        if !time.is_finite() || !price.is_finite() || !size.is_finite() {
            return Err("Ticks must contain only finite numbers".into());
        }
        if price <= 0.0 || size < 0.0 {
            return Err("Tick price must be positive and size non-negative".into());
        }
        if time < previous_time {
            return Err("Ticks must be sorted by time".into());
        }
        previous_time = time;
    }
    Ok(())
}

/// Buckets sorted ticks into bars of `[start, open, high, low, close, volume, vwap]`.
/// Empty buckets are omitted, which is the convention most candlestick charts expect.
pub fn ohlc_bars(ticks: &[f64], bucket_ms: f64) -> Result<Vec<f64>, String> {
    if !bucket_ms.is_finite() || bucket_ms <= 0.0 {
        return Err("Bucket size must be a positive number of milliseconds".into());
    }

    let mut bars = Vec::new();
    let mut start = f64::NAN;
    let (mut open, mut high, mut low, mut close) = (0.0, 0.0, 0.0, 0.0);
    let (mut volume, mut notional) = (0.0, 0.0);

    for tick in ticks.chunks_exact(TICK_WIDTH) {
        let (time, price, size) = (tick[0], tick[1], tick[2]);
        let bucket = (time / bucket_ms).floor() * bucket_ms;
        if bucket != start {
            if !start.is_nan() {
                push_bar(&mut bars, [start, open, high, low, close], volume, notional);
            }
            start = bucket;
            open = price;
            high = price;
            low = price;
            volume = 0.0;
            notional = 0.0;
        }
        high = high.max(price);
        low = low.min(price);
        close = price;
        volume += size;
        notional += price * size;
    }
    if !start.is_nan() {
        push_bar(&mut bars, [start, open, high, low, close], volume, notional);
    }
    Ok(bars)
}

fn push_bar(bars: &mut Vec<f64>, ohlc: [f64; 5], volume: f64, notional: f64) {
    let close = ohlc[4];
    let vwap = if volume > 0.0 { notional / volume } else { close };
    bars.extend_from_slice(&ohlc);
    bars.extend_from_slice(&[volume, vwap]);
}

/// Aggregates resting orders `[side, price, size]` into price levels.
/// Output rows are `[side, price, size, cumulative]`: best bids first (descending), then best asks (ascending).
pub fn order_book_depth(orders: &[f64], tick_size: f64, levels: usize) -> Result<Vec<f64>, String> {
    if orders.len() % ORDER_WIDTH != 0 {
        return Err("Order buffer length must be a multiple of three".into());
    }
    if !tick_size.is_finite() || tick_size <= 0.0 {
        return Err("Tick size must be positive".into());
    }

    // Integer price keys avoid grouping errors from floating-point price noise.
    let mut bids: BTreeMap<i64, f64> = BTreeMap::new();
    let mut asks: BTreeMap<i64, f64> = BTreeMap::new();
    for order in orders.chunks_exact(ORDER_WIDTH) {
        let (side, price, size) = (order[0], order[1], order[2]);
        if !price.is_finite() || price <= 0.0 || !size.is_finite() || size < 0.0 {
            return Err("Orders must have a positive price and non-negative size".into());
        }
        let key = (price / tick_size).round() as i64;
        let book = if side == SIDE_BID {
            &mut bids
        } else if side == SIDE_ASK {
            &mut asks
        } else {
            return Err("Order side must be 0 (bid) or 1 (ask)".into());
        };
        *book.entry(key).or_insert(0.0) += size;
    }

    let mut depth = Vec::with_capacity(levels * 2 * DEPTH_WIDTH);
    let mut cumulative = 0.0;
    for (key, size) in bids.iter().rev().take(levels) {
        cumulative += size;
        depth.extend_from_slice(&[SIDE_BID, *key as f64 * tick_size, *size, cumulative]);
    }
    cumulative = 0.0;
    for (key, size) in asks.iter().take(levels) {
        cumulative += size;
        depth.extend_from_slice(&[SIDE_ASK, *key as f64 * tick_size, *size, cumulative]);
    }
    Ok(depth)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TICKS: [f64; 15] = [
        0.0, 100.0, 1.0, //
        500.0, 102.0, 3.0, //
        999.0, 99.0, 1.0, //
        1000.0, 101.0, 2.0, //
        3500.0, 103.0, 1.0,
    ];

    #[test]
    fn buckets_ticks_and_omits_empty_buckets() {
        let bars = ohlc_bars(&TICKS, 1000.0).unwrap();
        assert_eq!(bars.len(), 3 * BAR_WIDTH);
        assert_eq!(&bars[..7], &[0.0, 100.0, 102.0, 99.0, 99.0, 5.0, 101.0]);
        assert_eq!(&bars[7..14], &[1000.0, 101.0, 101.0, 101.0, 101.0, 2.0, 101.0]);
        assert_eq!(bars[14], 3000.0);
    }

    #[test]
    fn rejects_unsorted_or_invalid_ticks() {
        assert!(validate_ticks(&[1.0, 10.0, 1.0, 0.0, 10.0, 1.0]).is_err());
        assert!(validate_ticks(&[0.0, f64::NAN, 1.0]).is_err());
        assert!(ohlc_bars(&TICKS, 0.0).is_err());
    }

    #[test]
    fn aggregates_depth_by_price_level() {
        let orders = [
            0.0, 99.98, 2.0, //
            0.0, 99.99, 1.0, //
            0.0, 99.99, 4.0, //
            1.0, 100.01, 3.0, //
            1.0, 100.02, 1.0,
        ];
        let depth = order_book_depth(&orders, 0.01, 10).unwrap();
        assert_eq!(depth.len(), 4 * DEPTH_WIDTH);
        assert_eq!(depth[2], 5.0);
        assert_eq!(depth[3], 5.0);
        assert_eq!(depth[7], 7.0);
        assert_eq!(depth[8], SIDE_ASK);
        assert_eq!(depth[11], 3.0);
        assert_eq!(depth[15], 4.0);
    }
}
