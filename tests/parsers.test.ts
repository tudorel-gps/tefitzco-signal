import { describe, expect, it } from 'vitest';
import rigol from './fixtures/oscilloscopes/rigol.csv?raw';
import siglent from './fixtures/oscilloscopes/siglent.csv?raw';
import tektronix from './fixtures/oscilloscopes/tektronix.csv?raw';
import keysight from './fixtures/oscilloscopes/keysight.csv?raw';
import owon from './fixtures/oscilloscopes/owon.csv?raw';
import rigolDs2000 from './fixtures/oscilloscopes/rigol-ds2000.csv?raw';
import generic from './fixtures/oscilloscopes/generic.csv?raw';
import siglentReal from './fixtures/oscilloscopes/siglent-sds1104x-e.csv?raw';
import tektronixReal from './fixtures/oscilloscopes/tektronix-mdo34.csv?raw';
import { detectVendor, parseCsvWaveform } from '../src/lib/parsers/csv-import';
import { generateExample } from '../src/lib/examples';
import { toTefitzcoCsv } from '../src/lib/export/csv';
import { channelToF64, timeArray } from '../src/lib/types';

const fixtures = [
  { name: 'rigol', text: rigol, vendor: 'rigol' },
  { name: 'siglent', text: siglent, vendor: 'siglent' },
  { name: 'tektronix', text: tektronix, vendor: 'tektronix' },
  { name: 'keysight', text: keysight, vendor: 'keysight' },
  { name: 'owon', text: owon, vendor: 'owon' },
] as const;

describe('oscilloscope CSV parsers', () => {
  for (const f of fixtures) {
    it(`parses ${f.name} CSV`, () => {
      expect(detectVendor(f.text, `${f.name}.csv`)).toBe(f.vendor);
      const { waveform, vendor } = parseCsvWaveform(f.text, `${f.name}.csv`);
      expect(vendor).toBe(f.vendor);
      expect(waveform.channels).toHaveLength(2);
      expect(waveform.channels[0].unit).toBe('V');
      expect(waveform.channels[0].id).toBe('CH1');
      expect(waveform.channels[1].id).toBe('CH2');
      expect(waveform.sampleRate).toBeCloseTo(10000, 6);
      expect(waveform.channels[0].samples).toHaveLength(11);
      expect(waveform.channels[0].samples[5]).toBeCloseTo(1, 6);
      expect(waveform.channels[1].samples[5]).toBeCloseTo(-0.1, 6);
    });
  }

  it('parses a real Siglent SDS1104X-E capture', () => {
    const { waveform, vendor } = parseCsvWaveform(siglentReal, 'capture.csv');
    expect(vendor).toBe('siglent');
    expect(waveform.channels.map((c) => [c.id, c.unit, c.samples.length])).toEqual([['CH1', 'V', 40]]);
    expect(waveform.sampleRate! / 1e6).toBeCloseTo(1, 6);
    expect(timeArray(waveform.time)[0]).toBeCloseTo(-4.7e-4, 9);
    expect(waveform.channels[0].samples[4]).toBeCloseTo(0.12, 6);
  });

  it('parses a real Tektronix MDO34 capture', () => {
    const { waveform, vendor } = parseCsvWaveform(tektronixReal, 'capture.csv');
    expect(vendor).toBe('tektronix');
    expect(waveform.channels.map((c) => [c.id, c.unit, c.samples.length])).toEqual([['CH1', 'V', 10]]);
    expect(waveform.sampleRate! / 1e6).toBeCloseTo(5, 6);
    expect(waveform.channels[0].samples[1]).toBeCloseTo(14.6, 5);
  });

  it('does not take a column name for an oscilloscope model', () => {
    expect(detectVendor('time,SDS011_PM25\n0,1\n1,2\n')).toBe('generic');
    expect(detectVendor('time,TDS500\n0,1\n1,2\n')).toBe('generic');
  });

  it('parses a Rigol DS2000 export with Start/Increment and no time column', () => {
    const text = rigolDs2000;
    const { waveform } = parseCsvWaveform(text, 'rigol-ds2000.csv');
    expect(waveform.channels).toHaveLength(2);
    expect(waveform.channels[0].samples).toHaveLength(6);
    expect(waveform.time.kind).toBe('uniform');
    const tb = waveform.time as { kind: 'uniform'; t0: number; dt: number };
    expect(tb.t0).toBeCloseTo(-3.5e-3, 9);
    expect(tb.dt).toBeCloseTo(5e-6, 12);
    expect(waveform.sampleRate).toBeCloseTo(200_000, 3);
    expect(waveform.channels[0].samples[0]).toBeCloseTo(0.024, 6);
  });

  it('parses a generic CSV with decimal comma and mixed units', () => {    expect(detectVendor(generic, 'generic.csv')).toBe('generic');
    const { waveform } = parseCsvWaveform(generic, 'generic.csv');
    expect(waveform.channels).toHaveLength(2);
    expect(waveform.channels[0].unit).toBe('V');
    expect(waveform.channels[1].unit).toBe('V');
    expect(waveform.channels[1].samples[0]).toBeCloseTo(-0.25, 6);
    const t = timeArray(waveform.time);
    expect(t[0]).toBeCloseTo(0, 9);
    expect(t[1]).toBeCloseTo(0.001, 9);
  });

  it('round-trips the Tefitzco common CSV format', () => {
    const example = generateExample('sine', { sampleRate: 20000, cycles: 5 });
    const wf = example.waveform;
    const csv = toTefitzcoCsv({
      xName: 'time',
      xUnit: 's',
      x: timeArray(wf.time),
      columns: wf.channels.map((c) => ({ name: c.label, unit: c.unit, values: c.samples })),
      created: '2026-01-01T00:00:00Z',
    });
    expect(csv).toContain('# Tefitzco CSV v1');
    expect(csv).toContain('# generator: tefitzco-signal');
    expect(detectVendor(csv, 'signal.csv')).toBe('tefitzco');
    const { waveform } = parseCsvWaveform(csv, 'signal.csv');
    expect(waveform.channels).toHaveLength(1);
    expect(waveform.channels[0].samples).toHaveLength(wf.channels[0].samples.length);
    const a = channelToF64(wf.channels[0]);
    const b = channelToF64(waveform.channels[0]);
    for (let i = 0; i < a.length; i += 97) expect(b[i]).toBeCloseTo(a[i], 5);
  });
});
