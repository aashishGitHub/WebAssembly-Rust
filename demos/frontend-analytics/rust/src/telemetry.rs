//! Telemetry kernels: LTTB downsampling and bucketed percentiles.
//!
//! Charts rarely need more points than horizontal pixels. Reducing millions of samples to
//! a few thousand in Wasm keeps chart libraries (uPlot here) fast and memory-light.

pub const PERCENTILE_WIDTH: usize = 5;

pub fn validate_series(xs: &[f64], ys: &[f64]) -> Result<(), String> {
    if xs.len() != ys.len() {
        return Err("x and y series must have the same length".into());
    }
    let mut previous = f64::NEG_INFINITY;
    for (x, y) in xs.iter().zip(ys) {
        if !x.is_finite() || !y.is_finite() {
            return Err("Series must contain only finite numbers".into());
        }
        if *x < previous {
            return Err("x values must be non-decreasing".into());
        }
        previous = *x;
    }
    Ok(())
}

/// Largest-Triangle-Three-Buckets: returns the indices of the samples to keep.
/// The first and last samples are always kept.
pub fn lttb_indices(xs: &[f64], ys: &[f64], threshold: usize) -> Result<Vec<u32>, String> {
    let n = xs.len();
    if threshold < 3 {
        return Err("LTTB threshold must be at least 3".into());
    }
    if threshold >= n {
        return Ok((0..n as u32).collect());
    }

    let every = (n - 2) as f64 / (threshold - 2) as f64;
    let mut sampled = Vec::with_capacity(threshold);
    let mut a = 0_usize;
    sampled.push(0_u32);

    for i in 0..threshold - 2 {
        // Average of the *next* bucket is the third triangle vertex.
        let avg_start = ((i + 1) as f64 * every).floor() as usize + 1;
        let avg_end = (((i + 2) as f64 * every).floor() as usize + 1).min(n);
        let span = (avg_end - avg_start) as f64;
        let mut avg_x = 0.0;
        let mut avg_y = 0.0;
        for j in avg_start..avg_end {
            avg_x += xs[j];
            avg_y += ys[j];
        }
        avg_x /= span;
        avg_y /= span;

        let range_start = (i as f64 * every).floor() as usize + 1;
        let range_end = ((i + 1) as f64 * every).floor() as usize + 1;
        let mut max_area = -1.0;
        let mut next_a = range_start;
        for j in range_start..range_end {
            let area =
                ((xs[a] - avg_x) * (ys[j] - ys[a]) - (xs[a] - xs[j]) * (avg_y - ys[a])).abs() * 0.5;
            if area > max_area {
                max_area = area;
                next_a = j;
            }
        }
        sampled.push(next_a as u32);
        a = next_a;
    }

    sampled.push((n - 1) as u32);
    Ok(sampled)
}

/// Splits the x-range into equal buckets and returns rows of `[start_x, count, p50, p95, p99]`.
/// Percentiles use the nearest-rank method; empty buckets report NaN.
pub fn bucket_percentiles(xs: &[f64], ys: &[f64], bucket_count: usize) -> Result<Vec<f64>, String> {
    if bucket_count == 0 || bucket_count > 10_000 {
        return Err("Bucket count must be between 1 and 10,000".into());
    }
    if xs.is_empty() {
        return Ok(Vec::new());
    }

    let min = xs[0];
    let max = xs[xs.len() - 1];
    let width = (max - min) / bucket_count as f64;
    let mut buckets: Vec<Vec<f64>> = vec![Vec::new(); bucket_count];
    for (x, y) in xs.iter().zip(ys) {
        let index = if width == 0.0 {
            0
        } else {
            (((x - min) / width).floor() as usize).min(bucket_count - 1)
        };
        buckets[index].push(*y);
    }

    let mut result = Vec::with_capacity(bucket_count * PERCENTILE_WIDTH);
    for (index, values) in buckets.iter_mut().enumerate() {
        values.sort_by(f64::total_cmp);
        result.extend_from_slice(&[
            min + width * index as f64,
            values.len() as f64,
            nearest_rank(values, 50),
            nearest_rank(values, 95),
            nearest_rank(values, 99),
        ]);
    }
    Ok(result)
}

fn nearest_rank(sorted: &[f64], percentile: usize) -> f64 {
    if sorted.is_empty() {
        return f64::NAN;
    }
    // Integer arithmetic keeps the rank identical to the TypeScript implementation.
    let rank = (percentile * sorted.len() + 99) / 100;
    sorted[rank.max(1) - 1]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_first_and_last_and_selects_peaks() {
        let xs: Vec<f64> = (0..10).map(f64::from).collect();
        let ys = [0.0, 1.0, 0.0, 9.0, 0.0, 1.0, 0.0, -7.0, 0.0, 1.0];
        let indices = lttb_indices(&xs, &ys, 5).unwrap();
        assert_eq!(indices, vec![0, 2, 3, 7, 9]);
    }

    #[test]
    fn returns_all_indices_when_threshold_covers_series() {
        let xs = [0.0, 1.0, 2.0];
        assert_eq!(lttb_indices(&xs, &xs, 10).unwrap(), vec![0, 1, 2]);
        assert!(lttb_indices(&xs, &xs, 2).is_err());
    }

    #[test]
    fn computes_nearest_rank_percentiles_per_bucket() {
        let xs: Vec<f64> = (0..100).map(f64::from).collect();
        let ys: Vec<f64> = (1..=100).map(f64::from).collect();
        let rows = bucket_percentiles(&xs, &ys, 1).unwrap();
        assert_eq!(rows, vec![0.0, 100.0, 50.0, 95.0, 99.0]);
    }

    #[test]
    fn reports_nan_for_empty_buckets() {
        let rows = bucket_percentiles(&[0.0, 10.0], &[1.0, 2.0], 4).unwrap();
        assert_eq!(rows[1], 1.0);
        assert_eq!(rows[PERCENTILE_WIDTH + 1], 0.0);
        assert!(rows[PERCENTILE_WIDTH + 2].is_nan());
        assert_eq!(rows[3 * PERCENTILE_WIDTH + 1], 1.0);
    }
}
