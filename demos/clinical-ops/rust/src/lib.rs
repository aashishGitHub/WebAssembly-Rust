use std::cell::RefCell;

use wasm_bindgen::prelude::*;

const ROW_WIDTH: usize = 6;
const SITE_COUNT: usize = 24;
const COUNTRY_COUNT: i32 = 6;
const STATUS_COUNT: i32 = 5;
const WEEK_COUNT: usize = 26;
const HEADER_WIDTH: usize = 7;
const SITE_WIDTH: usize = 5;
const MAX_RECORDS: usize = 500_000;
const MAX_PAGE_SIZE: u32 = 200;

const STATUS_ENROLLED: u32 = 1;
const STATUS_SCREEN_FAILED: u32 = 2;
const STATUS_COMPLETED: u32 = 3;
const STATUS_WITHDRAWN: u32 = 4;

#[derive(Clone, Copy, Debug)]
struct Record {
    subject_id: u32,
    site_id: u32,
    country_id: u32,
    status: u32,
    week: u32,
    adherence: u32,
}

thread_local! {
    static RECORDS: RefCell<Option<Vec<Record>>> = const { RefCell::new(None) };
    /// One summary per filter combination, built in a single pass at load time.
    static SUMMARY_CACHE: RefCell<Vec<Vec<u32>>> = const { RefCell::new(Vec::new()) };
    /// Row ids matching the most recent grid filter, so scrolling pages is O(page size).
    static PAGE_INDEX: RefCell<Option<FilteredIndex>> = const { RefCell::new(None) };
}

/// "All" plus six countries, and "all" plus five statuses: 7 × 6 = 42 combinations.
pub const COUNTRY_SLOTS: usize = COUNTRY_COUNT as usize + 1;
pub const STATUS_SLOTS: usize = STATUS_COUNT as usize + 1;
pub const SUMMARY_LENGTH: usize = HEADER_WIDTH + WEEK_COUNT + SITE_COUNT * SITE_WIDTH;

struct FilteredIndex {
    country_filter: i32,
    status_filter: i32,
    ids: Vec<u32>,
}

fn cache_slot(country_filter: i32, status_filter: i32) -> usize {
    (country_filter + 1) as usize * STATUS_SLOTS + (status_filter + 1) as usize
}

/// Each record contributes to exactly four summaries: all/all, its country/all,
/// all/its status, and its country/its status. Total work is 4N regardless of filter count.
fn build_summary_cache(records: &[Record]) -> Vec<Vec<u32>> {
    let mut cache = vec![vec![0_u32; SUMMARY_LENGTH]; COUNTRY_SLOTS * STATUS_SLOTS];
    for record in records {
        for country_filter in [-1, record.country_id as i32] {
            for status_filter in [-1, record.status as i32] {
                add_record(&mut cache[cache_slot(country_filter, status_filter)], record);
            }
        }
    }
    cache
}

#[wasm_bindgen]
pub fn load_records(rows: &[u32]) -> Result<u32, JsValue> {
    if rows.len() % ROW_WIDTH != 0 {
        return Err(JsValue::from_str(
            "Record buffer length must be a multiple of six",
        ));
    }

    let record_count = rows.len() / ROW_WIDTH;
    if record_count > MAX_RECORDS {
        return Err(JsValue::from_str("Dataset exceeds the 500,000 record demo limit"));
    }

    let mut records = Vec::with_capacity(record_count);
    for row in rows.chunks_exact(ROW_WIDTH) {
        if row[1] as usize >= SITE_COUNT
            || row[2] >= COUNTRY_COUNT as u32
            || row[3] >= STATUS_COUNT as u32
            || row[4] as usize >= WEEK_COUNT
            || row[5] > 100
        {
            return Err(JsValue::from_str("Record contains an out-of-range field"));
        }

        records.push(Record {
            subject_id: row[0],
            site_id: row[1],
            country_id: row[2],
            status: row[3],
            week: row[4],
            adherence: row[5],
        });
    }

    let cache = build_summary_cache(&records);
    SUMMARY_CACHE.with(|state| *state.borrow_mut() = cache);
    PAGE_INDEX.with(|state| *state.borrow_mut() = None);
    RECORDS.with(|state| {
        *state.borrow_mut() = Some(records);
    });
    Ok(record_count as u32)
}

/// O(1) dashboard read from the pre-aggregated cache. `analyze_dashboard` remains as the
/// full-scan kernel so the JS/Wasm benchmark still compares like with like.
#[wasm_bindgen]
pub fn cached_dashboard(country_filter: i32, status_filter: i32) -> Result<Vec<u32>, JsValue> {
    validate_filters(country_filter, status_filter)?;
    SUMMARY_CACHE.with(|state| {
        state
            .borrow()
            .get(cache_slot(country_filter, status_filter))
            .cloned()
            .ok_or_else(|| JsValue::from_str("Dataset has not been loaded"))
    })
}

