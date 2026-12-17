import { describe, expect, it } from 'vitest';
import { classifyHeader, detectDelimiter, extractUnit, parseNumberStr, splitLine } from '../src/lib/csv';
import { formatSi, parseSi, siScale } from '../src/lib/si';
import { makeTimeBase } from '../src/lib/types';

describe('delimited text helpers', () => {
  it('detects the delimiter', () => {
    expect(detectDelimiter(['a,b,c', '1,2,3'])).toBe(',');
    expect(detectDelimiter(['a;b;c', '1;2;3'])).toBe(';');
    expect(detectDelimiter(['a\tb\tc', '1\t2\t3'])).toBe('\t');
  });

  it('splits quoted fields', () => {
    expect(splitLine('"a,1",2,3', ',')).toEqual(['a,1', '2', '3']);
  });

  it('parses decimal comma and thousands separators', () => {
    expect(parseNumberStr('1,5', true)).toBe(1.5);
    expect(parseNumberStr('1.234,5', true)).toBe(1234.5);
    expect(parseNumberStr('1,234.5')).toBe(1234.5);
    expect(parseNumberStr('2.5e-3')).toBe(2.5e-3);
    expect(parseNumberStr('abc')).toBeNull();
  });

  it('parses numeric prefixes with units', () => {
    expect(parseNumberStr('2.5mV')).toBe(2.5);
    expect(parseNumberStr('10 ms')).toBe(10);
  });

  it('extracts units from headers', () => {
    expect(extractUnit('CH1 (mV)')).toMatchObject({ unit: 'V', scale: 1e-3 });
    expect(extractUnit('Time [ms]')).toMatchObject({ unit: 's', scale: 1e-3 });
    expect(extractUnit('Time(s)')).toMatchObject({ unit: 's', scale: 1 });
    expect(extractUnit('Voltage')).toMatchObject({ unit: '', scale: 1 });
  });

  it('classifies header labels', () => {
    expect(classifyHeader('Time (s)')).toBe('time');
    expect(classifyHeader('time_s')).toBe('time');
    expect(classifyHeader('CH1')).toBe('channel');
    expect(classifyHeader('Sample')).toBe('index');
  });
});

describe('time base', () => {
  it('recognises uniform sampling from coarsely printed timestamps', () => {
    const n = 10_000;
    const dt = 50e-9;
    const grid = 1e-5; // the scope prints fewer digits than the sample interval
    const times = new Float64Array(n);
    for (let i = 0; i < n; i++) times[i] = Math.round((i * dt) / grid) * grid;
    let repeats = 0;
    for (let i = 1; i < n; i++) if (times[i] === times[i - 1]) repeats++;
    expect(repeats).toBeGreaterThan(n * 0.2);
    const tb = makeTimeBase(times);
    expect(tb.kind).toBe('uniform');
    if (tb.kind === 'uniform') expect(Math.abs(tb.dt - dt) / dt).toBeLessThan(1e-3);
  });
});

describe('SI formatting', () => {  it('scales by engineering prefixes', () => {
    expect(siScale(0.001234)).toMatchObject({ prefix: 'm' });
    expect(formatSi(0.001234, 'V')).toBe('1.234 mV');
    expect(formatSi(1234, 'Hz')).toBe('1.234 kHz');
  });

  it('parses prefixed values', () => {
    expect(parseSi('2.5mV')).toBeCloseTo(0.0025, 12);
    expect(parseSi('1k')).toBe(1000);
    expect(parseSi('10 µs')).toBeCloseTo(1e-5, 12);
  });
});
