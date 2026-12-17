/**
 * Delimited text engine used by all CSV importers.
 *
 * The scan pass only looks at a bounded prefix of the file (preview, header,
 * units, decimal separators). The data pass streams line by line and parses
 * numbers straight from the character ranges, so multi-million sample files
 * do not allocate one string per cell.
 */

export type ColumnKind = 'time' | 'channel' | 'index' | 'other';

export interface UnitInfo {
  unit: string;
  scale: number;
  kind: 'time' | 'value' | 'unknown';
}

export interface CsvScan {
  delimiter: string;
  /** First rows of the file (raw cells), capped. */
  preview: string[][];
  /** Index of the header row in the file (0-based), or null if absent. */
  headerRow: number | null;
  /** Index of the units row, if one follows the header. */
  unitRow: number | null;
  /** Per-column decimal-comma flag derived from the data prefix. */
  decimalComma: boolean[];
  /** Per-column unit extracted from header/units row. */
  units: UnitInfo[];
  /** Per-column kind guess. */
  kinds: ColumnKind[];
  /** Number of columns in the widest preview row. */
  columns: number;
  /** Per-column: numeric values seen in the data prefix. */
  numeric: boolean[];
  /** Per-column: prefix values are all equal (metadata, not a signal). */
  constant: boolean[];
  /** Per-column: prefix values are strictly increasing. */
  monotonic: boolean[];
  /** True when the time column looks monotonically increasing. */
  timeMonotonic: boolean;
  /** Number of non-empty lines in the file. */
  lineCount: number;
}

export interface CsvSelection {
  timeColumn: number | null;
  channelColumns: number[];
  decimalComma?: boolean[];
  headerRow?: number | null;
  unitRow?: number | null;
  delimiter?: string;
}

const DELIMITERS = [',', ';', '\t', '|'];

/** Split a range of one line into field ranges [start, end) honouring quotes. */
export function splitRanges(
  line: string,
  delimiter: string,
  out: number[] = [],
  from = 0,
  to = line.length,
): number[] {
  out.length = 0;
  let start = from;
  let i = from;
  let quoted = false;
  for (; i < to; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"' && i === start) {
      quoted = true;
    } else if (c === delimiter) {
      out.push(start, i);
      start = i + 1;
    }
  }
  out.push(start, to);
  return out;
}

export function cellAt(line: string, range: number[], index: number): string {
  const s = range[index * 2];
  const e = range[index * 2 + 1];
  if (s === undefined || e === undefined) return '';
  let a = s;
  let b = e;
  while (a < b && (line[a] === ' ' || line[a] === '\t')) a++;
  while (b > a && (line[b - 1] === ' ' || line[b - 1] === '\t' || line[b - 1] === '\r')) b--;
  let str = line.slice(a, b);
  if (str.length >= 2 && str[0] === '"' && str[str.length - 1] === '"') {
    str = str.slice(1, -1).replace(/""/g, '"');
  }
  return str;
}

export function splitLine(line: string, delimiter: string): string[] {
  const ranges = splitRanges(line, delimiter);
  const out: string[] = [];
  for (let i = 0; i < ranges.length / 2; i++) out.push(cellAt(line, ranges, i));
  return out;
}

/** First lines of the text, trimmed of a UTF-8 BOM and empty trailing rows. */
export function sampleLines(text: string, max = 200): string[] {
  const out: string[] = [];
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let i = start;
  while (i < text.length && out.length < max) {
    let end = text.indexOf('\n', i);
    if (end < 0) end = text.length;
    let line = text.slice(i, end);
    if (line.endsWith('\r')) line = line.slice(0, -1);
    out.push(line);
    i = end + 1;
  }
  return out;
}

function countChar(line: string, ch: string): number {
  let n = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ch) n++;
  }
  return n;
}

/** Detect the field separator from a sample of lines. */
export function detectDelimiter(lines: string[]): string {
  const useful = lines.filter((l) => l.trim().length > 0).slice(0, 40);
  let best = ',';
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = useful
      .map((l) => {
        const raw = countChar(l, d);
        // A comma between digits is usually a decimal separator ("0,001"),
        // so it should not win over a consistent semicolon delimiter.
        if (d === ',') return raw - (l.match(/\d,\d/g)?.length ?? 0);
        return raw;
      })
      .filter((n) => n > 0);
    if (!counts.length) continue;
    const sorted = [...counts].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const consistency = counts.filter((n) => n === median).length / counts.length;
    const score = median * (0.5 + consistency);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  if (bestScore <= 0) return ' ';
  return best;
}

