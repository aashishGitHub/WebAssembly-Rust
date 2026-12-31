/** Log-search reference kernels mirroring `rust/src/logs.rs`. */

export const MIN_TOKEN_LENGTH = 2;

function isTokenCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  );
}

/**
 * ASCII-only tokenizer. `toLowerCase()` is deliberately avoided: it is locale/Unicode aware
 * (for example "İ" lowercases to "i̇"), which would make JS and Rust tokens diverge.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (isTokenCode(code)) {
      current += String.fromCharCode(code >= 65 && code <= 90 ? code + 32 : code);
    } else if (current !== "") {
      if (current.length >= MIN_TOKEN_LENGTH) {
        tokens.push(current);
      }
      current = "";
    }
  }
  if (current.length >= MIN_TOKEN_LENGTH) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Splits a `stem*` term into exact tokens plus a trailing prefix fragment (any length).
 * `latency_ms=9*` → exact ["latency_ms"], prefix "9". Mirrors Rust's `split_prefix_term`.
 */
export function splitPrefixTerm(stem: string): { exact: string[]; prefix: string } {
  let splitAt = stem.length;
  while (splitAt > 0 && isTokenCode(stem.charCodeAt(splitAt - 1))) {
    splitAt -= 1;
  }
  // The fragment is ASCII-only, so toLowerCase cannot introduce non-ASCII characters here.
  return { exact: tokenize(stem.slice(0, splitAt)), prefix: stem.slice(splitAt).toLowerCase() };
}

export function intersectAll(lists: number[][]): number[] {
  const ordered = [...lists].sort((a, b) => a.length - b.length);
  let result = ordered[0];
  for (const list of ordered.slice(1)) {
    const kept: number[] = [];
    let i = 0;
    let j = 0;
    while (i < result.length && j < list.length) {
      if (result[i] === list[j]) {
        kept.push(result[i]);
        i += 1;
        j += 1;
      } else if (result[i] < list[j]) {
        i += 1;
      } else {
        j += 1;
      }
    }
    result = kept;
    if (result.length === 0) {
      break;
    }
  }
  return result;
}

export class LogIndex {
  readonly lineCount: number;
  private readonly postings = new Map<string, number[]>();
  private readonly sortedTokens: string[];

  constructor(text: string) {
    const lines = text.split("\n");
    this.lineCount = lines.length;
    lines.forEach((rawLine, lineId) => {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      for (const token of tokenize(line)) {
        let list = this.postings.get(token);
        if (!list) {
          list = [];
          this.postings.set(token, list);
        }
        if (list[list.length - 1] !== lineId) {
          list.push(lineId);
        }
      }
    });
    // A sorted token array plays the role of Rust's BTreeMap range scan for prefixes.
    this.sortedTokens = [...this.postings.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  get tokenCount(): number {
    return this.postings.size;
  }

  /** Returns `[total, ...ids]` with at most `limit` ids. */
  search(query: string, limit: number): Uint32Array {
    const lists: number[][] = [];
    for (const term of query.split(/\s+/).filter(Boolean)) {
      if (term.endsWith("*")) {
        const { exact, prefix } = splitPrefixTerm(term.slice(0, -1));
        for (const token of exact) {
          const list = this.postings.get(token);
          if (!list) {
            return Uint32Array.of(0);
          }
          lists.push(list);
        }
        if (prefix !== "") {
          lists.push(this.prefixUnion(prefix));
        }
      } else {
        for (const token of tokenize(term)) {
          const list = this.postings.get(token);
          if (!list) {
            return Uint32Array.of(0);
          }
          lists.push(list);
        }
      }
    }

    const matches =
      lists.length === 0 ? Array.from({ length: this.lineCount }, (_, index) => index) : intersectAll(lists);
    const ids = matches.slice(0, limit);
    const result = new Uint32Array(ids.length + 1);
    result[0] = matches.length;
    result.set(ids, 1);
    return result;
  }

  private prefixUnion(prefix: string): number[] {
    let low = 0;
    let high = this.sortedTokens.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.sortedTokens[middle] < prefix) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const union = new Set<number>();
    for (let index = low; index < this.sortedTokens.length && this.sortedTokens[index].startsWith(prefix); index += 1) {
      for (const id of this.postings.get(this.sortedTokens[index]) ?? []) {
        union.add(id);
      }
    }
    return [...union].sort((a, b) => a - b);
  }
}
