/** Shared Tefitzco CSV export/import format. */

export interface CsvColumn {
  name: string;
  unit: string;
  values: ArrayLike<number>;
}

export interface TefitzcoCsvOptions {
  xName: string;
  xUnit: string;
  x: ArrayLike<number>;
  columns: CsvColumn[];
  meta?: Record<string, string>;
  generator?: string;
  created?: string;
}

function sanitize(name: string): string {
  return name
    .trim()
    .replace(/[µμ]/g, 'u')
    .replace(/°/g, 'deg')
    .replace(/%/g, 'pct')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'x';
}

export function csvColumnName(name: string, unit: string): string {
  return unit ? `${sanitize(name)}_${sanitize(unit)}` : sanitize(name);
}

export function tefitzcoCsvHeader(opts: TefitzcoCsvOptions, rows: number): string[] {
  const lines: string[] = [
    '# Tefitzco CSV v1',
    `# generator: ${opts.generator ?? 'tefitzco-signal'}`,
    '# tool: signal',
  ];
  if (opts.created) lines.push(`# created: ${opts.created}`);
  lines.push(`# x: ${opts.xName}`);
  lines.push(`# x_unit: ${opts.xUnit}`);
  lines.push(`# rows: ${rows}`);
  lines.push(`# columns: ${opts.columns.length}`);
  for (const c of opts.columns) lines.push(`# column: ${c.name} [${c.unit || '-'}]`);
  for (const [k, v] of Object.entries(opts.meta ?? {})) lines.push(`# ${k}: ${v}`);
  lines.push([csvColumnName(opts.xName, opts.xUnit), ...opts.columns.map((c) => csvColumnName(c.name, c.unit))].join(','));
  return lines;
}

/** Yield the CSV in chunks so huge exports never build one giant string. */
export function* tefitzcoCsvChunks(opts: TefitzcoCsvOptions, rowsPerChunk = 5000): Generator<string> {
  const n = Math.min(opts.x.length, ...opts.columns.map((c) => c.values.length));
  const header = tefitzcoCsvHeader(opts, n);
  yield `${header.join('\n')}\n`;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    let line = String(opts.x[i]);
    for (const c of opts.columns) line += `,${String(c.values[i])}`;
    parts.push(line);
    if (parts.length >= rowsPerChunk) {
      yield `${parts.join('\n')}\n`;
      parts.length = 0;
    }
  }
  if (parts.length) yield `${parts.join('\n')}\n`;
}

export function toTefitzcoCsv(opts: TefitzcoCsvOptions): string {
  let out = '';
  for (const chunk of tefitzcoCsvChunks(opts)) out += chunk;
  return out;
}