const NUM_RE = /^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?$/;
const NUM_PREFIX_RE = /^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?/;

/** Parse a numeric cell; returns null for non-numeric text. */
export function parseNumberStr(raw: string, decimalComma = false): number | null {
  let s = raw.trim();
  if (!s) return null;
  if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).trim();
  if (!s) return null;
  if (decimalComma) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
  } else if (!s.includes('.') && (s.match(/,/g) ?? []).length === 1) {
    s = s.replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(/,/g, '');
  }
  // Unit suffix such as "1.5V" or "10ms": keep the numeric prefix.
  if (!NUM_RE.test(s)) {
    const m = s.match(NUM_PREFIX_RE);
    if (!m) return null;
    s = m[0];
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Parse a number directly from a character range (no substring allocation). */
export function parseNumberRange(line: string, start: number, end: number, decimalComma = false): number | null {
  let a = start;
  let b = end;
  while (a < b && (line[a] === ' ' || line[a] === '\t')) a++;
  while (b > a && (line[b - 1] === ' ' || line[b - 1] === '\t' || line[b - 1] === '\r')) b--;
  if (a >= b) return null;
  if (line[a] === '"' && line[b - 1] === '"') {
    a++;
    b--;
  }
  let sign = 1;
  if (line[a] === '+') a++;
  else if (line[a] === '-') {
    sign = -1;
    a++;
  }
  let value = 0;
  let digits = 0;
  let frac = 0;
  let fracDiv = 1;
  let exp = 0;
  let expSign = 1;
  let seenDot = false;
  let seenExp = false;
  for (let i = a; i < b; i++) {
    const c = line.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      const d = c - 48;
      digits++;
      if (seenExp) exp = exp * 10 + d;
      else if (seenDot) {
        frac = frac * 10 + d;
        fracDiv *= 10;
      } else value = value * 10 + d;
    } else if ((c === 46 && !seenDot && !seenExp) || (c === 44 && decimalComma && !seenDot && !seenExp)) {
      seenDot = true;
    } else if ((c === 101 || c === 69) && digits > 0 && !seenExp) {
      seenExp = true;
    } else if ((c === 43 || c === 45) && seenExp && exp === 0) {
      expSign = c === 45 ? -1 : 1;
    } else if (c === 32 || c === 9) {
      continue;
    } else {
      break; // unit suffix
    }
  }
  if (digits === 0) return null;
  const result = sign * (value + frac / fracDiv) * 10 ** (seenExp ? expSign * exp : 0);
  return Number.isFinite(result) ? result : null;
}

/** Column kind from a header label. */
export function classifyHeader(label: string): ColumnKind {
  const s = label.toLowerCase().replace(/[()[\]{}_]/g, ' ').trim();
  if (!s) return 'other';
  if (/(^|\b)(time|second|seconds|sec|t)(\b|$)/.test(s) || /^x$/.test(s) || /\btime\b/.test(s)) return 'time';
  if (/(^|\b)(sample|index|point|record)(\b|$)/.test(s) || /^n(um)?$/.test(s)) return 'index';
  if (/(^|\b)(ch|chan|channel|c)\s*\d+/.test(s)) return 'channel';
  if (/(volt|amp|trace|wave|signal|data|y\d*)/.test(s)) return 'channel';
  return 'other';
}

const UNIT_TABLE: Array<[RegExp, string, number, 'time' | 'value']> = [
  [/^(s|sec|secs|second|seconds)$/i, 's', 1, 'time'],
  [/^(ms|msec|millisecond|milliseconds)$/i, 's', 1e-3, 'time'],
  [/^(us|µs|μs|microsecond|microseconds)$/i, 's', 1e-6, 'time'],
  [/^(ns|nanosecond|nanoseconds)$/i, 's', 1e-9, 'time'],
  [/^(ps|picosecond|picoseconds)$/i, 's', 1e-12, 'time'],
  [/^(v|volt|volts)$/i, 'V', 1, 'value'],
  [/^(mv|millivolt|millivolts)$/i, 'V', 1e-3, 'value'],
  [/^(uv|µv|μv|microvolt|microvolts)$/i, 'V', 1e-6, 'value'],
  [/^(kv|kilovolt|kilovolts)$/i, 'V', 1e3, 'value'],
  [/^(a|amp|amps|ampere|amperes)$/i, 'A', 1, 'value'],
  [/^(ma|milliamp|milliamps)$/i, 'A', 1e-3, 'value'],
  [/^(ua|µa|μa|microamp|microamps)$/i, 'A', 1e-6, 'value'],
  [/^(w|watt|watts)$/i, 'W', 1, 'value'],
  [/^(db|dbv|dbm)$/i, 'dB', 1, 'value'],
  [/^(hz|hertz)$/i, 'Hz', 1, 'value'],
  [/^(khz)$/i, 'Hz', 1e3, 'value'],
  [/^(mhz)$/i, 'Hz', 1e6, 'value'],
  [/^(pa|pascal|pascals)$/i, 'Pa', 1, 'value'],
  [/^(°|deg|degree|degrees)$/i, '°', 1, 'value'],
  [/^(%)$/i, '%', 1, 'value'],
];

