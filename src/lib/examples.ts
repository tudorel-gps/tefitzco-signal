import { gaussian, mulberry32 } from './math';
import { ChannelData, Waveform } from './types';

export type ExampleId = 'sine' | 'square' | 'noisySine' | 'rcStep' | 'distortedSine';

export interface ExampleSignal {
  id: ExampleId;
  waveform: Waveform;
}

interface ExampleOptions {
  sampleRate?: number;
  cycles?: number;
}

function makeWaveform(id: ExampleId, samples: Float32Array, sampleRate: number, label: string): Waveform {
  const channel: ChannelData = { id: 'CH1', label, unit: 'V', samples };
  return {
    time: { kind: 'uniform', t0: 0, dt: 1 / sampleRate, n: samples.length },
    channels: [channel],
    sampleRate,
    sourceName: `example-${id}`,
    format: 'example',
    meta: { example: id },
  };
}

/** Synthetic example signals shipped with the tool (no user data). */
export function generateExample(id: ExampleId, opts: ExampleOptions = {}): ExampleSignal {
  const sampleRate = opts.sampleRate ?? 100_000;
  const cycles = opts.cycles ?? 100;
  const f = 1000;
  const duration = cycles / f;
  const n = Math.round(duration * sampleRate);
  const samples = new Float32Array(n);
  const rng = mulberry32(42);

  switch (id) {
    case 'sine':
      for (let i = 0; i < n; i++) samples[i] = Math.sin(2 * Math.PI * f * (i / sampleRate));
      return { id, waveform: makeWaveform(id, samples, sampleRate, 'Sine 1 kHz') };
    case 'square':
      for (let i = 0; i < n; i++) samples[i] = Math.sin(2 * Math.PI * f * (i / sampleRate)) >= 0 ? 1 : -1;
      return { id, waveform: makeWaveform(id, samples, sampleRate, 'Square 1 kHz') };
    case 'noisySine': {
      const noiseRms = Math.SQRT1_2 / 100; // 40 dB below a unit sine
      for (let i = 0; i < n; i++) samples[i] = Math.sin(2 * Math.PI * f * (i / sampleRate)) + noiseRms * gaussian(rng);
      return { id, waveform: makeWaveform(id, samples, sampleRate, 'Sine + noise') };
    }
    case 'rcStep': {
      const rc = 1e-3;
      const t0 = duration * 0.1;
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        samples[i] = t < t0 ? 0 : 1 - Math.exp(-(t - t0) / rc);
      }
      return { id, waveform: makeWaveform(id, samples, sampleRate, 'RC step') };
    }
    case 'distortedSine':
      for (let i = 0; i < n; i++) {
        const t = i / sampleRate;
        samples[i] =
          Math.sin(2 * Math.PI * f * t) +
          0.2 * Math.sin(2 * Math.PI * 3 * f * t) +
          0.1 * Math.sin(2 * Math.PI * 5 * f * t + 0.5);
      }
      return { id, waveform: makeWaveform(id, samples, sampleRate, 'Distorted sine') };
  }
}

export const EXAMPLE_IDS: ExampleId[] = ['sine', 'square', 'noisySine', 'rcStep', 'distortedSine'];
