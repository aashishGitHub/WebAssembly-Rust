# 07 — Parsing, Search and Text

Parsing large files and searching large text are natural Wasm workloads: the input is a big byte buffer, the work is a tight loop, and the output can be compact (columns, indexes, match ids). But text is also where Wasm can quietly lose: JS strings are UTF-16, Rust strings are UTF-8, and every crossing converts and copies. This file covers a correct CSV state machine in Rust, encoding costs, tokenizing, inverted indexes for log search, prefix search, and the bundle-size cost of the `regex` crate.

**Prerequisites:** [01 — Rust essentials](01-rust-essentials-for-wasm.md), [02 — wasm-bindgen and boundaries](02-wasm-bindgen-and-boundaries.md), [03 — Memory and data layout](03-memory-and-data-layout.md).

[← Back to the question bank index](README.md)

---

## Beginner

### Q1. Why is `line.split(',')` not a correct CSV parser? ⭐ Frequently asked

Real CSV (RFC 4180 style) allows:

- **Quoted fields** containing commas: `"Smith, J",42`
- **Escaped quotes** inside quotes as two quotes: `"said ""hi"""` → `said "hi"`
- **Newlines inside quoted fields**: `"line one\nline two"`
- **CRLF** line endings (`\r\n`), common from Excel/Windows
- An optional UTF-8 **BOM** at the start

`split(',')` and `split('\n')` break all of these. A small state machine handles them correctly in a single pass.

### Q2. What does a CSV state machine look like?

Four states are enough:

| State | Meaning | On `"` | On `,` | On newline | Other byte |
|-------|---------|--------|--------|------------|------------|
| FieldStart | at start of a field | → Quoted | end empty field | end row | → Unquoted, push |
| Unquoted | inside plain field | **error** | end field | end row | push |
| Quoted | inside `"..."` | → QuoteInQuoted | push | push | push |
| QuoteInQuoted | just saw `"` in quoted | push `"`, → Quoted (escaped quote) | end field | end row | **error** |

The code is in Mid Q1.

### Q3. Why do JS and Rust strings differ, and why does it matter for Wasm? ⭐ Frequently asked

- JS strings are sequences of **UTF-16** code units (`"é".length === 1`, `"😀".length === 2`).
- Rust `String`/`&str` are **UTF-8** bytes (`"é".len() == 2`, `"😀".len() == 4`).

Passing a string to Wasm means encoding UTF-16 → UTF-8 and copying into linear memory; returning means decoding back. For a few strings, irrelevant. For 100k log lines passed one by one, the conversions can cost more than the search.

### Q4. How do you get file bytes into Wasm without creating a JS string at all?

Read the file as bytes and pass the bytes. Files are typically already UTF-8.

```ts
const bytes = new Uint8Array(await file.arrayBuffer());
const table = parse_csv_columns(bytes); // Rust: fn parse_csv_columns(input: &[u8]) -> ...
```

Avoid `await file.text()` followed by passing the string: that decodes UTF-8 → UTF-16 in JS, then wasm-bindgen encodes it back to UTF-8.

### Q5. What do `TextEncoder` and `TextDecoder` do, and what is `encodeInto`?

`TextEncoder.encode(str)` returns a new `Uint8Array` of UTF-8 bytes. `encodeInto(str, target)` writes into an existing buffer (e.g. a view on Wasm memory) and returns `{ read, written }` — no intermediate allocation. `TextDecoder.decode(bytes)` turns UTF-8 bytes back into a JS string.

```ts
const enc = new TextEncoder();
const maxBytes = query.length * 3; // each UTF-16 code unit encodes to at most 3 bytes
const ptr = wasm.alloc(maxBytes);
const { written } = enc.encodeInto(query, new Uint8Array(wasm.memory.buffer, ptr, maxBytes));
const hits = wasm.search(ptr, written);
wasm.dealloc(ptr, maxBytes);
```

(wasm-bindgen does this for you for `&str` parameters; the manual version is useful when you manage buffers yourself.)

### Q6. What is tokenizing, and what is a simple tokenizer for logs?

Tokenizing splits text into searchable terms. A simple, fast log tokenizer: split on non-alphanumeric ASCII, lowercase ASCII, ignore empty tokens.

```rust
pub fn tokens(line: &str) -> impl Iterator<Item = String> + '_ {
    line.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
}
```

This treats non-ASCII characters as separators — fine for machine logs, wrong for multilingual text (where you would need Unicode-aware segmentation, which costs bundle size).

---

