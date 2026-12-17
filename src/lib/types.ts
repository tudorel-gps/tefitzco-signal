/** Core data model shared by parsers, analysis and the UI. */

export type TimeBase =
  | { kind: 'uniform'; t0: number; dt: number; n: number }
  | { kind: 'explicit'; t: Float64Array };

export interface ChannelData {
  /** Stable id, e.g. "CH1" or "L". */
  id: string;
  /** Human readable label shown in the legend. */
  label: string;
  /** Base unit, e.g. "V", "A", "Pa". */
  unit: string;
  samples: Float32Array;
}

export interface Waveform {
  time: TimeBase;
  channels: ChannelData[];
  sampleRate: number | null;
  sourceName: string;
  /** Parser/format id, e.g. "rigol-csv", "wav". */
  format: string;
  meta: Record<string, string>;
}

export function timeLength(time: TimeBase): number {
  return time.kind === 'uniform' ? time.n : time.t.length;
}

export function timeAt(time: TimeBase, i: number): number {
  return time.kind === 'uniform' ? time.t0 + i * time.dt : time.t[i];
}

/** Materialise the time axis as doubles (used by analysis code). */
export function timeArray(time: TimeBase): Float64Array {
  if (time.kind === 'explicit') return time.t;
  const out = new Float64Array(time.n);
  for (let i = 0; i < time.n; i++) out[i] = time.t0 + i * time.dt;
  return out;
}

/**
 * Build a compact time base: if the timestamps are evenly spaced (within a
 * small relative tolerance) store only t0/dt, otherwise keep the array.
 */
export function makeTimeBase(times: Float64Array): TimeBase {
  const n = times.length;
  if (n < 2) return { kind: 'uniform', t0: times[0] ?? 0, dt: 0, n };
  const span = times[n - 1] - times[0];
  const dt = span / (n - 1);
  const tol = Math.max(Math.abs(dt) * 1e-6, 1e-15);
  let mismatches = 0;
  for (let i = 1; i < n; i++) {
    if (Math.abs(times[i] - times[i - 1] - dt) > tol) mismatches++;
  }
  if (mismatches === 0) return { kind: 'uniform', t0: times[0], dt, n };
  // Oscilloscope exports often print timestamps with only a few significant
  // digits, so many consecutive samples share one timestamp. If the sequence
  // never goes backwards and repeats a lot, the sampling really is uniform.
  let nonDecreasing = true;
  let repeats = 0;
  for (let i = 1; i < n; i++) {
    if (times[i] < times[i - 1]) {
      nonDecreasing = false;
      break;
    }
    if (times[i] === times[i - 1]) repeats++;
  }
  if (nonDecreasing && span > 0 && repeats > n * 0.2) return { kind: 'uniform', t0: times[0], dt, n };
  return { kind: 'explicit', t: times };
}

export function sampleRateOf(time: TimeBase): number | null {
  if (time.kind !== 'uniform' || time.dt === 0) return null;
  return 1 / Math.abs(time.dt);
}

/** Materialise a channel as Float64Array for numeric analysis. */
export function channelToF64(ch: ChannelData): Float64Array {
  const out = new Float64Array(ch.samples.length);
  for (let i = 0; i < ch.samples.length; i++) out[i] = ch.samples[i];
  return out;
}

/** Longest common length of time base and channels. */
export function commonLength(wf: Waveform): number {
  let n = timeLength(wf.time);
  for (const ch of wf.channels) n = Math.min(n, ch.samples.length);
  return n;
}