#[wasm_bindgen]
pub fn analyze_dashboard(country_filter: i32, status_filter: i32) -> Result<Vec<u32>, JsValue> {
    validate_filters(country_filter, status_filter)?;
    RECORDS.with(|state| {
        let records = state.borrow();
        let records = records
            .as_deref()
            .ok_or_else(|| JsValue::from_str("Dataset has not been loaded"))?;
        Ok(summarize(records, country_filter, status_filter))
    })
}

#[wasm_bindgen]
pub fn get_page(
    country_filter: i32,
    status_filter: i32,
    offset: u32,
    limit: u32,
) -> Result<Vec<u32>, JsValue> {
    validate_filters(country_filter, status_filter)?;
    if limit == 0 || limit > MAX_PAGE_SIZE {
        return Err(JsValue::from_str("Page size must be between 1 and 200"));
    }

    RECORDS.with(|state| {
        let records = state.borrow();
        let records = records
            .as_deref()
            .ok_or_else(|| JsValue::from_str("Dataset has not been loaded"))?;

        PAGE_INDEX.with(|index_state| {
            let mut index_state = index_state.borrow_mut();
            let stale = index_state
                .as_ref()
                .map_or(true, |index| index.country_filter != country_filter || index.status_filter != status_filter);
            if stale {
                // One O(N) scan per filter change; every later page is a slice of this index.
                let ids = records
                    .iter()
                    .enumerate()
                    .filter(|(_, record)| matches_filters(record, country_filter, status_filter))
                    .map(|(position, _)| position as u32)
                    .collect();
                *index_state = Some(FilteredIndex { country_filter, status_filter, ids });
            }
            let ids = &index_state.as_ref().expect("index was just built").ids;
            let start = (offset as usize).min(ids.len());
            let end = start.saturating_add(limit as usize).min(ids.len());

            let mut page = Vec::with_capacity((end - start) * ROW_WIDTH);
            for &position in &ids[start..end] {
                let record = &records[position as usize];
                page.extend_from_slice(&[
                    record.subject_id,
                    record.site_id,
                    record.country_id,
                    record.status,
                    record.week,
                    record.adherence,
                ]);
            }
            Ok(page)
        })
    })
}

#[wasm_bindgen]
pub fn forecast_enrollment(weekly: &[u32], horizon: u32) -> Result<Vec<f64>, JsValue> {
    if weekly.is_empty() || weekly.len() > 52 {
        return Err(JsValue::from_str(
            "Provide between one and 52 weekly enrollment values",
        ));
    }
    if horizon == 0 || horizon > 12 {
        return Err(JsValue::from_str("Forecast horizon must be between 1 and 12"));
    }

    Ok(linear_forecast(weekly, horizon as usize))
}

fn validate_filters(country_filter: i32, status_filter: i32) -> Result<(), JsValue> {
    if country_filter < -1 || country_filter >= COUNTRY_COUNT {
        return Err(JsValue::from_str("Country filter is outside the supported range"));
    }
    if status_filter < -1 || status_filter >= STATUS_COUNT {
        return Err(JsValue::from_str("Status filter is outside the supported range"));
    }
    Ok(())
}

fn matches_filters(record: &Record, country_filter: i32, status_filter: i32) -> bool {
    (country_filter == -1 || record.country_id == country_filter as u32)
        && (status_filter == -1 || record.status == status_filter as u32)
}

fn has_enrolled(record: &Record) -> bool {
    matches!(
        record.status,
        STATUS_ENROLLED | STATUS_COMPLETED | STATUS_WITHDRAWN
    )
}

fn summarize(records: &[Record], country_filter: i32, status_filter: i32) -> Vec<u32> {
    let mut summary = vec![0_u32; SUMMARY_LENGTH];
    for record in records {
        if matches_filters(record, country_filter, status_filter) {
            add_record(&mut summary, record);
        }
    }
    summary
}

