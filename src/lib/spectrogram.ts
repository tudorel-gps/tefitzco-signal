import { fft } from './fft';
import { nextPow2 } from './math';
import { coherentGain, windowValues, WindowName } from './windows';

export interface SpectrogramOptions {
  fftSize?: number;
  overlap?: number; // 0..0.95
  window?: WindowName;
  maxFrames?: number;
}

export interface Spectrogram {
  /** frames x bins magnitudes (linear, amplitude corrected). */
  data: Float32Array;
  frames: number;
  bins: number;
  fftSize: number;
  hop: number;
  sampleRate: number;
  times: Float64Array;
  freqs: Float64Array;
  minDb: number;
  maxDb: number;
}

/** Short-time Fourier transform magnitude (linear amplitude). */
export function computeSpectrogram(
  samples: ArrayLike<number>,
  sampleRate: number,
  opts: SpectrogramOptions = {},
): Spectrogram {
  const windowName = opts.window ?? 'hann';
  const fftSize = Math.max(32, Math.round(opts.fftSize ?? 1024));
  if (!(sampleRate > 0)) throw new Error('stft-bad-rate');
  const overlap = Math.min(0.95, Math.max(0, opts.overlap ?? 0.5));
  const hop = Math.max(1, Math.round(fftSize * (1 - overlap)));
  const w = windowValues(windowName, fftSize);
  const cg = coherentGain(w);
  const sumW = cg * fftSize;
  const n = samples.length;
  const maxFrames = opts.maxFrames ?? 2048;
  const frames = Math.min(maxFrames, Math.max(0, Math.floor((n - fftSize) / hop) + 1));

  let nfft = fftSize;
  if ((nfft & (nfft - 1)) !== 0) nfft = nextPow2(nfft);
  const bins = nfft / 2;
  const data = new Float32Array(frames * bins);
  const times = new Float64Array(frames);
  const freqs = new Float64Array(bins);

  for (let k = 0; k < bins; k++) freqs[k] = (k * sampleRate) / nfft;

  let minDb = Infinity;
  let maxDb = -Infinity;
  for (let f = 0; f < frames; f++) {
    const offset = f * hop;
    times[f] = offset / sampleRate;
    const re = new Float64Array(nfft);
    const im = new Float64Array(nfft);
    for (let i = 0; i < fftSize && offset + i < n; i++) re[i] = samples[offset + i] * w[i];
    fft(re, im);
    for (let k = 0; k < bins; k++) {
      const mag = (2 * Math.hypot(re[k], im[k])) / sumW;
      data[f * bins + k] = mag;
      const db = 20 * Math.log10(Math.max(mag, 1e-12));
      if (db < minDb) minDb = db;
      if (db > maxDb) maxDb = db;
    }
  }
  if (!Number.isFinite(minDb)) {
    minDb = -120;
    maxDb = 0;
  }
  return { data, frames, bins, fftSize, hop, sampleRate, times, freqs, minDb, maxDb };
}
