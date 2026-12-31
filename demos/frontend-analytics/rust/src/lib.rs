//! `wasm-bindgen` boundary for the frontend-analytics showcase.
//!
//! Every scenario follows the same pattern: JavaScript passes one packed typed array (or one
//! string) into a Rust *handle*, Rust validates and retains it, and later queries return
//! compact packed results. The pure kernels live in modules with no `wasm-bindgen` types so
//! they can be unit-tested with plain `cargo test`.

pub mod csv_pivot;
pub mod geo;
pub mod logs;
pub mod telemetry;
pub mod ticks;

use js_sys::Array;
use wasm_bindgen::prelude::*;

fn to_js_error(message: String) -> JsValue {
    JsValue::from_str(&message)
}

fn strings_to_array(values: &[String]) -> Array {
    values.iter().map(|value| JsValue::from_str(value)).collect()
}

/// Retained tick history. JavaScript must call `free()` when replacing the dataset.
#[wasm_bindgen]
pub struct TickStore {
    ticks: Vec<f64>,
}

#[wasm_bindgen]
impl TickStore {
    #[wasm_bindgen(constructor)]
    pub fn new(ticks: &[f64]) -> Result<TickStore, JsValue> {
        ticks::validate_ticks(ticks).map_err(to_js_error)?;
        Ok(TickStore { ticks: ticks.to_vec() })
    }

    #[wasm_bindgen(getter)]
    pub fn length(&self) -> u32 {
        (self.ticks.len() / ticks::TICK_WIDTH) as u32
    }

    pub fn ohlc(&self, bucket_ms: f64) -> Result<Vec<f64>, JsValue> {
        ticks::ohlc_bars(&self.ticks, bucket_ms).map_err(to_js_error)
    }
}

#[wasm_bindgen]
pub fn order_book_depth(orders: &[f64], tick_size: f64, levels: u32) -> Result<Vec<f64>, JsValue> {
    ticks::order_book_depth(orders, tick_size, levels as usize).map_err(to_js_error)
}

#[wasm_bindgen]
pub struct TelemetrySeries {
    xs: Vec<f64>,
    ys: Vec<f64>,
}

#[wasm_bindgen]
impl TelemetrySeries {
    #[wasm_bindgen(constructor)]
    pub fn new(xs: &[f64], ys: &[f64]) -> Result<TelemetrySeries, JsValue> {
        telemetry::validate_series(xs, ys).map_err(to_js_error)?;
        Ok(TelemetrySeries { xs: xs.to_vec(), ys: ys.to_vec() })
    }

    #[wasm_bindgen(getter)]
    pub fn length(&self) -> u32 {
        self.xs.len() as u32
    }

    pub fn lttb(&self, threshold: u32) -> Result<Vec<u32>, JsValue> {
        telemetry::lttb_indices(&self.xs, &self.ys, threshold as usize).map_err(to_js_error)
    }

    pub fn percentiles(&self, bucket_count: u32) -> Result<Vec<f64>, JsValue> {
        telemetry::bucket_percentiles(&self.xs, &self.ys, bucket_count as usize).map_err(to_js_error)
    }
}

#[wasm_bindgen]
pub struct SalesTable {
    data: csv_pivot::SalesData,
}

#[wasm_bindgen]
pub struct PivotResult {
    pivot: csv_pivot::Pivot,
}

#[wasm_bindgen]
impl SalesTable {
    #[wasm_bindgen(js_name = fromCsv)]
    pub fn from_csv(text: &str) -> Result<SalesTable, JsValue> {
        csv_pivot::SalesData::from_csv(text).map(|data| SalesTable { data }).map_err(to_js_error)
    }

    #[wasm_bindgen(getter, js_name = rowCount)]
    pub fn row_count(&self) -> u32 {
        self.data.row_count() as u32
    }

    #[wasm_bindgen(getter, js_name = errorCount)]
    pub fn error_count(&self) -> u32 {
        self.data.error_count as u32
    }

    pub fn errors(&self) -> Array {
        strings_to_array(&self.data.errors)
    }

    pub fn pivot(&self, row_dimension: &str, col_dimension: &str, measure: &str) -> Result<PivotResult, JsValue> {
        self.data
            .pivot(row_dimension, col_dimension, measure)
            .map(|pivot| PivotResult { pivot })
            .map_err(to_js_error)
    }
}

#[wasm_bindgen]
impl PivotResult {
    #[wasm_bindgen(js_name = rowKeys)]
    pub fn row_keys(&self) -> Array {
        strings_to_array(&self.pivot.row_keys)
    }

    #[wasm_bindgen(js_name = colKeys)]
    pub fn col_keys(&self) -> Array {
        strings_to_array(&self.pivot.col_keys)
    }

    pub fn values(&self) -> Vec<f64> {
        self.pivot.values.clone()
    }
}

#[wasm_bindgen]
pub struct LogIndex {
    index: logs::LogIndex,
}

#[wasm_bindgen]
impl LogIndex {
    #[wasm_bindgen(constructor)]
    pub fn new(text: &str) -> LogIndex {
        LogIndex { index: logs::LogIndex::new(text) }
    }

    #[wasm_bindgen(getter, js_name = lineCount)]
    pub fn line_count(&self) -> u32 {
        self.index.line_count() as u32
    }

    #[wasm_bindgen(getter, js_name = tokenCount)]
    pub fn token_count(&self) -> u32 {
        self.index.token_count() as u32
    }

    /// Returns `[total, ...ids]`; the UI reads line text from its own copy of the log.
    pub fn search(&self, query: &str, limit: u32) -> Vec<u32> {
        self.index.search(query, limit as usize)
    }
}

#[wasm_bindgen]
pub struct GeoStore {
    points: Vec<f64>,
}

#[wasm_bindgen]
impl GeoStore {
    #[wasm_bindgen(constructor)]
    pub fn new(points: &[f64]) -> Result<GeoStore, JsValue> {
        geo::validate_points(points).map_err(to_js_error)?;
        Ok(GeoStore { points: points.to_vec() })
    }

    #[wasm_bindgen(getter)]
    pub fn length(&self) -> u32 {
        (self.points.len() / geo::POINT_WIDTH) as u32
    }

    pub fn heatmap(&self, min_lon: f64, min_lat: f64, max_lon: f64, max_lat: f64, cols: u32, rows: u32) -> Result<Vec<u32>, JsValue> {
        let viewport = viewport(min_lon, min_lat, max_lon, max_lat, cols, rows);
        geo::heatmap_bins(&self.points, &viewport).map_err(to_js_error)
    }

    pub fn clusters(&self, min_lon: f64, min_lat: f64, max_lon: f64, max_lat: f64, cols: u32, rows: u32) -> Result<Vec<f64>, JsValue> {
        let viewport = viewport(min_lon, min_lat, max_lon, max_lat, cols, rows);
        geo::grid_clusters(&self.points, &viewport).map_err(to_js_error)
    }
}

fn viewport(min_lon: f64, min_lat: f64, max_lon: f64, max_lat: f64, cols: u32, rows: u32) -> geo::Viewport {
    geo::Viewport { min_lon, min_lat, max_lon, max_lat, cols: cols as usize, rows: rows as usize }
}
