/** Window functions for spectral analysis. */

export type WindowName = 'rect' | 'hann' | 'hamming' | 'blackman' | 'flattop';

export const WINDOW_NAMES: WindowName[] = ['rect', 'hann', 'hamming', 'blackman', 'flattop'];

export function windowValues(name: WindowName, n: number): Float64Array {
  const w = new Float64Array(n);
  if (n <= 1) {
    w.fill(1);
    return w;
  }
  const d = n - 1;
  for (let i = 0; i < n; i++) {
    const x = (2 * Math.PI * i) / d;
    switch (name) {
      case 'rect':
        w[i] = 1;
        break;
      case 'hann':
        w[i] = 0.5 - 0.5 * Math.cos(x);
        break;
      case 'hamming':
        w[i] = 0.54 - 0.46 * Math.cos(x);
        break;
      case 'blackman':
        w[i] = 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
        break;
      case 'flattop':
        w[i] =
          0.21557895 -
          0.41663158 * Math.cos(x) +
          0.277263158 * Math.cos(2 * x) -
          0.083578947 * Math.cos(3 * x) +
          0.006947368 * Math.cos(4 * x);
        break;
    }
  }
  return w;
}

/** Coherent gain: mean of the window (amplitude correction factor). */
export function coherentGain(w: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += w[i];
  return s / w.length;
}

/** Equivalent noise bandwidth in bins. */
export function enbw(w: ArrayLike<number>): number {
  let s = 0;
  let s2 = 0;
  for (let i = 0; i < w.length; i++) {
    s += w[i];
    s2 += w[i] * w[i];
  }
  return (w.length * s2) / (s * s);
}

/** Main-lobe half width in bins (used to exclude signal bins from noise). */
export function mainLobeHalfWidth(name: WindowName): number {
  switch (name) {
    case 'rect':
      return 1;
    case 'hann':
      return 2;
    case 'hamming':
      return 2;
    case 'blackman':
      return 3;
    case 'flattop':
      return 5;
  }
}
