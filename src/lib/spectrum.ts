import { fft, isPowerOfTwo } from './fft';
import { median } from './math';
import { mainLobeHalfWidth, WindowName, windowValues, coherentGain, enbw } from './windows';

export interface SpectrumOptions {
  window?: WindowName;
  removeDC?: boolean;
  harmonics?: number;
}

export interface Harmonic {
  order: number;
  freq: number;
  amplitude: number;
}

export interface Spectrum {
  freqs: Float64Array;
  amplitude: Float64Array;
  db: Float64Array;
  sampleRate: number;
  n: number;
  nfft: number;
  window: WindowName;
  coherentGain: number;
  enbw: number;
  peak: { freq: number; amplitude: number; bin: number };
  harmonics: Harmonic[];
  thd: number;
  thdPercent: number;
  snr: number;
  sinad: number;
  enob: number;
}

function toDb(a: number): number {
  return 20 * Math.log10(Math.max(a, 1e-15));
}

/**
 * Single-sided amplitude spectrum with window gain correction, plus the
 * classic distortion metrics. Amplitudes are in the signal's unit.
 */
export function computeSpectrum(
  samples: ArrayLike<number>,
  sampleRate: number,
  opts: SpectrumOptions = {},
): Spectrum {
  const windowName = opts.window ?? 'hann';
  const removeDC = opts.removeDC ?? true;
  const maxHarmonic = opts.harmonics ?? 10;
  const n = samples.length;
  if (n < 8) throw new Error('spectrum-too-short');
  if (!(sampleRate > 0)) throw new Error('spectrum-bad-rate');

  let mean = 0;
  if (removeDC) {
    for (let i = 0; i < n; i++) mean += samples[i];
    mean /= n;
  }
  const w = windowValues(windowName, n);
  const cg = coherentGain(w);
  const sumW = cg * n;
  const boost = enbw(w);

  let nfft = 1;
  while (nfft < n) nfft <<= 1;
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) re[i] = (samples[i] - mean) * w[i];
  fft(re, im);

  const bins = nfft / 2;
  const freqs = new Float64Array(bins + 1);
  const amplitude = new Float64Array(bins + 1);
  const db = new Float64Array(bins + 1);
  const df = sampleRate / nfft;
  for (let k = 0; k <= bins; k++) {
    freqs[k] = k * df;
    const mag = Math.hypot(re[k], im[k]);
    const scale = k === 0 || k === bins ? 1 : 2;
    amplitude[k] = (scale * mag) / sumW;
    db[k] = toDb(amplitude[k]);
  }

  // Dominant peak with parabolic interpolation on the dB scale.
  let peakBin = 1;
  for (let k = 2; k < bins; k++) if (db[k] > db[peakBin]) peakBin = k;
  let peakFreq = freqs[peakBin];
  let peakAmp = amplitude[peakBin];
  if (peakBin > 1 && peakBin < bins - 1) {
    const a = db[peakBin - 1];
    const b = db[peakBin];
    const c = db[peakBin + 1];
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-12) {
      const delta = Math.abs(a - c) < 1e-3 ? 0 : (0.5 * (a - c)) / denom;
      if (Math.abs(delta) <= 0.5) {
        peakFreq = (peakBin + delta) * df;
        peakAmp = 10 ** ((b - 0.25 * (a - c) * delta) / 20);
      }
    }
  }

  // Harmonics of the dominant frequency.
  const harmonics: Harmonic[] = [];
  const halfLobe = mainLobeHalfWidth(windowName);
  const backgroundOf = (center: number, tol: number): number => {
    const amps: number[] = [];
    const lo = Math.max(1, center - 3 * tol - halfLobe);
    const hi = Math.min(bins - 1, center + 3 * tol + halfLobe);
    for (let k = lo; k <= hi; k++) {
      if (Math.abs(k - center) <= tol + halfLobe) continue;
      amps.push(amplitude[k]);
    }
    return amps.length ? median(amps) : 0;
  };
  for (let h = 2; h <= maxHarmonic; h++) {
    const expected = h * peakFreq;
    if (expected >= sampleRate / 2 - 2 * df) break;
    const center = Math.round(expected / df);
    const tol = Math.min(Math.max(2, Math.round((0.001 * expected) / df)), Math.max(2, Math.floor(peakBin / 2)));
    let best = -1;
    let bestAmp = -1;
    for (let k = Math.max(1, center - tol); k <= Math.min(bins - 1, center + tol); k++) {
      if (amplitude[k] > bestAmp) {
        bestAmp = amplitude[k];
        best = k;
      }
    }
    if (best < 0 || bestAmp <= 0) continue;
    let amp = bestAmp;
    let freq = best * df;
    if (best > 0 && best < bins - 1) {
      const a = db[best - 1];
      const b = db[best];
      const c = db[best + 1];
      const denom = a - 2 * b + c;
      if (Math.abs(denom) > 1e-12) {
        const delta = Math.abs(a - c) < 1e-3 ? 0 : (0.5 * (a - c)) / denom;
        if (Math.abs(delta) <= 0.5) {
          amp = 10 ** ((b - 0.25 * (a - c) * delta) / 20);
          freq = (best + delta) * df;
        }
      }
    }
    // Reject peaks that are just window leakage from the fundamental.
    const bg = backgroundOf(center, tol);
    if (amp < 5 * bg && amp < 0.01 * peakAmp) continue;
    harmonics.push({ order: h, freq, amplitude: amp });
  }

  // Power bookkeeping (window noise bandwidth corrected for zero padding).
  const effectiveEnbw = boost * (nfft / n);
  let totalAc = 0;
  for (let k = 1; k < bins; k++) totalAc += (amplitude[k] * amplitude[k]) / 2;
  totalAc /= effectiveEnbw;

  const signalPower = (peakAmp * peakAmp) / 2;
  let distortionPower = 0;
  for (const h of harmonics) distortionPower += (h.amplitude * h.amplitude) / 2;
  const noisePower = Math.max(totalAc - signalPower - distortionPower, 1e-30);
  const thd = peakAmp > 0 ? Math.sqrt(2 * distortionPower) / peakAmp : NaN;
  const snr = 10 * Math.log10(signalPower / noisePower);
  const sinad = 10 * Math.log10(signalPower / (noisePower + distortionPower));
  const enob = (sinad - 1.76) / 6.02;

  return {
    freqs,
    amplitude,
    db,
    sampleRate,
    n,
    nfft,
    window: windowName,
    coherentGain: cg,
    enbw: boost,
    peak: { freq: peakFreq, amplitude: peakAmp, bin: peakBin },
    harmonics,
    thd,
    thdPercent: thd * 100,
    snr,
    sinad,
    enob,
  };
}

/** Amplitude at an arbitrary frequency via a direct windowed DFT. */
export function dftAmplitude(samples: ArrayLike<number>, sampleRate: number, freq: number, windowName: WindowName = 'hann'): { amplitude: number; phase: number } {
  const n = samples.length;
  const w = windowValues(windowName, n);
  let sumW = 0;
  for (let i = 0; i < n; i++) sumW += w[i];
  const omega = (2 * Math.PI * freq) / sampleRate;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const a = omega * i;
    const v = samples[i] * w[i];
    re += v * Math.cos(a);
    im -= v * Math.sin(a);
  }
  return { amplitude: (2 * Math.hypot(re, im)) / sumW, phase: Math.atan2(im, re) };
}

export { isPowerOfTwo };
