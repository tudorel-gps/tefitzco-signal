import { describe, expect, it } from 'vitest';
import { computeSpectrum, dftAmplitude } from '../src/lib/spectrum';
import { enbw, coherentGain, windowValues } from '../src/lib/windows';
import { gaussian, mulberry32 } from '../src/lib/math';
import { sine, square } from './helpers';

describe('FFT and spectrum', () => {
  it('rectangular window: a bin-centred sine gives one peak with the right amplitude', () => {
    const fs = 8192;
    const n = 8192;
    const f = 1000; // exactly bin 1000
    const s = computeSpectrum(sine(fs, f, 1.5, n), fs, { window: 'rect' });
    expect(s.peak.freq).toBeCloseTo(f, 2);
    expect(s.peak.amplitude).toBeCloseTo(1.5, 5);
    let second = 0;
    for (let k = 1; k < s.amplitude.length; k++) {
      if (Math.abs(k - s.peak.bin) > 1) second = Math.max(second, s.amplitude[k]);
    }
    expect(second).toBeLessThan(1e-6);
  });

  it('Hann and flat-top windows recover the amplitude after gain correction', () => {
    const fs = 8192;
    const n = 8192;
    for (const window of ['hann', 'flattop'] as const) {
      const s = computeSpectrum(sine(fs, 1000, 1.5, n), fs, { window });
      expect(s.peak.amplitude).toBeGreaterThan(1.49);
      expect(s.peak.amplitude).toBeLessThan(1.51);
    }
  });

  it('window constants match their definitions', () => {
    const w = windowValues('hann', 1024);
    expect(coherentGain(w)).toBeCloseTo(0.4995, 3);
    expect(enbw(w)).toBeCloseTo(1.5, 2);
    expect(coherentGain(windowValues('rect', 16))).toBe(1);
  });

  it('THD of an ideal square wave is sqrt(pi^2/8 - 1) = 48.3%', () => {
    const fs = 1_048_576;
    const n = 1_048_576;
    const s = computeSpectrum(square(fs, 1000, 1, n), fs, { window: 'hann', harmonics: 500 });
    const expected = Math.sqrt((Math.PI * Math.PI) / 8 - 1) * 100;
    expect(s.thdPercent).toBeGreaterThan(expected - 0.5);
    expect(s.thdPercent).toBeLessThan(expected + 0.5);
  });

  it('measures a known 40 dB SNR within 1 dB', () => {
    const fs = 102400;
    const n = 65536;
    const f = 1600; // exactly bin 1024
    const rng = mulberry32(7);
    const noiseRms = Math.SQRT1_2 / 100;
    const x = sine(fs, f, 1, n);
    for (let i = 0; i < n; i++) x[i] += noiseRms * gaussian(rng);
    const s = computeSpectrum(x, fs, { window: 'hann' });
    expect(Math.abs(s.snr - 40)).toBeLessThan(1);
    expect(s.sinad).toBeLessThanOrEqual(s.snr + 0.01);
    expect(s.enob).toBeGreaterThan(5);
  });

  it('direct DFT returns amplitude and phase at a frequency', () => {
    const fs = 10000;
    const n = 10000;
    const f = 1000;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = 2 * Math.cos((2 * Math.PI * f * i) / fs + 0.3);
    const r = dftAmplitude(x, fs, f, 'hann');
    expect(r.amplitude).toBeCloseTo(2, 2);
    expect(r.phase).toBeCloseTo(0.3, 2);
  });
});