## Mid level

### Q1. Implement a correct CSV parser in Rust. ⭐ Frequently asked

```rust
#[derive(Debug, PartialEq)]
pub enum CsvError {
    UnterminatedQuote { line: usize },
    UnexpectedQuote { line: usize },
    FieldCount { line: usize, expected: usize, found: usize },
    InvalidUtf8 { line: usize },
}

#[derive(Clone, Copy, PartialEq)]
enum State {
    FieldStart,
    Unquoted,
    Quoted,
    QuoteInQuoted,
}

fn end_field(row: &mut Vec<String>, field: &mut Vec<u8>, line: usize) -> Result<(), CsvError> {
    let s = String::from_utf8(std::mem::take(field)).map_err(|_| CsvError::InvalidUtf8 { line })?;
    row.push(s);
    Ok(())
}

fn end_row(
    rows: &mut Vec<Vec<String>>,
    row: &mut Vec<String>,
    expected: &mut Option<usize>,
    line: usize,
) -> Result<(), CsvError> {
    let found = row.len();
    match *expected {
        None => *expected = Some(found),
        Some(e) if e != found => return Err(CsvError::FieldCount { line, expected: e, found }),
        Some(_) => {}
    }
    rows.push(std::mem::take(row));
    Ok(())
}

/// Strict RFC-4180-style parser: quotes, escaped quotes (""), CRLF/LF,
/// newlines inside quotes, optional UTF-8 BOM. Blank lines are skipped.
pub fn parse_csv(input: &[u8]) -> Result<Vec<Vec<String>>, CsvError> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = Vec::new();
    let mut expected = None;
    let mut state = State::FieldStart;
    let mut line = 1;
    let mut row_line = 1; // line where the current record started
    let mut i = if input.starts_with(&[0xEF, 0xBB, 0xBF]) { 3 } else { 0 };

    while i < input.len() {
        let b = input[i];
        match (state, b) {
            (State::Quoted, b'"') => state = State::QuoteInQuoted,
            (State::Quoted, _) => {
                if b == b'\n' {
                    line += 1;
                }
                field.push(b);
            }
            (State::QuoteInQuoted, b'"') => {
                field.push(b'"');
                state = State::Quoted;
            }
            (State::FieldStart, b'"') => state = State::Quoted,
            (State::Unquoted, b'"') => return Err(CsvError::UnexpectedQuote { line }),
            (_, b',') => {
                end_field(&mut row, &mut field, line)?;
                state = State::FieldStart;
            }
            (_, b'\r' | b'\n') => {
                if b == b'\r' && input.get(i + 1) == Some(&b'\n') {
                    i += 1;
                }
                let blank_line = state == State::FieldStart && row.is_empty();
                if !blank_line {
                    end_field(&mut row, &mut field, line)?;
                    end_row(&mut rows, &mut row, &mut expected, row_line)?;
                }
                line += 1;
                row_line = line;
                state = State::FieldStart;
            }
            (State::QuoteInQuoted, _) => return Err(CsvError::UnexpectedQuote { line }),
            (_, _) => {
                field.push(b);
                state = State::Unquoted;
            }
        }
        i += 1;
    }

    match state {
        State::Quoted => return Err(CsvError::UnterminatedQuote { line: row_line }),
        State::FieldStart if row.is_empty() => {}
        _ => {
            end_field(&mut row, &mut field, line)?;
            end_row(&mut rows, &mut row, &mut expected, row_line)?;
        }
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_escapes_crlf_and_embedded_newlines() {
        let input = b"name,note\r\n\"Smith, J\",\"said \"\"hi\"\"\"\r\nLee,\"multi\nline\"\r\n";
        let rows = parse_csv(input).unwrap();
        assert_eq!(
            rows,
            vec![
                vec!["name", "note"],
                vec!["Smith, J", "said \"hi\""],
                vec!["Lee", "multi\nline"],
            ]
        );
    }

    #[test]
    fn malformed_rows_report_line_numbers() {
        assert_eq!(
            parse_csv(b"a,b\n1,2,3\n"),
            Err(CsvError::FieldCount { line: 2, expected: 2, found: 3 })
        );
        assert_eq!(parse_csv(b"a\n\"oops\n"), Err(CsvError::UnterminatedQuote { line: 2 }));
        assert_eq!(parse_csv(b"a\nab\"c\n"), Err(CsvError::UnexpectedQuote { line: 2 }));
    }

    #[test]
    fn last_row_without_newline_and_bom() {
        let rows = parse_csv(b"\xEF\xBB\xBFx,y\n1,").unwrap();
        assert_eq!(rows, vec![vec!["x", "y"], vec!["1", ""]]);
    }
}
```

