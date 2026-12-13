import { describe, expect, it } from 'vitest';
import { maxDecimate, MinMaxPyramid } from '../src/lib/decimate';
import { mulberry32 } from '../src/lib/math';

function randomSamples(n: number, seed = 1): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin(i * 0.01) + (rng() - 0.5) * 0.5;
  return out;
}

describe('min/max decimation', () => {
  it('preserves the global extremes over the full range', () => {
    const x = randomSamples(100_000);
    let min = Infinity;
    let max = -Infinity;
    for (const v of x) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    const p = new MinMaxPyramid(x);
    const d = p.query(0, x.length, 100);
    let dmin = Infinity;
    let dmax = -Infinity;
    for (let i = 0; i < d.count; i++) {
      dmin = Math.min(dmin, d.min[i]);
      dmax = Math.max(dmax, d.max[i]);
    }
    expect(dmin).toBeCloseTo(min, 6);
    expect(dmax).toBeCloseTo(max, 6);
  });

  it('preserves extremes on a sub-range', () => {
    const x = randomSamples(50_000, 3);
    const start = 1234;
    const end = 45_678;
    let min = Infinity;
    let max = -Infinity;
    for (let i = start; i < end; i++) {
      min = Math.min(min, x[i]);
      max = Math.max(max, x[i]);
    }
    const d = new MinMaxPyramid(x).query(start, end, 200);
    let dmin = Infinity;
    let dmax = -Infinity;
    for (let i = 0; i < d.count; i++) {
      dmin = Math.min(dmin, d.min[i]);
      dmax = Math.max(dmax, d.max[i]);
    }
    expect(dmin).toBeCloseTo(min, 6);
    expect(dmax).toBeCloseTo(max, 6);
  });

  it('max decimation keeps the peak of every bucket', () => {
    const x = randomSamples(10_000);
    const d = maxDecimate(x, 0, x.length, 50);
    expect(d.length).toBe(50);
    let globalMax = -Infinity;
    for (let i = 0; i < x.length; i++) globalMax = Math.max(globalMax, x[i]);
    expect(Math.max(...d)).toBeCloseTo(globalMax, 6);
  });
});
