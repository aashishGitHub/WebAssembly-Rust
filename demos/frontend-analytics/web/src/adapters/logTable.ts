/** TanStack Table + Virtual adapters for log search results. */
import type { ColumnDef } from "@tanstack/react-table";
import { splitPrefixTerm, tokenize } from "../kernels/logs.ts";

export interface LogRow {
  id: number;
  timestamp: string;
  level: string;
  service: string;
  message: string;
}

const LINE_PATTERN = /^(\S+)\s+(\S+)\s+(.*)$/;
const SERVICE_PATTERN = /\bservice=(\S+)/;

/** Splits a structured log line into display columns; unknown shapes keep the raw text. */
export function parseLogLine(id: number, line: string): LogRow {
  const match = LINE_PATTERN.exec(line);
  if (!match) {
    return { id, timestamp: "", level: "", service: "", message: line };
  }
  const [, timestamp, level, rest] = match;
  return { id, timestamp, level, service: SERVICE_PATTERN.exec(rest)?.[1] ?? "", message: rest };
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * Splits text into segments for highlighting query terms. Matching uses the same tokenizer as
 * the index, so highlights agree with what was actually matched (including `prefix*` terms).
 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const exact = new Set<string>();
  const prefixes: string[] = [];
  for (const term of query.split(/\s+/).filter(Boolean)) {
    if (term.endsWith("*")) {
      const { exact: exactTokens, prefix } = splitPrefixTerm(term.slice(0, -1));
      exactTokens.forEach((token) => exact.add(token));
      if (prefix !== "") {
        prefixes.push(prefix);
      }
    } else {
      tokenize(term).forEach((token) => exact.add(token));
    }
  }
  if (exact.size === 0 && prefixes.length === 0) {
    return [{ text, match: false }];
  }

  const segments: HighlightSegment[] = [];
  const pattern = /[A-Za-z0-9_]+/g;
  let last = 0;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    const token = found[0].toLowerCase();
    const matched = exact.has(token) || prefixes.some((prefix) => token.startsWith(prefix));
    if (!matched) {
      continue;
    }
    if (found.index > last) {
      segments.push({ text: text.slice(last, found.index), match: false });
    }
    segments.push({ text: found[0], match: true });
    last = found.index + found[0].length;
  }
  if (last < text.length) {
    segments.push({ text: text.slice(last), match: false });
  }
  return segments;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const logColumns: ColumnDef<LogRow, any>[] = [
  { accessorKey: "timestamp", header: "Time", size: 210 },
  { accessorKey: "level", header: "Level", size: 70 },
  { accessorKey: "service", header: "Service", size: 110 },
  { accessorKey: "message", header: "Message", size: 640 },
];