Splitting only at ASCII bytes (`,`, `"`, `\r`, `\n`) never cuts a multi-byte UTF-8 character, because UTF-8 continuation bytes are always ≥ `0x80`.

### Q2. `Vec<Vec<String>>` is fine for tests, but what should the Wasm-facing API return for 3M rows?

Not millions of strings. Parse straight into **typed columns**: numeric columns into `Vec<f64>`/`Vec<f32>`, categorical columns into dictionary codes (`Vec<u32>` + a small `Vec<String>` dictionary), and keep rare free-text columns as one byte buffer + offsets (`Vec<u32>` start positions). Return the schema plus column handles; the grid asks for pages (file 06). This avoids ~3M × columns heap allocations and string conversions.

### Q3. Strict vs lenient parsing: how should malformed rows be handled in a product?

Options:

- **Strict**: fail the import with the first error and line number (good for financial/clinical data where silent drops are dangerous).
- **Lenient**: skip or quarantine bad rows, collect `(line, reason)` up to a limit (e.g. 1,000), and show a summary: "12 rows skipped — download report".
- **Repair**: pad/truncate fields to the expected count (only with explicit user consent).

Senior answer: make it a parser option, default strict for regulated domains, and always surface counts — never drop rows silently.

### Q4. Build an inverted index for log search. ⭐ Frequently asked

Map each token to a sorted list of line ids (a posting list). A multi-term AND query intersects lists.

```rust
use std::collections::HashMap;

pub struct LogIndex {
    postings: HashMap<String, Vec<u32>>,
}

impl LogIndex {
    pub fn build(lines: &[&str]) -> Self {
        let mut postings: HashMap<String, Vec<u32>> = HashMap::new();
        for (id, line) in lines.iter().enumerate() {
            for t in tokens(line) {
                let list = postings.entry(t).or_default();
                if list.last() != Some(&(id as u32)) {
                    list.push(id as u32); // ids are appended in order, so lists stay sorted
                }
            }
        }
        LogIndex { postings }
    }

    pub fn search_all(&self, query: &str) -> Vec<u32> {
        let mut lists: Vec<&Vec<u32>> = Vec::new();
        for t in tokens(query) {
            match self.postings.get(&t) {
                Some(l) => lists.push(l),
                None => return Vec::new(), // a missing term means no line matches all terms
            }
        }
        lists.sort_by_key(|l| l.len()); // start with the rarest term
        let Some((first, rest)) = lists.split_first() else { return Vec::new() };
        let mut acc: Vec<u32> = (*first).clone();
        for l in rest {
            acc.retain(|id| l.binary_search(id).is_ok());
        }
        acc
    }
}

fn tokens(line: &str) -> impl Iterator<Item = String> + '_ {
    line.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
}
```

Return matching line ids as `Uint32Array`; the UI renders only the visible matches (virtualized list), fetching their text by id.

### Q5. How do you implement prefix search (typeahead) over a vocabulary?

Keep a **sorted** vocabulary and binary-search the range of terms starting with the prefix.

```rust
pub fn prefix_range<'a>(sorted_terms: &'a [String], prefix: &str) -> &'a [String] {
    let start = sorted_terms.partition_point(|t| t.as_str() < prefix);
    let len = sorted_terms[start..]
        .iter()
        .take_while(|t| t.starts_with(prefix))
        .count();
    &sorted_terms[start..start + len]
}
```

O(log n + k). For very large vocabularies, an FST (`fst` crate) compresses the term set and supports prefix/fuzzy queries, at the cost of bundle size and build complexity. For a few thousand terms, do it in JS — it is already fast enough.

### Q6. Debugging: the CSV import shows `Ã©` instead of `é`. What happened?

Encoding mismatch: the file is UTF-8 but was decoded as Latin-1/Windows-1252 (or the reverse — a Windows-1252 file decoded as UTF-8 shows `�`). Fixes: detect a BOM; let the user choose the encoding; decode non-UTF-8 files with `new TextDecoder("windows-1252")` in JS before handing UTF-8 bytes to Wasm; in Rust, `String::from_utf8` failing is a signal to ask, not to guess silently.

### Q7. When should you use the `regex` crate in a Wasm bundle, and what does it cost?

The `regex` crate is excellent (linear-time matching, no catastrophic backtracking), but it pulls in Unicode tables and multiple engines, which can add hundreds of KB to the `.wasm`. Options:

