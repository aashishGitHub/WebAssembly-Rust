//! E-commerce/BI kernels: a strict CSV parser and dictionary-encoded pivot tables.
//!
//! AG Grid Community has no built-in pivot mode, so the pivot is computed here and the grid
//! receives flat rows plus generated column definitions.

use std::collections::HashMap;

pub const DIMENSIONS: [&str; 4] = ["region", "category", "channel", "month"];
pub const MEASURES: [&str; 2] = ["revenue", "units"];
pub const MAX_REPORTED_ERRORS: usize = 100;

#[derive(Debug, Default, PartialEq)]
pub struct CsvParse {
    pub header: Vec<String>,
    /// `(line_number, fields)` where line numbers are 1-based and refer to the record start.
    pub rows: Vec<(usize, Vec<String>)>,
    pub errors: Vec<String>,
    pub error_count: usize,
}

impl CsvParse {
    fn report(&mut self, line: usize, message: &str) {
        self.error_count += 1;
        if self.errors.len() < MAX_REPORTED_ERRORS {
            self.errors.push(format!("line {line}: {message}"));
        }
    }
}

/// RFC 4180-style parser: quoted fields, `""` escapes, embedded newlines, CRLF or LF.
/// Malformed records are reported and skipped instead of aborting the whole file.
pub fn parse_csv(text: &str) -> CsvParse {
    let mut result = CsvParse::default();
    let mut record: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut after_quote = false;
    let mut record_error: Option<&str> = None;
    let mut line = 1_usize;
    let mut record_line = 1_usize;
    let mut chars = text.chars().peekable();

    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    field.push('"');
                    chars.next();
                } else {
                    in_quotes = false;
                    after_quote = true;
                }
            } else {
                if c == '\n' {
                    line += 1;
                }
                field.push(c);
            }
            continue;
        }

        match c {
            '"' if field.is_empty() && !after_quote => in_quotes = true,
            '"' => {
                record_error.get_or_insert("unexpected quote inside an unquoted field");
                field.push(c);
            }
            ',' => {
                record.push(std::mem::take(&mut field));
                after_quote = false;
            }
            '\r' | '\n' => {
                if c == '\r' && chars.peek() == Some(&'\n') {
                    chars.next();
                }
                record.push(std::mem::take(&mut field));
                finish_record(&mut result, &mut record, record_error.take(), record_line);
                after_quote = false;
                line += 1;
                record_line = line;
            }
            _ => {
                if after_quote {
                    record_error.get_or_insert("unexpected character after closing quote");
                }
                field.push(c);
            }
        }
    }

    if in_quotes {
        result.report(record_line, "unterminated quoted field");
    } else if !field.is_empty() || !record.is_empty() || after_quote {
        record.push(field);
        finish_record(&mut result, &mut record, record_error, record_line);
    }
    result
}

fn finish_record(result: &mut CsvParse, record: &mut Vec<String>, error: Option<&str>, line: usize) {
    let fields = std::mem::take(record);
    if fields.len() == 1 && fields[0].is_empty() && error.is_none() {
        return; // blank line
    }
    if result.header.is_empty() {
        result.header = fields;
        return;
    }
    if let Some(message) = error {
        result.report(line, message);
    } else if fields.len() != result.header.len() {
        let message = format!("expected {} fields, found {}", result.header.len(), fields.len());
        result.report(line, &message);
    } else {
        result.rows.push((line, fields));
    }
}

/// Accepts `-?digits(.digits)?` only, so Rust and JavaScript agree on every accepted value.
pub fn is_strict_decimal(value: &str) -> bool {
    let digits = value.strip_prefix('-').unwrap_or(value);
    let mut parts = digits.splitn(2, '.');
    let whole = parts.next().unwrap_or("");
    let fraction = parts.next();
    let all_digits = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    all_digits(whole) && fraction.map_or(true, all_digits)
}

/// Requires an ASCII `YYYY-MM` prefix. Checking bytes (not `len()`) keeps Rust, which counts
/// UTF-8 bytes, and JavaScript, which counts UTF-16 units, in agreement for every input.
pub fn has_month_prefix(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() >= 7
        && bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
}

#[derive(Debug, Default)]
pub struct SalesData {
    dictionaries: [Vec<String>; 4],
    codes: [Vec<u32>; 4],
    measures: [Vec<f64>; 2],
    pub errors: Vec<String>,
    pub error_count: usize,
}

#[derive(Debug, PartialEq)]
pub struct Pivot {
    pub row_keys: Vec<String>,
    pub col_keys: Vec<String>,
    /// Row-major `row_keys.len() × col_keys.len()` cell values.
    pub values: Vec<f64>,
}

