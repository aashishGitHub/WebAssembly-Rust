//! Geospatial kernels: heatmap binning and grid clustering for a lon/lat viewport.
//!
//! Re-binning hundreds of thousands of points on every pan/zoom is a classic case where a
//! tight Wasm loop in a worker keeps a map-style chart responsive.

pub const POINT_WIDTH: usize = 2;
pub const CLUSTER_WIDTH: usize = 3;
pub const MAX_GRID_CELLS: usize = 1_000_000;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    pub min_lon: f64,
    pub min_lat: f64,
    pub max_lon: f64,
    pub max_lat: f64,
    pub cols: usize,
    pub rows: usize,
}

impl Viewport {
    pub fn validate(&self) -> Result<(), String> {
        let bounds = [self.min_lon, self.min_lat, self.max_lon, self.max_lat];
        if bounds.iter().any(|v| !v.is_finite()) {
            return Err("Viewport bounds must be finite".into());
        }
        if self.min_lon >= self.max_lon || self.min_lat >= self.max_lat {
            return Err("Viewport minimum must be less than maximum".into());
        }
        if self.cols == 0 || self.rows == 0 || self.cols * self.rows > MAX_GRID_CELLS {
            return Err("Grid must have between 1 and 1,000,000 cells".into());
        }
        Ok(())
    }

    /// Row-major cell index (row 0 is the southern edge), or `None` outside the viewport.
    /// Points exactly on the max edge belong to the last cell instead of being dropped.
    pub fn cell(&self, lon: f64, lat: f64) -> Option<usize> {
        if !lon.is_finite() || !lat.is_finite() || lat.abs() > 90.0 || lon.abs() > 180.0 {
            return None;
        }
        if lon < self.min_lon || lon > self.max_lon || lat < self.min_lat || lat > self.max_lat {
            return None;
        }
        let col = ((lon - self.min_lon) / (self.max_lon - self.min_lon) * self.cols as f64).floor() as usize;
        let row = ((lat - self.min_lat) / (self.max_lat - self.min_lat) * self.rows as f64).floor() as usize;
        Some(row.min(self.rows - 1) * self.cols + col.min(self.cols - 1))
    }
}

pub fn validate_points(points: &[f64]) -> Result<(), String> {
    if points.len() % POINT_WIDTH != 0 {
        return Err("Point buffer length must be a multiple of two".into());
    }
    Ok(())
}

/// Counts points per cell; invalid coordinates and points outside the viewport are skipped.
pub fn heatmap_bins(points: &[f64], viewport: &Viewport) -> Result<Vec<u32>, String> {
    viewport.validate()?;
    let mut counts = vec![0_u32; viewport.cols * viewport.rows];
    for point in points.chunks_exact(POINT_WIDTH) {
        if let Some(cell) = viewport.cell(point[0], point[1]) {
            counts[cell] += 1;
        }
    }
    Ok(counts)
}

/// Returns `[mean_lon, mean_lat, count]` for each non-empty cell in cell order.
pub fn grid_clusters(points: &[f64], viewport: &Viewport) -> Result<Vec<f64>, String> {
    viewport.validate()?;
    let cells = viewport.cols * viewport.rows;
    let mut sums = vec![[0.0_f64; 3]; cells];
    for point in points.chunks_exact(POINT_WIDTH) {
        if let Some(cell) = viewport.cell(point[0], point[1]) {
            sums[cell][0] += point[0];
            sums[cell][1] += point[1];
            sums[cell][2] += 1.0;
        }
    }
    let mut clusters = Vec::new();
    for [lon, lat, count] in sums {
        if count > 0.0 {
            clusters.extend_from_slice(&[lon / count, lat / count, count]);
        }
    }
    Ok(clusters)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEW: Viewport = Viewport { min_lon: 0.0, min_lat: 0.0, max_lon: 10.0, max_lat: 10.0, cols: 2, rows: 2 };

    #[test]
    fn bins_points_including_max_edges() {
        let points = [1.0, 1.0, 9.0, 1.0, 10.0, 10.0, 5.0, 5.0, 11.0, 1.0, f64::NAN, 1.0];
        assert_eq!(heatmap_bins(&points, &VIEW).unwrap(), vec![1, 1, 0, 2]);
    }

    #[test]
    fn rejects_invalid_viewports() {
        let mut view = VIEW;
        view.max_lon = 0.0;
        assert!(heatmap_bins(&[], &view).is_err());
        view = VIEW;
        view.cols = 0;
        assert!(grid_clusters(&[], &view).is_err());
    }

    #[test]
    fn clusters_by_cell_mean() {
        let points = [1.0, 1.0, 3.0, 3.0, 9.0, 9.0];
        assert_eq!(grid_clusters(&points, &VIEW).unwrap(), vec![2.0, 2.0, 2.0, 9.0, 9.0, 1.0]);
    }
}