- Use JS `RegExp` in the UI layer if the pattern runs over a small result set.
- Use `regex` with `default-features = false` and only needed features (e.g. `std`, `perf`) to drop Unicode tables if you only need ASCII.
- Use `regex-lite` for a much smaller footprint with fewer optimizations.
- Use plain byte search (`memchr`/`memmem`) for fixed substrings.

```toml
[dependencies]
regex = { version = "1", default-features = false, features = ["std", "perf"] }
```

Measure with `twiggy top` and compare `.wasm` size before/after (file 08).

---

## Senior

### Q1. Users upload 500 MB CSVs and the tab crashes. Redesign the import.

1. **Stream**: read the file with `file.stream()` and feed chunks to the parser; never hold the whole text and the parsed result simultaneously.
2. **Chunk-boundary safety**: a chunk may end mid-field or mid-quote; the state machine must persist its `state`, partial `field` and `row` between `push_chunk(bytes)` calls and only finalise at `finish()`.
3. **Typed columns**: parse numbers directly into column buffers; dictionary-encode categories.
4. **Worker**: run in a worker; report progress (bytes processed / file size); allow cancellation between chunks.
5. **Limits**: max rows/columns/field length with a clear error; check `memory.buffer.byteLength` growth.
6. **Verify**: peak memory and throughput on a low-end profile; differential test against a reference parser on fixtures split at every possible boundary.

```ts
const reader = file.stream().getReader();
const parser = new StreamingCsv(); // Rust struct holding parse state
for (;;) {
  const { value, done } = await reader.read();
  if (done) break;
  parser.push_chunk(value); // &[u8]: copied into Wasm per chunk
  postMessage({ type: "progress", bytes: parser.bytes_seen() });
}
const summary = parser.finish();
```

### Q2. Is Wasm actually faster than JS for CSV parsing? ⭐ Frequently asked

Often, but not always, and not by as much as people expect. Modern JS engines are fast at byte loops over `Uint8Array`. Wasm tends to win when: input stays as bytes end-to-end, output is typed columns (not JS objects), numbers are parsed with an efficient parser, and SIMD is used to scan for delimiters. Wasm tends to lose (or tie) when: each field becomes a JS string anyway, or the file is small (startup and instantiation dominate). The honest answer: build a parity-tested JS baseline, benchmark both on realistic files, and decide.

### Q3. Design a log search for 1M lines that feels instant while typing.

- Build the inverted index once in a worker after load (report progress).
- Typeahead: prefix-range over the sorted vocabulary → candidate terms.
- Query: intersect postings (rarest first); cap results (e.g. first 10k ids) and report total count separately.
- Debounce keystrokes (~100–150 ms) and use the "latest request wins" ticket.
- UI: virtualized result list; fetch line text in pages by id from the worker.
- Memory estimate: postings ≈ total token occurrences × 4 bytes (e.g. 1M lines × ~15 unique tokens ≈ 60 MB). Mitigate with delta + varint encoding of posting lists or by indexing only selected fields.
- Highlighting: do it in JS on the ~50 visible lines.

### Q4. What are failure modes in text processing across the boundary?

- Offsets mismatch: Rust returns **byte** offsets; JS slices by **UTF-16** index → highlights land in the wrong place for non-ASCII text. Return char-agnostic results (line ids) or convert offsets explicitly.
- Normalisation: `é` can be one code point or `e` + combining accent; search misses unless both sides normalise (`str.normalize("NFC")` in JS; the `unicode-normalization` crate in Rust adds size).
- Case folding: `to_ascii_lowercase` ignores non-ASCII; full Unicode case folding is complex.
- Huge single lines (minified JSON in logs) blow up tokens; cap token length.
- Untrusted input: regex patterns from users must not cause catastrophic backtracking (`regex` crate is safe; JS `RegExp` is backtracking — guard input length or run it in a worker with a timeout).

### Q5. How would you convert Rust byte offsets to JS string indices for highlighting?

Count UTF-16 code units for the bytes before the offset. For one line it is cheap to do in Rust:

```rust
/// Convert a UTF-8 byte offset (on a char boundary) into a UTF-16 code-unit index.
pub fn utf16_index(s: &str, byte_offset: usize) -> Option<usize> {
    if !s.is_char_boundary(byte_offset) {
        return None;
    }
    Some(s[..byte_offset].chars().map(char::len_utf16).sum())
}
```

Do this only for the visible lines' matches, not for millions of hits.