impl SalesData {
    pub fn from_csv(text: &str) -> Result<SalesData, String> {
        let parsed = parse_csv(text);
        let column = |name: &str| {
            parsed
                .header
                .iter()
                .position(|h| h == name)
                .ok_or_else(|| format!("missing required column \"{name}\""))
        };
        let date_index = column("date")?;
        let dim_indexes = [column("region")?, column("category")?, column("channel")?];
        let measure_indexes = [column("revenue")?, column("units")?];

        let mut data = SalesData {
            errors: parsed.errors.clone(),
            error_count: parsed.error_count,
            ..SalesData::default()
        };
        let mut lookups: [HashMap<String, u32>; 4] = Default::default();

        for (line, fields) in &parsed.rows {
            let date = &fields[date_index];
            let valid_date = has_month_prefix(date);
            let measures_valid = measure_indexes.iter().all(|&i| is_strict_decimal(&fields[i]));
            if !valid_date || !measures_valid {
                data.error_count += 1;
                if data.errors.len() < MAX_REPORTED_ERRORS {
                    data.errors.push(format!("line {line}: invalid date or numeric value"));
                }
                continue;
            }

            let values = [
                fields[dim_indexes[0]].as_str(),
                fields[dim_indexes[1]].as_str(),
                fields[dim_indexes[2]].as_str(),
                &date[..7],
            ];
            for (dimension, value) in values.iter().enumerate() {
                let next_code = data.dictionaries[dimension].len() as u32;
                let code = *lookups[dimension].entry((*value).to_string()).or_insert_with(|| {
                    data.dictionaries[dimension].push((*value).to_string());
                    next_code
                });
                data.codes[dimension].push(code);
            }
            for (measure, &index) in measure_indexes.iter().enumerate() {
                // Safe: is_strict_decimal guarantees a parseable value.
                data.measures[measure].push(fields[index].parse::<f64>().unwrap_or(0.0));
            }
        }
        Ok(data)
    }

    pub fn row_count(&self) -> usize {
        self.measures[0].len()
    }

    pub fn pivot(&self, row_dimension: &str, col_dimension: &str, measure: &str) -> Result<Pivot, String> {
        let row_dim = dimension_index(row_dimension)?;
        let col_dim = dimension_index(col_dimension)?;
        let measure_index = MEASURES
            .iter()
            .position(|m| *m == measure)
            .ok_or_else(|| format!("unknown measure \"{measure}\""))?;

        let (row_keys, row_rank) = sorted_dictionary(&self.dictionaries[row_dim]);
        let (col_keys, col_rank) = sorted_dictionary(&self.dictionaries[col_dim]);
        let mut values = vec![0.0; row_keys.len() * col_keys.len()];
        let measure_values = &self.measures[measure_index];

        for row in 0..self.row_count() {
            let r = row_rank[self.codes[row_dim][row] as usize];
            let c = col_rank[self.codes[col_dim][row] as usize];
            values[r * col_keys.len() + c] += measure_values[row];
        }
        Ok(Pivot { row_keys, col_keys, values })
    }
}

fn dimension_index(name: &str) -> Result<usize, String> {
    DIMENSIONS
        .iter()
        .position(|d| *d == name)
        .ok_or_else(|| format!("unknown dimension \"{name}\""))
}

/// Returns keys sorted by string and a `code -> sorted position` lookup.
fn sorted_dictionary(dictionary: &[String]) -> (Vec<String>, Vec<usize>) {
    let mut order: Vec<usize> = (0..dictionary.len()).collect();
    order.sort_by(|a, b| dictionary[*a].cmp(&dictionary[*b]));
    let mut rank = vec![0; dictionary.len()];
    for (position, code) in order.iter().enumerate() {
        rank[*code] = position;
    }
    (order.iter().map(|code| dictionary[*code].clone()).collect(), rank)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_quotes_escapes_crlf_and_embedded_newlines() {
        let parsed = parse_csv("a,b\r\n\"x, y\",\"say \"\"hi\"\"\"\r\n\"multi\nline\",2\n");
        assert_eq!(parsed.header, vec!["a", "b"]);
        assert_eq!(parsed.rows[0], (2, vec!["x, y".to_string(), "say \"hi\"".to_string()]));
        assert_eq!(parsed.rows[1], (3, vec!["multi\nline".to_string(), "2".to_string()]));
        assert_eq!(parsed.error_count, 0);
    }

    #[test]
    fn reports_malformed_records_with_line_numbers() {
        let parsed = parse_csv("a,b\n1\n\"open,2\n");
        assert!(parsed.rows.is_empty());
        assert_eq!(parsed.errors, vec!["line 2: expected 2 fields, found 1", "line 3: unterminated quoted field"]);
    }

    #[test]
    fn accepts_only_strict_decimals() {
        assert!(is_strict_decimal("12.50"));
        assert!(is_strict_decimal("-3"));
        for bad in ["", " 1", "1e3", "0x10", "inf", "1.", ".5", "NaN"] {
            assert!(!is_strict_decimal(bad), "{bad} should be rejected");
        }
    }

    #[test]
    fn requires_an_ascii_month_prefix() {
        assert!(has_month_prefix("2026-01-31"));
        assert!(has_month_prefix("2026-01"));
        for bad in ["2026-1", "26-01-01", "2026/01/01", "2026-0é", "２０２６-01"] {
            assert!(!has_month_prefix(bad), "{bad} should be rejected");
        }
    }

    #[test]
    fn pivots_sorted_dimensions_and_skips_invalid_rows() {
        let csv = "date,region,category,channel,units,revenue\n\
                   2026-01-03,West,Toys,Web,2,20.5\n\
                   2026-02-01,East,Toys,Store,1,10\n\
                   2026-01-09,West,Books,Web,3,30\n\
                   2026-01-10,West,Books,Web,x,1\n";
        let data = SalesData::from_csv(csv).unwrap();
        assert_eq!(data.row_count(), 3);
        assert_eq!(data.error_count, 1);
        let pivot = data.pivot("region", "category", "revenue").unwrap();
        assert_eq!(pivot.row_keys, vec!["East", "West"]);
        assert_eq!(pivot.col_keys, vec!["Books", "Toys"]);
        assert_eq!(pivot.values, vec![0.0, 10.0, 30.0, 20.5]);
        let by_month = data.pivot("month", "channel", "units").unwrap();
        assert_eq!(by_month.row_keys, vec!["2026-01", "2026-02"]);
        assert_eq!(by_month.values, vec![0.0, 5.0, 1.0, 0.0]);
    }
}
