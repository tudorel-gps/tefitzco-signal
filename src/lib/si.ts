/** SI prefix formatting for axes, cursors and readouts. */

const PREFIXES: Array<{ exp: number; symbol: string }> = [
  { exp: 12, symbol: 'T' },
  { exp: 9, symbol: 'G' },
  { exp: 6, symbol: 'M' },
  { exp: 3, symbol: 'k' },
  { exp: 0, symbol: '' },
  { exp: -3, symbol: 'm' },
  { exp: -6, symbol: 'µ' },
  { exp: -9, symbol: 'n' },
  { exp: -12, symbol: 'p' },
];

export interface SiValue {
  value: number;
  prefix: string;
}

/** Scale a value to the nearest engineering prefix (1e3 steps). */
export function siScale(value: number, minExp = -12, maxExp = 12): SiValue {
  if (!Number.isFinite(value) || value === 0) return { value: 0, prefix: '' };
  const abs = Math.abs(value);
  let exp = Math.floor(Math.log10(abs) / 3) * 3;
  exp = Math.max(minExp, Math.min(maxExp, exp));
  const found = PREFIXES.find((p) => p.exp === exp);
  if (found) return { value: value / 10 ** exp, prefix: found.symbol };
  return { value: value / 10 ** exp, prefix: `e${exp}` };
}

/** Format a value with an SI prefix and a unit, e.g. 1.25 mV. */
export function formatSi(value: number, unit = '', digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1e-15) return unit ? `0 ${unit}` : '0';
  const { value: v, prefix } = siScale(value);
  const abs = Math.abs(v);
  const decimals = abs >= 100 ? Math.max(0, digits - 3) : abs >= 10 ? Math.max(0, digits - 2) : abs >= 1 ? Math.max(0, digits - 1) : digits;
  return `${v.toFixed(decimals)} ${prefix}${unit}`.trim();
}

/** Format a plain engineering number without a unit. */
export function formatEng(value: number, digits = 4): string {
  return formatSi(value, '', digits);
}

/** Parse a value that may carry an SI prefix, e.g. "2.5mV" -> 0.0025. */
export function parseSi(input: string): number | null {
  const m = input.trim().match(/^([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][-+]?\d+)?)\s*([pnuµmkKMGTP]?)([A-Za-z%°]*)$/);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  const sym = m[2];
  const table: Record<string, number> = {
    p: 1e-12, n: 1e-9, 'µ': 1e-6, u: 1e-6, m: 1e-3, k: 1e3, K: 1e3,
    M: 1e6, G: 1e9, T: 1e12, P: 1e15,
  };
  const factor = sym ? (table[sym] ?? 1) : 1;
  return num * factor;
}