### Q6. How do you parse numbers fast and correctly in Rust?

`str::parse::<f64>()` is correct (round-trips) and quite fast in modern Rust. Pitfalls: locale formats (`1.234,56` in many European locales), thousands separators, currency symbols, percentages, empty strings, `NaN`/`inf` literals you may not want to accept. Parse from `&[u8]` with `std::str::from_utf8` on the field (ASCII digits are cheap to validate), apply a declared column format, and count failures instead of silently producing `NaN`. Validate against JS `Number()` with differential tests — note `Number("")` is `0` in JS, while Rust's parse of `""` is an error; decide which semantics you want.

---

## Architect

### Q1. Build vs buy for CSV/Excel import: custom Rust parser, a JS library, or a backend service?

- **JS library (e.g. Papa Parse)**: mature, streaming, worker support; good default for most apps.
- **Custom Rust/Wasm**: when parsing must produce typed columns directly into a Wasm index, needs strict domain validation at high throughput, or must share code with a backend validator.
- **Backend**: when files are huge, need virus scanning, audit trails or server-side storage anyway.

Decide by file size distribution, validation complexity, privacy requirements and team skills. Excel (`.xlsx`) is a zip of XML — supporting it in Wasm pulls in zip + XML parsing (bundle size); often better server-side or via a lazy-loaded library.

### Q2. Define an org-wide import standard.

- Limits: max file size, rows, columns, field length — enforced before parsing and during streaming.
- Encoding policy: UTF-8 default, BOM detection, explicit user choice for legacy encodings.
- Error policy: strict vs lenient per domain; error report format (line, column, reason).
- Privacy: files processed locally stay local; no raw content in logs or error trackers.
- Shared parser package with conformance fixtures (RFC 4180 cases, CRLF, BOM, quotes, malformed rows).

### Q3. Client-side search index vs search service (e.g. a hosted search engine)?