export function parseUnitToken(token: string): UnitInfo {
  const s = token.trim().replace(/^[([{]|[)\]}]$/g, '').trim();
  if (!s) return { unit: '', scale: 1, kind: 'unknown' };
  for (const [re, unit, scale, kind] of UNIT_TABLE) {
    if (re.test(s)) return { unit, scale, kind };
  }
  return { unit: s, scale: 1, kind: 'unknown' };
}

/** Extract a unit from a header cell such as "CH1 (mV)" or "Time [ms]". */
export function extractUnit(header: string): UnitInfo {
  const bracket = header.match(/[([{]([^)\]}]+)[)\]}]/g);
  if (bracket && bracket.length) {
    const last = bracket[bracket.length - 1].slice(1, -1).trim();
    const info = parseUnitToken(last);
    if (info.kind !== 'unknown') return info;
  }
  const tokens = header.split(/[\s:,_]+/).filter(Boolean);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const info = parseUnitToken(tokens[i]);
    if (info.kind !== 'unknown') return info;
  }
  return { unit: '', scale: 1, kind: 'unknown' };
}

/** Count non-empty lines without splitting the whole text. */
export function countLines(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  if (text.length && text.charCodeAt(text.length - 1) !== 10) n++;
  return n;
}

/**
 * Scan the head of a delimited file: delimiter, header row, units row,
 * column kinds, decimal separators, monotonic time column.
 */
