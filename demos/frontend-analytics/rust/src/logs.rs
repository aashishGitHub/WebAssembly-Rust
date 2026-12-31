//! Log-search kernels: an ASCII tokenizer and an inverted index with AND + prefix queries.
//!
//! Indexing once and answering each keystroke from posting lists is the pattern that makes
//! search-as-you-type over hundreds of thousands of lines feel instant.

use std::collections::BTreeMap;

pub const MIN_TOKEN_LENGTH: usize = 2;

/// Lowercases ASCII letters and splits on anything that is not `[a-z0-9_]`.
/// Non-ASCII characters are separators, which keeps the JS and Rust tokenizers identical.
pub fn tokenize(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    for c in text.chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            current.push(c.to_ascii_lowercase());
        } else if !current.is_empty() {
            push_token(&mut tokens, std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        push_token(&mut tokens, current);
    }
    tokens
}

fn push_token(tokens: &mut Vec<String>, token: String) {
    if token.len() >= MIN_TOKEN_LENGTH {
        tokens.push(token);
    }
}

fn is_token_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// Splits a `stem*` term: the trailing token fragment is a prefix (any length), and anything
/// before it is tokenized as exact terms. `latency_ms=9*` → exact `latency_ms`, prefix `9`.
pub fn split_prefix_term(stem: &str) -> (Vec<String>, String) {
    let split_at = stem
        .char_indices()
        .rev()
        .find(|(_, c)| !is_token_char(*c))
        .map_or(0, |(index, c)| index + c.len_utf8());
    (tokenize(&stem[..split_at]), stem[split_at..].to_ascii_lowercase())
}

pub struct LogIndex {
    line_count: usize,
    postings: BTreeMap<String, Vec<u32>>,
}

impl LogIndex {
    pub fn new(text: &str) -> LogIndex {
        let mut postings: BTreeMap<String, Vec<u32>> = BTreeMap::new();
        let mut line_count = 0;
        for (line_id, line) in text.split('\n').enumerate() {
            line_count += 1;
            let line = line.strip_suffix('\r').unwrap_or(line);
            for token in tokenize(line) {
                let list = postings.entry(token).or_default();
                // Lines are visited in order, so checking the last id deduplicates per line.
                if list.last() != Some(&(line_id as u32)) {
                    list.push(line_id as u32);
                }
            }
        }
        LogIndex { line_count, postings }
    }

    pub fn line_count(&self) -> usize {
        self.line_count
    }

    pub fn token_count(&self) -> usize {
        self.postings.len()
    }

    /// Returns `[total_matches, id_0, id_1, ...]` with at most `limit` ids.
    /// Terms are ANDed; a trailing `*` makes a term a prefix match.
    pub fn search(&self, query: &str, limit: usize) -> Vec<u32> {
        let mut lists: Vec<Vec<u32>> = Vec::new();
        for term in query.split_whitespace() {
            if let Some(stem) = term.strip_suffix('*') {
                let (exact, fragment) = split_prefix_term(stem);
                for token in exact {
                    match self.postings.get(&token) {
                        Some(list) => lists.push(list.clone()),
                        None => return vec![0],
                    }
                }
                if !fragment.is_empty() {
                    lists.push(self.prefix_union(&fragment));
                }
            } else {
                let tokens = tokenize(term);
                if tokens.is_empty() {
                    continue;
                }
                for token in tokens {
                    match self.postings.get(&token) {
                        Some(list) => lists.push(list.clone()),
                        None => return vec![0],
                    }
                }
            }
        }

        let matches: Vec<u32> = if lists.is_empty() {
            (0..self.line_count as u32).collect()
        } else {
            intersect_all(lists)
        };
        let mut result = Vec::with_capacity(limit.min(matches.len()) + 1);
        result.push(matches.len() as u32);
        result.extend(matches.iter().take(limit));
        result
    }

    fn prefix_union(&self, prefix: &str) -> Vec<u32> {
        let mut union: Vec<u32> = self
            .postings
            .range(prefix.to_string()..)
            .take_while(|(token, _)| token.starts_with(prefix))
            .flat_map(|(_, list)| list.iter().copied())
            .collect();
        union.sort_unstable();
        union.dedup();
        union
    }
}

/// Intersects sorted posting lists, starting from the shortest to minimise work.
pub fn intersect_all(mut lists: Vec<Vec<u32>>) -> Vec<u32> {
    lists.sort_by_key(Vec::len);
    let mut result = lists.remove(0);
    for list in &lists {
        let mut kept = Vec::with_capacity(result.len());
        let (mut i, mut j) = (0, 0);
        while i < result.len() && j < list.len() {
            if result[i] == list[j] {
                kept.push(result[i]);
                i += 1;
                j += 1;
            } else if result[i] < list[j] {
                i += 1;
            } else {
                j += 1;
            }
        }
        result = kept;
        if result.is_empty() {
            break;
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOGS: &str = "INFO service=checkout latency_ms=120 msg=payment authorized\n\
                        ERROR service=checkout latency_ms=950 msg=payment declined\r\n\
                        WARN service=search latency_ms=410 msg=slow query\n\
                        ERROR service=search latency_ms=1200 msg=timeout";

    #[test]
    fn tokenizes_ascii_and_treats_unicode_as_separator() {
        assert_eq!(tokenize("Payment-ÄPI x latency_ms=12"), vec!["payment", "pi", "latency_ms", "12"]);
    }

    #[test]
    fn answers_and_queries_and_prefixes() {
        let index = LogIndex::new(LOGS);
        assert_eq!(index.line_count(), 4);
        assert_eq!(index.search("error checkout", 10), vec![1, 1]);
        assert_eq!(index.search("ERROR", 1), vec![2, 1]);
        assert_eq!(index.search("pay*", 10), vec![2, 0, 1]);
        assert_eq!(index.search("service=search time*", 10), vec![1, 3]);
        assert_eq!(index.search("latency_ms=9*", 10), vec![1, 1]);
        assert_eq!(index.search("missing", 10), vec![0]);
        assert_eq!(index.search("", 2), vec![4, 0, 1]);
    }

    #[test]
    fn splits_prefix_terms_into_exact_tokens_and_a_fragment() {
        assert_eq!(split_prefix_term("latency_ms=9"), (vec!["latency_ms".to_string()], "9".to_string()));
        assert_eq!(split_prefix_term("PAY"), (vec![], "pay".to_string()));
        assert_eq!(split_prefix_term("status="), (vec!["status".to_string()], String::new()));
    }

    #[test]
    fn intersects_sorted_lists() {
        assert_eq!(intersect_all(vec![vec![1, 3, 5, 7], vec![3, 4, 5], vec![0, 5, 9]]), vec![5]);
    }
}
