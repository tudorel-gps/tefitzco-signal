import { describe, expect, it } from 'vitest';
import { fitSinusoid, measureChannel, measurePhase } from '../src/lib/measurements';
import { TimeBase } from '../src/lib/types';
import { rcStep, sine, square } from './helpers';

const uniform = (fs: number, n: number): TimeBase => ({ kind: 'uniform', t0: 0, dt: 1 / fs, n });
const byId = (m: ReturnType<typeof measureChannel>, id: string) => m.measures.find((x) => x.id === id)!;

describe('automatic measurements', () => {
  it('measures a unit sine: RMS = A/sqrt(2), f = 1 kHz', () => {
    const fs = 100_000;
    const n = 100_000;
    const x = sine(fs, 1000, 1, n);
    const m = measureChannel(x, uniform(fs, n));
    expect(byId(m, 'rms').value).toBeCloseTo(Math.SQRT1_2, 4);
    expect(byId(m, 'acRms').value).toBeCloseTo(Math.SQRT1_2, 4);
    expect(byId(m, 'vpp').value).toBeCloseTo(2, 3);
    expect(byId(m, 'amplitude').value).toBeCloseTo(1, 3);
    expect(byId(m, 'mean').value).toBeCloseTo(0, 3);
    const f = byId(m, 'frequency').value;
    expect(Math.abs(f - 1000) / 1000).toBeLessThan(1e-3);
    expect(byId(m, 'period').perPeriod!.length).toBeGreaterThan(90);
  });

  it('measures a 50% square: RMS = A and duty = 50%', () => {
    const fs = 100_000;
    const n = 100_000;
    const m = measureChannel(square(fs, 1000, 1, n, 0.5), uniform(fs, n));
    expect(byId(m, 'rms').value).toBeCloseTo(1, 3);
    expect(byId(m, 'dutyCycle').value).toBeCloseTo(50, 1);
    expect(byId(m, 'frequency').value).toBeCloseTo(1000, 0);
  });

  it('reports a 25% duty cycle', () => {
    const fs = 100_000;
    const n = 100_000;
    const m = measureChannel(square(fs, 1000, 1, n, 0.25), uniform(fs, n));
    expect(byId(m, 'dutyCycle').value).toBeCloseTo(25, 1);
    expect(byId(m, 'pulseWidth').value).toBeCloseTo(0.25e-3, 6);
  });

  it('measures the 10-90% rise time of an RC step as RC*ln(9)', () => {
    const fs = 200_000;
    const n = 4000;
    const rc = 1e-3;
    const m = measureChannel(rcStep(fs, rc, 1e-3, n), uniform(fs, n));
    const expected = rc * Math.log(9);
    expect(byId(m, 'riseTime').value).toBeCloseTo(expected, 4);
  });

  it('measures 90 degrees of phase between two channels', () => {
    const fs = 100_000;
    const n = 100_000;
    const a = sine(fs, 1000, 1, n);
    const b = sine(fs, 1000, 1, n, -Math.PI / 2);
    const p = measurePhase(a, b, uniform(fs, n));
    expect(p.valid).toBe(true);
    expect(Math.abs(p.phase)).toBeGreaterThan(89.5);
    expect(Math.abs(p.phase)).toBeLessThan(90.5);
    expect(Math.abs(p.delay)).toBeCloseTo(0.25e-3, 6);
  });

  it('fits a sinusoid at the exact frequency and phase', () => {
    const fs = 50_000;
    const n = 50_000;
    const x = sine(fs, 1234.5, 2.5, n, 0.7);
    const fit = fitSinusoid(x, fs, 1234);
    expect(fit.freq).toBeCloseTo(1234.5, 3);
    expect(fit.amplitude).toBeCloseTo(2.5, 4);
    expect(fit.phase).toBeCloseTo(Math.PI / 2 - 0.7, 2);
  });
});