fn add_record(summary: &mut [u32], record: &Record) {
    summary[0] += 1;

    let site_offset = HEADER_WIDTH + WEEK_COUNT + record.site_id as usize * SITE_WIDTH;
    summary[site_offset] = record.site_id;
    summary[site_offset + 1] += 1;

    if record.status == STATUS_SCREEN_FAILED {
        summary[2] += 1;
        summary[site_offset + 3] += 1;
    }
    if record.status == STATUS_ENROLLED {
        summary[3] += 1;
    }
    if record.status == STATUS_COMPLETED {
        summary[4] += 1;
    }
    if has_enrolled(record) {
        summary[1] += 1;
        summary[5] += record.adherence;
        summary[6] += 1;
        summary[HEADER_WIDTH + record.week as usize] += 1;
        summary[site_offset + 2] += 1;
        summary[site_offset + 4] += record.adherence;
    }
}

fn linear_forecast(weekly: &[u32], horizon: usize) -> Vec<f64> {
    let window_start = weekly.len().saturating_sub(8);
    let window = &weekly[window_start..];
    let count = window.len() as f64;
    let mean_x = (count - 1.0) / 2.0;
    let mean_y = window.iter().map(|value| f64::from(*value)).sum::<f64>() / count;
    let numerator = window
        .iter()
        .enumerate()
        .map(|(index, value)| {
            (index as f64 - mean_x) * (f64::from(*value) - mean_y)
        })
        .sum::<f64>();
    let denominator = (0..window.len())
        .map(|index| (index as f64 - mean_x).powi(2))
        .sum::<f64>();
    let slope = if denominator == 0.0 {
        0.0
    } else {
        numerator / denominator
    };

    (1..=horizon)
        .map(|step| (mean_y + slope * (window.len() as f64 - 1.0 + step as f64 - mean_x)).max(0.0))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{
        build_summary_cache, cache_slot, linear_forecast, summarize, Record, HEADER_WIDTH, SITE_COUNT, SITE_WIDTH,
        WEEK_COUNT,
    };

    fn record(subject_id: u32, site_id: u32, country_id: u32, status: u32, week: u32) -> Record {
        Record {
            subject_id,
            site_id,
            country_id,
            status,
            week,
            adherence: 90,
        }
    }

    #[test]
    fn aggregates_totals_weekly_counts_and_site_metrics() {
        let records = [
            record(1, 2, 1, 1, 4),
            record(2, 2, 1, 2, 4),
            record(3, 3, 0, 3, 5),
        ];

        let result = summarize(&records, -1, -1);
        let site_2 = HEADER_WIDTH + WEEK_COUNT + 2 * SITE_WIDTH;

        assert_eq!(result.len(), HEADER_WIDTH + WEEK_COUNT + SITE_COUNT * SITE_WIDTH);
        assert_eq!(&result[..5], &[3, 2, 1, 1, 1]);
        assert_eq!(result[HEADER_WIDTH + 4], 1);
        assert_eq!(result[HEADER_WIDTH + 5], 1);
        assert_eq!(result[site_2 + 1], 2);
        assert_eq!(result[site_2 + 2], 1);
        assert_eq!(result[site_2 + 3], 1);
        assert_eq!(result[5], 180);
        assert_eq!(result[6], 2);
        assert_eq!(result[site_2 + 4], 90);
    }

    #[test]
    fn filters_by_country_and_status() {
        let records = [
            record(1, 2, 1, 1, 4),
            record(2, 2, 1, 2, 4),
            record(3, 3, 0, 3, 5),
        ];

        let result = summarize(&records, 1, 2);

        assert_eq!(result[0], 1);
        assert_eq!(result[1], 0);
        assert_eq!(result[2], 1);
    }

    #[test]
    fn projects_constant_recent_enrollment_without_inventing_growth() {
        let forecast = linear_forecast(&[5, 5, 5, 5, 5, 5, 5, 5], 4);

        assert_eq!(forecast, vec![5.0, 5.0, 5.0, 5.0]);
    }

    #[test]
    fn forecast_extrapolates_a_linear_trend() {
        let forecast = linear_forecast(&[1, 2, 3, 4], 2);

        assert_eq!(forecast, vec![5.0, 6.0]);
    }

    #[test]
    fn summary_cache_matches_a_full_scan_for_all_42_filters() {
        let records: Vec<Record> = (0..500_u32)
            .map(|i| Record {
                subject_id: i,
                site_id: (i * 7) % SITE_COUNT as u32,
                country_id: (i * 5) % 6,
                status: (i * 3) % 5,
                week: (i * 11) % WEEK_COUNT as u32,
                adherence: if (i * 3) % 5 == 0 || (i * 3) % 5 == 2 { 0 } else { 50 + i % 51 },
            })
            .collect();
        let cache = build_summary_cache(&records);
        assert_eq!(cache.len(), 42);
        for country in -1..6 {
            for status in -1..5 {
                assert_eq!(cache[cache_slot(country, status)], summarize(&records, country, status));
            }
        }
    }
}
