import { describe, expect, it } from 'vitest';
import {
  applyFilter,
  biquadCascadeDb,
  designButterworth,
  designFir,
  designFilter,
  designResponseDb,
  filtfiltBiquads,
  firResponseDb,
} from '../src/lib/filters';
import { fitSinusoid } from '../src/lib/measurements';
import { sine } from './helpers';

describe('digital filters', () => {
  it('Butterworth low-pass is -3 dB at the cutoff', () => {
    const fs = 100_000;
    const sections = designButterworth('lowpass', 1000, undefined, 4, fs);
    expect(biquadCascadeDb(sections, fs, 1000)).toBeCloseTo(-3.0103, 1);
    expect(biquadCascadeDb(sections, fs, 100)).toBeGreaterThan(-0.05);
    expect(biquadCascadeDb(sections, fs, 10_000)).toBeLessThan(-70);
  });

  it('Butterworth high-pass rejects DC', () => {
    const fs = 100_000;
    const sections = designButterworth('highpass', 1000, undefined, 4, fs);
    expect(biquadCascadeDb(sections, fs, 0)).toBeLessThan(-100);
    expect(biquadCascadeDb(sections, fs, 1000)).toBeCloseTo(-3.0103, 1);
    expect(biquadCascadeDb(sections, fs, 20_000)).toBeGreaterThan(-0.3);
  });

  it('band-pass and band-stop put the edges at the cutoffs', () => {
    const fs = 100_000;
    const bp = designButterworth('bandpass', 1000, 10_000, 4, fs);
    expect(biquadCascadeDb(bp, fs, 1000)).toBeCloseTo(-3.0103, 0);
    expect(biquadCascadeDb(bp, fs, 10_000)).toBeCloseTo(-3.0103, 0);
    expect(biquadCascadeDb(bp, fs, Math.sqrt(1000 * 10_000))).toBeGreaterThan(-0.2);
    const bs = designButterworth('bandstop', 1000, 10_000, 4, fs);
    expect(biquadCascadeDb(bs, fs, 100)).toBeGreaterThan(-0.5);
    expect(biquadCascadeDb(bs, fs, Math.sqrt(1000 * 10_000))).toBeLessThan(-40);
  });

  it('zero-phase filtering keeps the phase and squares the magnitude', () => {
    const fs = 100_000;
    const n = 100_000;
    const x = new Float32Array(sine(fs, 500, 1, n));
    const sections = designButterworth('lowpass', 2000, undefined, 4, fs);
    const y = filtfiltBiquads(x, sections);
    const fx = fitSinusoid(x, fs, 500);
    const fy = fitSinusoid(y, fs, 500);
    const phaseDeg = ((fy.phase - fx.phase) * 180) / Math.PI;
    expect(Math.abs(phaseDeg)).toBeLessThan(0.5);
    const expected = biquadCascadeDb(sections, fs, 500) * 2;
    const ampDb = 20 * Math.log10(fy.amplitude / fx.amplitude);
    expect(ampDb).toBeCloseTo(expected, 0);
  });

  it('FIR low-pass has unit DC gain and a deep stopband', () => {
    const fs = 100_000;
    const h = designFir('lowpass', 5000, undefined, 101, 'hamming', fs);
    expect(firResponseDb(h, fs, 0)).toBeCloseTo(0, 1);
    expect(firResponseDb(h, fs, 20_000)).toBeLessThan(-40);
    const atCut = firResponseDb(h, fs, 5000);
    expect(atCut).toBeLessThan(-4);
    expect(atCut).toBeGreaterThan(-9);
  });

  it('applies an FIR filter to an imported signal', () => {
    const fs = 100_000;
    const design = designFilter({ kind: 'lowpass', cutoff: 2000, implementation: 'fir', taps: 101 }, fs);
    const x = new Float32Array(sine(fs, 500, 1, 20_000));
    const y = applyFilter(x, design, true);
    expect(y.length).toBe(x.length);
    expect(designResponseDb(design, 500)).toBeGreaterThan(-0.5);
    expect(designResponseDb(design, 20_000)).toBeLessThan(-40);
  });
});
