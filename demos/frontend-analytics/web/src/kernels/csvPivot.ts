/** E-commerce/BI reference kernels mirroring `rust/src/csv_pivot.rs`. */

export const DIMENSIONS = ["region", "category", "channel", "month"] as const;
export const MEASURES = ["revenue", "units"] as const;
export const MAX_REPORTED_ERRORS = 100;

export type Dimension = (typeof DIMENSIONS)[number];
export type Measure = (typeof MEASURES)[number];

export interface CsvParse {
  header: string[];
  rows: Array<{ line: number; fields: string[] }>;
  errors: string[];
  errorCount: number;
}

export interface Pivot {
  rowKeys: string[];
  colKeys: string[];
  /** Row-major `rowKeys.length × colKeys.length` values. */
  values: Float64Array;
}

/** RFC 4180-style parser that reports and skips malformed records. */
export function parseCsv(text: string): CsvParse {
  const result: CsvParse = { header: [], rows: [], errors: [], errorCount: 0 };
  const report = (line: number, message: string) => {
    result.errorCount += 1;
    if (result.errors.length < MAX_REPORTED_ERRORS) {
      result.errors.push(`line ${line}: ${message}`);
    }
  };
  const finishRecord = (fields: string[], error: string | undefined, line: number) => {
    if (fields.length === 1 && fields[0] === "" && error === undefined) {
      return;
    }
    if (result.header.length === 0) {
      result.header = fields;
      return;
    }
    if (error !== undefined) {
      report(line, error);
    } else if (fields.length !== result.header.length) {
      report(line, `expected ${result.header.length} fields, found ${fields.length}`);
    } else {
      result.rows.push({ line, fields });
    }
  };

  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let afterQuote = false;
  let recordError: string | undefined;
  let line = 1;
  let recordLine = 1;

  for (let index = 0; index < text.length; index += 1) {
    const c = text[index];
    if (inQuotes) {
      if (c === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        if (c === "\n") {
          line += 1;
        }
        field += c;
      }
      continue;
    }

    if (c === '"' && field === "" && !afterQuote) {
      inQuotes = true;
    } else if (c === '"') {
      recordError ??= "unexpected quote inside an unquoted field";
      field += c;
    } else if (c === ",") {
      record.push(field);
      field = "";
      afterQuote = false;
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      record.push(field);
      field = "";
      finishRecord(record, recordError, recordLine);
      record = [];
      recordError = undefined;
      afterQuote = false;
      line += 1;
      recordLine = line;
    } else {
      if (afterQuote) {
        recordError ??= "unexpected character after closing quote";
      }
      field += c;
    }
  }

  if (inQuotes) {
    report(recordLine, "unterminated quoted field");
  } else if (field !== "" || record.length > 0 || afterQuote) {
    record.push(field);
    finishRecord(record, recordError, recordLine);
  }
  return result;
}

const STRICT_DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/;
const MONTH_PREFIX = /^[0-9]{4}-[0-9]{2}/;

/** Mirrors Rust's `has_month_prefix`: an ASCII `YYYY-MM` prefix. */
export function hasMonthPrefix(date: string): boolean {
  return MONTH_PREFIX.test(date);
}

/** Mirrors Rust's `is_strict_decimal`; `Number()` alone would accept "", " 1", "0x10", "1e3". */
export function isStrictDecimal(value: string): boolean {
  return STRICT_DECIMAL.test(value);
}

/** Ordinal comparison that matches Rust's `String` ordering for ASCII/BMP keys. */
function compareKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export class SalesData {
  readonly errors: string[];
  errorCount: number;
  private readonly dictionaries: string[][] = [[], [], [], []];
  private readonly codes: number[][] = [[], [], [], []];
  private readonly measures: number[][] = [[], []];

  /** Prefer `SalesData.fromCsv`; the constructor only seeds parse diagnostics. */
  constructor(errors: string[], errorCount: number) {
    this.errors = errors;
    this.errorCount = errorCount;
  }

  static fromCsv(text: string): SalesData {
    const parsed = parseCsv(text);
    const column = (name: string) => {
      const index = parsed.header.indexOf(name);
      if (index === -1) {
        throw new Error(`missing required column "${name}"`);
      }
      return index;
    };
    const dateIndex = column("date");
    const dimIndexes = [column("region"), column("category"), column("channel")];
    const measureIndexes = [column("revenue"), column("units")];

    const data = new SalesData([...parsed.errors], parsed.errorCount);
    const lookups = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];

    for (const { line, fields } of parsed.rows) {
      const date = fields[dateIndex];
      const validDate = hasMonthPrefix(date);
      const measuresValid = measureIndexes.every((index) => isStrictDecimal(fields[index]));
      if (!validDate || !measuresValid) {
        data.errorCount += 1;
        if (data.errors.length < MAX_REPORTED_ERRORS) {
          data.errors.push(`line ${line}: invalid date or numeric value`);
        }
        continue;
      }

      const values = [fields[dimIndexes[0]], fields[dimIndexes[1]], fields[dimIndexes[2]], date.slice(0, 7)];
      values.forEach((value, dimension) => {
        let code = lookups[dimension].get(value);
        if (code === undefined) {
          code = data.dictionaries[dimension].length;
          data.dictionaries[dimension].push(value);
          lookups[dimension].set(value, code);
        }
        data.codes[dimension].push(code);
      });
      measureIndexes.forEach((index, measure) => {
        data.measures[measure].push(Number(fields[index]));
      });
    }
    return data;
  }

  get rowCount(): number {
    return this.measures[0].length;
  }

  pivot(rowDimension: string, colDimension: string, measure: string): Pivot {
    const rowDim = dimensionIndex(rowDimension);
    const colDim = dimensionIndex(colDimension);
    const measureIndex = (MEASURES as readonly string[]).indexOf(measure);
    if (measureIndex === -1) {
      throw new Error(`unknown measure "${measure}"`);
    }

    const rows = sortedDictionary(this.dictionaries[rowDim]);
    const cols = sortedDictionary(this.dictionaries[colDim]);
    const values = new Float64Array(rows.keys.length * cols.keys.length);
    const measureValues = this.measures[measureIndex];
    for (let row = 0; row < this.rowCount; row += 1) {
      const r = rows.rank[this.codes[rowDim][row]];
      const c = cols.rank[this.codes[colDim][row]];
      values[r * cols.keys.length + c] += measureValues[row];
    }
    return { rowKeys: rows.keys, colKeys: cols.keys, values };
  }
}

function dimensionIndex(name: string): number {
  const index = (DIMENSIONS as readonly string[]).indexOf(name);
  if (index === -1) {
    throw new Error(`unknown dimension "${name}"`);
  }
  return index;
}

function sortedDictionary(dictionary: string[]): { keys: string[]; rank: number[] } {
  const order = dictionary.map((_, code) => code).sort((a, b) => compareKeys(dictionary[a], dictionary[b]));
  const rank = new Array<number>(dictionary.length);
  order.forEach((code, position) => {
    rank[code] = position;
  });
  return { keys: order.map((code) => dictionary[code]), rank };
}
