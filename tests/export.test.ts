import { describe, expect, it } from 'vitest';
import { PlotSpec, renderPdf, renderSvg } from '../src/lib/export/plot';
import { toTefitzcoCsv } from '../src/lib/export/csv';

const spec: PlotSpec = {
  width: 400,
  height: 300,
  background: '#ffffff',
  foreground: '#111111',
  grid: '#e5e5e5',
  plot: { x: 50, y: 40, width: 320, height: 200 },
  title: 'Sine & square',
  xLabel: 'Time (ms)',
  yLabel: 'Voltage (V)',
  xTicks: [
    { pos: 50, label: '0' },
    { pos: 370, label: '10' },
  ],
  yTicks: [
    { pos: 240, label: '-1' },
    { pos: 40, label: '1' },
  ],
  series: [
    { label: 'CH1', color: '#2563eb', points: [50, 140, 120, 60, 200, 220, 300, 80, 370, 140] },
    { label: 'CH2', color: '#dc2626', points: [50, 200, 150, 240, 260, 60, 370, 180], dashed: true },
  ],
  markers: [{ x: 120, y: 60, label: 'max', color: '#16a34a' }],
};

describe('plot exports', () => {
  it('renders SVG with escaped text and polylines', () => {
    const svg = renderSvg(spec);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Sine &amp; square');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('stroke-dasharray="5 3"');
    expect(svg).toContain('</svg>');
  });

  it('renders a valid single-page PDF', () => {
    const pdf = renderPdf(spec);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Type /Page');
    expect(text).toContain('stream');
    expect(text).toContain('xref');
  });

  it('writes the shared Tefitzco CSV header', () => {
    const csv = toTefitzcoCsv({
      xName: 'time',
      xUnit: 's',
      x: [0, 0.001, 0.002],
      columns: [{ name: 'CH1', unit: 'V', values: [1, 2, 3] }],
      created: '2026-01-01T00:00:00Z',
    });
    const lines = csv.split('\n');
    expect(lines[0]).toBe('# Tefitzco CSV v1');
    expect(lines[1]).toBe('# generator: tefitzco-signal');
    expect(lines).toContain('# x_unit: s');
    expect(lines).toContain('time_s,CH1_V');
    expect(lines).toContain('0.001,2');
  });
});