Client-side Wasm index: instant, offline, private, but bounded by device memory and rebuilt per session. Search service: scales, shared, ranking/relevance features, permissions, but network latency and infrastructure cost. Typical split: server search for corpus-wide queries; Wasm index for "search within the loaded working set" (logs of one incident, one patient's records in a demo with synthetic data).

### Q4. How do you govern regex and text-processing dependencies across Wasm modules?

Bundle-size review for crates with large Unicode tables (`regex`, `unicode-segmentation`, `unicode-normalization`); prefer feature-trimmed builds or `regex-lite`; push locale-aware work (collation, case mapping, segmentation via `Intl.Segmenter`) to the browser's built-in `Intl` APIs where possible. Track `.wasm` size per module in CI with a budget.

### Q5. Plan a migration from a JS CSV parser to Wasm without breaking customers.

Shadow mode: run both parsers on real imports (locally, in development/canary), compare row counts, field values and errors; log only aggregate mismatch counts (no content). Fix semantic differences (empty strings, trailing delimiters, blank lines) by deciding a spec, not by copying quirks blindly. Roll out by flag; keep the JS parser as fallback for one release cycle.

### Q6. What security considerations apply to parsing untrusted files in the browser?

Wasm memory safety prevents classic buffer overflows from escaping the sandbox, but you still face: resource exhaustion (huge fields, billions of columns, zip bombs in xlsx), algorithmic complexity attacks (pathological regexes, hash flooding — Rust's default `HashMap` hasher is DoS-resistant), CSV/formula injection when exporting back to spreadsheets (`=`, `+`, `-`, `@` prefixes), and XSS if parsed text is inserted as HTML. Enforce limits, escape on output, and render text as text.

---

## Production scenarios

### P1. Import of a customer file fails with "unexpected quote"

**Situation:** A key customer's daily CSV upload started failing after their system upgrade; support escalates.

**First 15 minutes:** Ask for a redacted or synthetic reproduction of the failing line (never request real sensitive data in tickets); check parser error line number; inspect raw bytes around it.

**Root-cause candidates:** Unescaped quotes inside unquoted fields (`5" screen`); smart quotes; a different delimiter (`;`) from a locale change.

**Fix and prevention:** Offer lenient mode with a report; delimiter sniffing with user confirmation; add the pattern to conformance fixtures; communicate the expected format to the customer.

**What interviewers listen for:** Customer-safe data handling, quick workaround, and turning the case into a regression fixture.

### P2. Import freezes the browser on large files

**Situation:** Users importing files above a certain size report "Page unresponsive" dialogs.

**First 15 minutes:** Check whether parsing runs on the main thread; check if the whole file is read via `file.text()`; measure peak memory.

**Root-cause candidates:** Main-thread parsing; whole-file string conversion; `Vec<Vec<String>>` output.

**Fix and prevention:** Streaming parser in a worker with progress/cancel; typed columns; file-size limits with clear messaging; performance test with large synthetic files.

**What interviewers listen for:** Streaming + worker + typed output as the standard pattern.

### P3. Search highlights are offset for non-English text

**Situation:** In search results, highlights are shifted by a few characters for lines with accented characters or emoji.

**First 15 minutes:** Check whether Rust returns byte offsets used directly as JS string indices.

**Root-cause candidates:** UTF-8 byte offsets vs UTF-16 indices.

**Fix and prevention:** Convert offsets for visible lines (`utf16_index`) or compute highlights in JS; tests with `é`, `中`, `😀`.

**What interviewers listen for:** Immediate encoding diagnosis and a targeted conversion strategy.

### P4. Bundle size jumped after adding a search feature

**Situation:** Lighthouse and the bundle-size check flag a large increase in the `.wasm` after a PR adding regex search.

**First 15 minutes:** Run `twiggy top` on before/after builds; check new dependencies and enabled features.

**Root-cause candidates:** `regex` with full Unicode tables; `serde_json` added for config; debug info not stripped.

**Fix and prevention:** Trim features or use `regex-lite`/`memchr`; JS `RegExp` for small result sets; lazy-load the search module; keep the CI size budget blocking.

**What interviewers listen for:** Measuring before arguing, and knowing size levers (features, lazy loading).

### P5. Parity mismatch between JS and Wasm number parsing after a Rust upgrade

**Situation:** Shadow-mode telemetry shows a new class of mismatches in parsed numeric columns right after a toolchain upgrade.

**First 15 minutes:** Get the mismatch examples (synthetic or redacted); compare JS `Number()` and Rust `parse::<f64>()` outputs; check whether a dependency (e.g. a fast-float crate) changed version.

**Root-cause candidates:** Edge cases like `"1e400"`, `"-0"`, `"  1"`, `"0x10"`, `"Infinity"`; a dependency behaviour change; differing whitespace handling.

**Fix and prevention:** Define the accepted number grammar explicitly; validate before parsing; pin dependency versions; add the cases to shared fixtures; run differential tests in CI on every toolchain bump.

**What interviewers listen for:** Explicit grammar/spec ownership and treating toolchain upgrades as change-managed events.

---

## Practice exercises

1. **Lenient mode.** Change `parse_csv` to accept a `max_errors` option and return `(rows, errors: Vec<(usize, CsvError)>)` instead of failing on the first malformed row.
   *Outline:* on a field-count mismatch, record the error and discard the row instead of returning; for quote errors, skip to the next newline (outside quotes) and reset state; stop collecting after `max_errors` but keep counting.

2. **Streaming parser.** Turn the parser into a struct with `push_chunk(&[u8])` and `finish()`.
   *Outline:* move `state`, `field`, `row`, `line`, `row_line`, `expected` and a `pending_cr: bool` into the struct; handle a `\r` at the end of one chunk followed by `\n` at the start of the next; test by splitting a fixture at every byte position and asserting identical output to the one-shot parser.

3. **Search with highlights.** Extend `LogIndex` to return, for a given line id and query, the UTF-16 ranges to highlight.
   *Outline:* re-tokenize that line tracking byte offsets (`char_indices`), match tokens case-insensitively, convert start/end with `utf16_index`, return a flat `Vec<u32>` of `[start, end, ...]`.

## Further reading

- [RFC 4180: Common Format and MIME Type for CSV Files](https://www.rfc-editor.org/rfc/rfc4180)
- [MDN: TextEncoder.encodeInto()](https://developer.mozilla.org/en-US/docs/Web/API/TextEncoder/encodeInto)
- [MDN: TextDecoder](https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder)
- [MDN: String length and UTF-16](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/length)
- [wasm-bindgen guide — `str` and `String`](https://rustwasm.github.io/docs/wasm-bindgen/reference/types/str.html)
- [The Rust book — Strings](https://doc.rust-lang.org/book/ch08-02-strings.html)
- [regex crate docs (crate features)](https://docs.rs/regex/latest/regex/#crate-features)
- Repository: [clinical-ops demo](../../demos/clinical-ops/README.md), [Rust to Wasm guide](../02-rust-to-wasm.md)

[← Back to the question bank index](README.md)
