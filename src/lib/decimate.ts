/**
 * Multi-resolution min/max pyramid.
 *
 * Level 0 buckets hold `factor` samples, level 1 buckets hold `factor`
 * buckets of level 0, and so on. A query at a given zoom picks the finest
 * level whose buckets are no wider than one display pixel, so drawing is
 * O(pixels) regardless of the file size while peaks are never lost.
 */

export interface PyramidLevel {
  size: number;
  min: Float32Array;
  max: Float32Array;
}

export interface DecimatedSlice {
  min: Float32Array;
  max: Float32Array;
  /** Samples covered by each output bucket. */
  bucketSize: number;
  /** Index of the first sample of the first output bucket. */
  start: number;
  /** Number of output buckets. */
  count: number;
}

export class MinMaxPyramid {
  readonly levels: PyramidLevel[] = [];
  readonly length: number;
  private readonly raw: Float32Array;

  constructor(samples: Float32Array, factor = 16, minBuckets = 32) {
    this.length = samples.length;
    this.raw = samples;
    let curMin: Float32Array = samples;
    let curMax: Float32Array = samples;
    let size = 1;
    while (curMax.length > minBuckets) {
      const buckets = Math.ceil(curMax.length / factor);
      if (buckets < 1) break;
      const lmin = new Float32Array(buckets);
      const lmax = new Float32Array(buckets);
      for (let b = 0; b < buckets; b++) {
        let mn = Infinity;
        let mx = -Infinity;
        const start = b * factor;
        const end = Math.min(curMax.length, start + factor);
        for (let i = start; i < end; i++) {
          const vMin = curMin[i];
          const vMax = curMax[i];
          if (vMin < mn) mn = vMin;
          if (vMax > mx) mx = vMax;
        }
        lmin[b] = mn;
        lmax[b] = mx;
      }
      size *= factor;
      this.levels.push({ size, min: lmin, max: lmax });
      curMin = lmin;
      curMax = lmax;
    }
  }

  /**
   * Return min/max buckets covering [start, end).
   * `pixels` is the target number of columns.
   */
  query(start: number, end: number, pixels: number): DecimatedSlice {
    const a = Math.max(0, Math.min(this.length, Math.floor(start)));
    const b = Math.max(a, Math.min(this.length, Math.ceil(end)));
    const span = b - a;
    const target = Math.max(1, Math.min(pixels, span));
    if (span === 0) {
      return { min: new Float32Array(0), max: new Float32Array(0), bucketSize: 1, start: a, count: 0 };
    }
    // Finest pyramid level with buckets <= samples per pixel.
    const samplesPerPixel = span / target;
    let level: PyramidLevel | null = null;
    for (const l of this.levels) {
      if (l.size <= samplesPerPixel) level = l;
      else break;
    }
    if (!level) {
      // Zoomed in: return raw samples one bucket per sample.
      const count = Math.min(span, Math.ceil(target));
      const step = span / count;
      const min = new Float32Array(count);
      const max = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const s = a + Math.floor(i * step);
        const e = Math.min(b, a + Math.ceil((i + 1) * step));
        let mn = Infinity;
        let mx = -Infinity;
        for (let k = s; k < e; k++) {
          const v = this.raw[k];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        min[i] = mn;
        max[i] = mx;
      }
      return { min, max, bucketSize: 1, start: a, count };
    }
    const first = Math.floor(a / level.size);
    const last = Math.min(level.min.length, Math.ceil(b / level.size));
    const count = last - first;
    return {
      min: level.min.subarray(first, last),
      max: level.max.subarray(first, last),
      bucketSize: level.size,
      start: first * level.size,
      count,
    };
  }
}

/** Simple max-per-bucket decimation for spectra. */
export function maxDecimate(values: ArrayLike<number>, start: number, end: number, buckets: number): Float32Array {
  const out = new Float32Array(Math.max(1, buckets));
  const span = Math.max(1, end - start);
  for (let b = 0; b < out.length; b++) {
    const s = start + Math.floor((b * span) / out.length);
    const e = start + Math.floor(((b + 1) * span) / out.length);
    let mx = -Infinity;
    for (let i = s; i < Math.max(s + 1, e); i++) if (values[i] > mx) mx = values[i];
    out[b] = mx;
  }
  return out;
}
