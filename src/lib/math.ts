/** Small numeric helpers: statistics, interpolation, deterministic RNG. */

export interface Stats {
  min: number;
  max: number;
  mean: number;
  rms: number;
  acRms: number;
  pp: number;
}

export function stats(values: ArrayLike<number>, start = 0, end = values.length): Stats {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  const n = Math.max(0, end - start);
  for (let i = start; i < end; i++) {
    const v = values[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
  }
  if (n === 0) return { min: NaN, max: NaN, mean: NaN, rms: NaN, acRms: NaN, pp: NaN };
  const mean = sum / n;
  const rms = Math.sqrt(sumSq / n);
  const variance = Math.max(0, sumSq / n - mean * mean);
  return { min, max, mean, rms, acRms: Math.sqrt(variance), pp: max - min };
}

export function mean(values: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < values.length; i++) s += values[i];
  return values.length ? s / values.length : NaN;
}

export function stdDev(values: ArrayLike<number>): number {
  if (values.length < 2) return NaN;
  const m = mean(values);
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    s += d * d;
  }
  return Math.sqrt(s / (values.length - 1));
}

export function median(values: ArrayLike<number>): number {
  const arr = Array.from(values).sort((a, b) => a - b);
  if (!arr.length) return NaN;
  const mid = arr.length >> 1;
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/** Linear interpolation of y at x inside a monotonically increasing x array. */
export function interpAt(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  if (x <= xs[0]) return ys[0];
  const n = xs.length;
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const x0 = xs[lo];
  const x1 = xs[hi];
  if (x1 === x0) return ys[lo];
  const f = (x - x0) / (x1 - x0);
  return ys[lo] + f * (ys[hi] - ys[lo]);
}

/** Exact linear crossing position between samples i and i+1. */
export function crossingIndex(values: ArrayLike<number>, i: number, level: number): number {
  const a = values[i];
  const b = values[i + 1];
  if (a === b) return i;
  return i + (level - a) / (b - a);
}

/** Mulberry32: small deterministic PRNG for reproducible tests/examples. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gaussian noise from a uniform PRNG (Box-Muller). */
export function gaussian(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