export function scanCsv(text: string, opts: { maxPreview?: number; delimiter?: string } = {}): CsvScan {
  const maxPreview = opts.maxPreview ?? 40;
  const lines = sampleLines(text, 240);
  const delimiter = opts.delimiter ?? detectDelimiter(lines);
  const rows = lines.map((l) => (delimiter === ' ' ? l.trim().split(/\s+/) : splitLine(l, delimiter)));
  const columns = rows.reduce((m, r) => Math.max(m, r.length), 0);

  const numericRows = (r: number, cols: number[]): number => {
    let good = 0;
    for (const c of cols) {
      const cell = rows[r]?.[c] ?? '';
      if (parseNumberStr(cell) !== null) good++;
    }
    return good;
  };

  // Header: a row with labels followed by numeric rows; prefer rows that
  // look like "Time, CH1, CH2" over vendor/preamble lines.
  let headerRow: number | null = null;
  let bestScore = -1;
  for (let r = 0; r < Math.min(rows.length, 120); r++) {
    const row = rows[r];
    if (!row) continue;
    const nonEmpty = row.map((c, i) => (c.trim() ? i : -1)).filter((i) => i >= 0);
    if (nonEmpty.length < 2) continue;
    const labelCount = nonEmpty.filter((c) => parseNumberStr(row[c]) === null).length;
    if (labelCount < 1) continue;
    let numericFollow = 0;
    for (let k = r + 1; k < Math.min(rows.length, r + 12); k++) {
      if (numericRows(k, nonEmpty) >= Math.min(2, nonEmpty.length)) numericFollow++;
    }
    if (numericFollow < 2) continue;
    let score = numericFollow * 0.1;
    for (const c of nonEmpty) {
      const kind = classifyHeader(row[c]);
      if (kind === 'time') score += 4;
      else if (kind === 'channel') score += 3;
      else if (kind === 'index') score += 1;
      else score += 0.25;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRow = r;
    }
  }

  // Units row: right after the header, mostly unit-like non-numeric cells.
  let unitRow: number | null = null;
  if (headerRow !== null && headerRow + 1 < rows.length) {
    const row = rows[headerRow + 1];
    const nonEmpty = row.map((c, i) => (c.trim() ? i : -1)).filter((i) => i >= 0);
    if (nonEmpty.length) {
      const unitLike = nonEmpty.filter((c) => {
        const cell = row[c].trim();
        return cell && parseNumberStr(cell) === null && parseUnitToken(cell).kind !== 'unknown';
      }).length;
      if (unitLike >= Math.max(1, Math.floor(nonEmpty.length * 0.6))) unitRow = headerRow + 1;
    }
  }

  const header = headerRow !== null ? rows[headerRow] : [];
  const unitsRow = unitRow !== null ? rows[unitRow] : [];
  const units: UnitInfo[] = [];
  const kinds: ColumnKind[] = [];
  const decimalComma: boolean[] = [];
  for (let c = 0; c < columns; c++) {
    const label = header[c] ?? '';
    let info = extractUnit(label);
    if (info.kind === 'unknown' && unitsRow[c]) {
      const fromRow = parseUnitToken(unitsRow[c]);
      if (fromRow.kind !== 'unknown') info = fromRow;
    }
    units.push(info);
    let kind = classifyHeader(label);
    if (kind === 'other' && info.kind === 'time') kind = 'time';
    if (kind === 'other' && c === 0 && headerRow === null) kind = 'time';
    kinds.push(kind);
  }

  // Decimal separator + monotonic time from a prefix of data rows.
  const dataStart = (unitRow ?? headerRow ?? -1) + 1;
  const colComma = new Array<number>(columns).fill(0);
  const colDot = new Array<number>(columns).fill(0);
  const colNumeric = new Array<number>(columns).fill(0);
  const colValues: number[][] = Array.from({ length: columns }, () => []);
  const timeValues: number[] = [];
  for (let r = dataStart; r < Math.min(rows.length, dataStart + 60); r++) {
    const row = rows[r];
    if (!row) continue;
    for (let c = 0; c < columns; c++) {
      const cell = (row[c] ?? '').trim();
      if (!cell) continue;
      if (/^[-+]?\d+,\d+([eE][-+]?\d+)?$/.test(cell)) colComma[c]++;
      else if (/^[-+]?\d+\.\d+/.test(cell)) colDot[c]++;
      const v = parseNumberStr(cell);
      if (v !== null) {
        colNumeric[c]++;
        if (colValues[c].length < 60) colValues[c].push(v);
      }
    }
    const tc = kinds.indexOf('time');
    if (tc >= 0) {
      const v = parseNumberStr(row[tc] ?? '');
      if (v !== null) timeValues.push(v);
    }
  }
  for (let c = 0; c < columns; c++) decimalComma.push(colComma[c] > 0 && colDot[c] === 0);
  const numeric = colNumeric.map((n) => n > 0);
  const constant = colValues.map((vals) => vals.length >= 3 && vals.every((v) => v === vals[0]));
  const monotonic = colValues.map((vals) => {
    if (vals.length < 3) return false;
    for (let i = 1; i < vals.length; i++) if (!(vals[i] > vals[i - 1])) return false;
    return true;
  });
  let timeMonotonic = true;
  for (let i = 1; i < timeValues.length; i++) {
    if (!(timeValues[i] > timeValues[i - 1])) {
      timeMonotonic = false;
      break;
    }
  }

  return {
    delimiter,
    preview: rows.slice(0, maxPreview),
    headerRow,
    unitRow,
    decimalComma,
    units,
    kinds,
    columns,
    numeric,
    constant,
    monotonic,
    timeMonotonic,
    lineCount: countLines(text),
  };
}

/** Iterate over the lines of a text body without materialising them all. */
export function forEachLineRange(
  text: string,
  fromLine: number,
  cb: (text: string, start: number, end: number, lineNo: number) => void,
): void {
  let i = 0;
  let lineNo = 0;
  if (fromLine > 0) {
    for (let k = 0; k < fromLine; k++) {
      const nl = text.indexOf('\n', i);
      if (nl < 0) return;
      i = nl + 1;
      lineNo++;
    }
  }
  while (i <= text.length) {
    let end = text.indexOf('\n', i);
    if (end < 0) end = text.length;
    let stop = end;
    if (stop > i && text.charCodeAt(stop - 1) === 13) stop--;
    cb(text, i, stop, lineNo);
    lineNo++;
    if (end >= text.length) break;
    i = end + 1;
  }
}

/** Convenience wrapper that yields line strings (small inputs only). */
export function forEachLine(text: string, fromLine: number, cb: (line: string, lineNo: number) => void): void {
  forEachLineRange(text, fromLine, (src, start, end, lineNo) => cb(src.slice(start, end), lineNo));
}
