import {
  CsvScan,
  CsvSelection,
  forEachLineRange,
  parseNumberRange,
  parseNumberStr,
  sampleLines,
  scanCsv,
  splitRanges,
} from '../csv';
import { ChannelData, makeTimeBase, sampleRateOf, Waveform } from '../types';

export type VendorId = 'rigol' | 'siglent' | 'tektronix' | 'keysight' | 'owon' | 'tefitzco' | 'generic';

export interface CsvImportOptions extends Partial<CsvSelection> {
  formatHint?: VendorId;
}

export interface CsvImportResult {
  waveform: Waveform;
  vendor: VendorId;
  format: string;
  scan: CsvScan;
  warnings: string[];
}

/** Raised when the file cannot be mapped automatically and the UI must ask. */
export class NeedsColumnSelection extends Error {
  constructor(public scan: CsvScan, message = 'column-selection-required') {
    super(message);
    this.name = 'NeedsColumnSelection';
  }
}

const VENDOR_LABEL: Record<VendorId, string> = {
  rigol: 'Rigol',
  siglent: 'Siglent',
  tektronix: 'Tektronix',
  keysight: 'Keysight',
  owon: 'Owon',
  tefitzco: 'Tefitzco CSV',
  generic: 'Generic CSV',
};

/** Identify the oscilloscope vendor / file family from the header text. */
export function detectVendor(text: string, fileName = ''): VendorId {
  const head = text.slice(0, 20000).toUpperCase();
  const name = fileName.toUpperCase();
  if (/#\s*TEFITZCO/.test(head)) return 'tefitzco';
  if (/SIGLENT/.test(head + name)) return 'siglent';
  if (/RIGOL/.test(head + name)) return 'rigol';
  if (/TEKTRONIX/.test(head + name)) return 'tektronix';
  if (/KEYSIGHT|AGILENT|INFINIIVISION/.test(head)) return 'keysight';
  if (/OWON/.test(head + name)) return 'owon';
  // Real exports often name only the model ("Model,MDO34"). Check that line
  // before the preamble structure, which several vendors share.
  const model = head.match(/^"?MODEL[^,;:\r\n]*[,;:]\s*"?([A-Z]+)-?\d/m)?.[1];
  if (model === 'SDS') return 'siglent';
  if (model && ['MDO', 'DPO', 'TDS', 'TBS'].includes(model)) return 'tektronix';
  // Structural / model-number fallbacks.
  if (/RECORD LENGTH/.test(head) && /SAMPLE RATE/.test(head)) return 'tektronix';
  if (/SAMPLE INTERVAL/.test(head)) return 'keysight';
  if (/^\s*#/m.test(head) && /TIME/.test(head)) return 'siglent';
  if (/\bDS1\d{3}\b|\bMSO5\d{3}\b|\bDHO\d{3}\b/.test(head + name)) return 'rigol';
  if (/\bSDS\d{3,4}\b/.test(head + name)) return 'siglent';
  if (/\bXDS\d{3,4}\b/.test(head + name)) return 'owon';
  return 'generic';
}

function pickTimeColumn(scan: CsvScan, explicit?: number | null): number | null {
  if (explicit !== undefined && explicit !== null) return explicit;
  const byKind = scan.kinds.indexOf('time');
  if (byKind >= 0 && scan.numeric[byKind]) return byKind;
  for (let c = 0; c < scan.columns; c++) {
    if (scan.numeric[c] && scan.monotonic[c]) return c;
  }
  if (scan.numeric[0]) return 0;
  return null;
}

function pickChannelColumns(scan: CsvScan, timeColumn: number, explicit?: number[], exclude: number[] = []): number[] {
  if (explicit && explicit.length) return explicit;
  const out: number[] = [];
  const skipped: number[] = [];
  for (let c = 0; c < scan.columns; c++) {
    if (c === timeColumn || exclude.includes(c) || !scan.numeric[c]) continue;
    if (scan.kinds[c] === 'index') continue;
    // Extra time columns (alternate trigger exports) are not voltage channels.
    if (scan.units[c].kind === 'time') {
      skipped.push(c);
      continue;
    }
    // Constant columns are metadata (Start, Increment, offsets...), not signals.
    if (scan.constant[c]) {
      skipped.push(c);
      continue;
    }
    out.push(c);
  }
  if (!out.length) {
    // Do not leave the user with nothing: fall back to the skipped numeric ones.
    for (const c of skipped) if (c !== timeColumn) out.push(c);
  }
  return out;
}

function cleanLabel(header: string, fallback: string, index: number): string {
  const s = (header ?? '').replace(/[([{][^)\]}]*[)\]}]/g, '').trim();
  if (!s) return fallback || `CH${index + 1}`;
  return s.replace(/\s+/g, ' ').slice(0, 24);
}

const GENERIC_LABEL = /^(voltage?|volt|value|amplitude|signal|data|trace|wave|y\d*|unknown)$/i;

function preambleChannelNames(scan: CsvScan, headerRow: number | null): string[] {
  if (headerRow === null) return [];
  for (let r = headerRow - 1; r >= Math.max(0, headerRow - 6); r--) {
    const names: string[] = [];
    for (const cell of scan.preview[r] ?? []) {
      const m = cell.trim().match(/^(?:channel|chan|ch|c)\s*(\d+)$/i);
      if (m) names.push(`CH${m[1]}`);
    }
    if (names.length) return names;
  }
  return [];
}

function channelLabel(scan: CsvScan, headerRow: number | null, column: number, header: string, index: number): string {
  const label = cleanLabel(header, `CH${index + 1}`, index);
  if (!GENERIC_LABEL.test(label)) return label;
  const names = preambleChannelNames(scan, headerRow);
  if (names[index]) return names[index];
  for (let r = (headerRow ?? 0) - 1; r >= Math.max(0, (headerRow ?? 0) - 6); r--) {
    const cell = (scan.preview[r]?.[column] ?? '').trim();
    const m = cell.match(/^(?:channel|chan|ch|c)\s*(\d+)$/i);
    if (m) return `CH${m[1]}`;
  }
  return label;
}

function parsePreambleMeta(lines: string[], delimiter: string, headerRow: number | null): Record<string, string> {
  const meta: Record<string, string> = {};
  const end = headerRow ?? Math.min(lines.length, 200);
  for (let i = 0; i < end; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      line = line.replace(/^#+\s*/, '');
      const m = line.match(/^([^:=]+)[:=]\s*(.+)$/);
      if (m) meta[m[1].trim()] = m[2].trim();
      else if (!meta.model) meta.model = line;
      continue;
    }
    const cells = delimiter === ' ' ? line.split(/\s+/) : line.split(delimiter);
    if (cells.length >= 2) {
      const key = cells[0].trim();
      const value = cells[1].trim();
      if (key && value && !/^\d+$/.test(key)) meta[key] = value;
    }
  }
  return meta;
}

/**
 * Import an oscilloscope / generic / Tefitzco CSV into a Waveform.
 * Streams data rows and parses numbers from character ranges.
 */
export function parseCsvWaveform(text: string, fileName = '', opts: CsvImportOptions = {}): CsvImportResult {
  const scan = scanCsv(text, { delimiter: opts.delimiter });
  const vendor = opts.formatHint ?? detectVendor(text, fileName);
  const warnings: string[] = [];
  const headerRow = opts.headerRow !== undefined ? opts.headerRow : scan.headerRow;
  const unitRow = opts.unitRow !== undefined ? opts.unitRow : scan.unitRow;
  const dataStart = Math.max(0, (unitRow ?? headerRow ?? -1) + 1);
  const delimiter = opts.delimiter ?? scan.delimiter;
  const decimalComma = opts.decimalComma ?? scan.decimalComma;
  const header = headerRow !== null ? (scan.preview[headerRow] ?? []) : [];
  const metaColumns: number[] = [];
  const startCol = header.findIndex((h) => /^start$/i.test(h.trim()));
  const incCol = header.findIndex((h) => /^(increment|delta|sample interval)$/i.test(h.trim()));
  let synthStart: number | null = null;
  let synthInc: number | null = null;
  if (startCol >= 0 && incCol >= 0) {
    metaColumns.push(startCol, incCol);
    for (let r = dataStart; r < Math.min(scan.preview.length, dataStart + 20); r++) {
      const sv = scan.preview[r]?.[startCol];
      const iv = scan.preview[r]?.[incCol];
      if (!sv || !iv) continue;
      const sn = parseNumberStr(sv);
      const inum = parseNumberStr(iv);
      if (sn !== null && inum !== null) {
        synthStart = sn;
        synthInc = inum;
        break;
      }
    }
  }
  const timeColumn = pickTimeColumn(scan, opts.timeColumn);
  const channelColumns = timeColumn === null ? [] : pickChannelColumns(scan, timeColumn, opts.channelColumns, metaColumns);
  if (timeColumn === null || channelColumns.length === 0) {
    throw new NeedsColumnSelection(scan);
  }
  const timeUnit = scan.units[timeColumn];
  const timeScale = timeUnit.kind === 'time' ? timeUnit.scale : 1;
  if (synthInc !== null) warnings.push('time-from-start-increment');

  const channelMeta = channelColumns.map((c, i) => {
    const u = scan.units[c];
    return {
      column: c,
      unit: u.unit || 'V',
      scale: u.scale || 1,
      label: channelLabel(scan, headerRow, c, header[c] ?? '', i),
    };
  });

  const estimate = Math.max(1024, scan.lineCount - dataStart);
  let capacity = Math.min(estimate, 1_048_576);
  let time = new Float64Array(capacity);
  let channels = channelMeta.map(() => new Float32Array(capacity));
  let count = 0;

  const grow = () => {
    capacity *= 2;
    const nt = new Float64Array(capacity);
    nt.set(time);
    time = nt;
    channels = channels.map((ch) => {
      const nc = new Float32Array(capacity);
      nc.set(ch);
      return nc;
    });
  };

  const ranges: number[] = [];
  forEachLineRange(text, dataStart, (line, ls, le) => {
    if (le <= ls) return;
    splitRanges(line, delimiter, ranges, ls, le);
    const tRaw = parseNumberRange(line, ranges[timeColumn * 2], ranges[timeColumn * 2 + 1], decimalComma[timeColumn]);
    if (tRaw === null) return; // header repeat, footer or metadata
    let any = false;
    const values = channelMeta.map((cm) => {
      const v = parseNumberRange(line, ranges[cm.column * 2], ranges[cm.column * 2 + 1], decimalComma[cm.column]);
      if (v !== null) any = true;
      return v;
    });
    if (!any) return;
    if (count >= capacity) grow();
    time[count] = synthInc !== null ? synthStart! + count * synthInc : tRaw * timeScale;
    for (let i = 0; i < values.length; i++) {
      channels[i][count] = (values[i] ?? 0) * channelMeta[i].scale;
    }
    count++;
  });

  if (count === 0) throw new NeedsColumnSelection(scan, 'no-numeric-rows');

  const timeView = time.subarray(0, count);
  const timeBase = makeTimeBase(timeView);
  if (timeBase.kind === 'explicit') warnings.push('time-non-uniform');
  const sampleRate = sampleRateOf(timeBase);

  const channelData: ChannelData[] = channelMeta.map((cm, i) => ({
    id: cm.label || `CH${i + 1}`,
    label: cm.label || `CH${i + 1}`,
    unit: cm.unit,
    samples: channels[i].subarray(0, count),
  }));

  const meta = parsePreambleMeta(sampleLines(text, 240), delimiter, headerRow);
  if (timeUnit.unit) meta.timeUnit = timeUnit.unit;
  meta.rows = String(count);

  const waveform: Waveform = {
    time: timeBase,
    channels: channelData,
    sampleRate,
    sourceName: fileName || 'capture.csv',
    format: `${vendor}-csv`,
    meta,
  };

  if (!scan.numeric[timeColumn]) warnings.push('time-column-not-numeric');
  if (sampleRate === null && timeBase.kind === 'uniform' && timeBase.dt === 0) warnings.push('zero-sample-interval');

  return {
    waveform,
    vendor,
    format: `${VENDOR_LABEL[vendor]} CSV`,
    scan,
    warnings,
  };
}
