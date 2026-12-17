import { crossingIndex, median, stats, stdDev } from './math';
import { TimeBase, timeLength } from './types';

export type MeasureId =
  | 'frequency'
  | 'period'
  | 'vpp'
  | 'max'
  | 'min'
  | 'mean'
  | 'rms'
  | 'acRms'
  | 'amplitude'
  | 'riseTime'
  | 'fallTime'
  | 'dutyCycle'
  | 'pulseWidth'
  | 'overshoot'
  | 'phase'
  | 'delay';

export interface Marker {
  t: number;
  v: number;
  channel: number;
  label: string;
}

export interface Measurement {
  id: MeasureId;
  value: number;
  unit: string;
  valid: boolean;
  mean?: number;
  std?: number;
  perPeriod?: number[];
  markers: Marker[];
  detail?: Record<string, number>;
}

export interface ChannelMeasurements {
  channel: number;
  name: string;
  measures: Measurement[];
}

export interface MeasureOptions {
  /** Schmitt hysteresis as a fraction of peak-to-peak, default 0.05. */
  hysteresis?: number;
  /** Lower fraction for rise/fall time, default 0.1. */
  riseLow?: number;
  /** Upper fraction for rise/fall time, default 0.9. */
  riseHigh?: number;
  /** Cap on stored per-period values, default 10000. */
  maxPeriods?: number;
}

interface Edges {
  rising: number[];
  falling: number[];
}

function tAt(time: TimeBase, idx: number): number {
  if (time.kind === 'uniform') return time.t0 + idx * time.dt;
  const i = Math.floor(idx);
  const f = idx - i;
  const a = time.t[Math.min(i, time.t.length - 1)];
  const b = time.t[Math.min(i + 1, time.t.length - 1)];
  return a + f * (b - a);
}

function averageDt(time: TimeBase, n: number): number {
  if (time.kind === 'uniform') return time.dt;
  if (n < 2) return 0;
  return (time.t[n - 1] - time.t[0]) / (n - 1);
}

/** Schmitt-trigger crossings of the mid level, as fractional sample indices. */
export function findCrossings(values: ArrayLike<number>, mid: number, hyst: number): Edges {
  const rising: number[] = [];
  const falling: number[] = [];
  const n = values.length;
  if (n < 2) return { rising, falling };
  let state = values[0] >= mid ? 1 : -1;
  const high = mid + Math.abs(hyst);
  const low = mid - Math.abs(hyst);
  for (let i = 1; i < n; i++) {
    const v = values[i];
    if (state <= 0 && v > high) {
      rising.push(crossingIndex(values, i - 1, mid));
      state = 1;
    } else if (state >= 0 && v < low) {
      falling.push(crossingIndex(values, i - 1, mid));
      state = -1;
    }
  }
  return { rising, falling };
}

function crossingBefore(values: ArrayLike<number>, idx: number, level: number, minIdx: number): number | null {
  for (let i = Math.floor(idx); i > minIdx; i--) {
    if (values[i - 1] <= level && values[i] > level) return crossingIndex(values, i - 1, level);
  }
  return null;
}

function crossingAfter(values: ArrayLike<number>, idx: number, level: number, maxIdx: number): number | null {
  for (let i = Math.ceil(idx) + 1; i <= maxIdx; i++) {
    if (values[i - 1] < level && values[i] >= level) return crossingIndex(values, i - 1, level);
  }
  return null;
}

function crossingBeforeDown(values: ArrayLike<number>, idx: number, level: number, minIdx: number): number | null {
  for (let i = Math.floor(idx); i > minIdx; i--) {
    if (values[i - 1] >= level && values[i] < level) return crossingIndex(values, i - 1, level);
  }
  return null;
}

function crossingAfterDown(values: ArrayLike<number>, idx: number, level: number, maxIdx: number): number | null {
  for (let i = Math.ceil(idx) + 1; i <= maxIdx; i++) {
    if (values[i - 1] > level && values[i] <= level) return crossingIndex(values, i - 1, level);
  }
  return null;
}

function summarize(values: number[]): { mean: number; std: number } {
  if (!values.length) return { mean: NaN, std: NaN };
  return { mean: values.reduce((a, b) => a + b, 0) / values.length, std: stdDev(values) };
}

function maxIndex(values: ArrayLike<number>, end = values.length): number {
  let imax = 0;
  for (let i = 1; i < end; i++) if (values[i] > values[imax]) imax = i;
  return imax;
}

function minIndex(values: ArrayLike<number>, end = values.length): number {
  let imin = 0;
  for (let i = 1; i < end; i++) if (values[i] < values[imin]) imin = i;
  return imin;
}

/**
 * Automatic measurements for one channel, oscilloscope style.
 * Every period-dependent measure keeps per-period values for mean/std.
 */
export function measureChannel(
  samples: ArrayLike<number>,
  time: TimeBase,
  channel = 0,
  name = 'CH1',
  opts: MeasureOptions = {},
): ChannelMeasurements {
  const n = Math.min(samples.length, timeLength(time));
  const hystFrac = opts.hysteresis ?? 0.05;
  const riseLowFrac = opts.riseLow ?? 0.1;
  const riseHighFrac = opts.riseHigh ?? 0.9;
  const maxPeriods = opts.maxPeriods ?? 10000;
  const st = stats(samples, 0, n);
  const mid = (st.max + st.min) / 2;
  const hyst = hystFrac * st.pp;
  const edges = findCrossings(samples, mid, hyst);
  const lowLevel = st.min + riseLowFrac * st.pp;
  const highLevel = st.min + riseHighFrac * st.pp;
  const maxSpan = Math.max(2, Math.round((n / Math.max(1, edges.rising.length)) * 0.5));

  const periods: number[] = [];
  for (let i = 1; i < edges.rising.length && periods.length < maxPeriods; i++) {
    periods.push(tAt(time, edges.rising[i]) - tAt(time, edges.rising[i - 1]));
  }
  const periodStats = summarize(periods);

  const duty: number[] = [];
  const pulses: number[] = [];
  for (let i = 0; i < edges.rising.length - 1; i++) {
    const rise = edges.rising[i];
    const nextRise = edges.rising[i + 1];
    const fall = edges.falling.find((f) => f > rise && f < nextRise);
    if (fall === undefined) continue;
    const period = tAt(time, nextRise) - tAt(time, rise);
    if (period > 0) duty.push((tAt(time, fall) - tAt(time, rise)) / period);
    pulses.push(tAt(time, fall) - tAt(time, rise));
    if (duty.length >= maxPeriods) break;
  }
  const dutyStats = summarize(duty);
  const pulseStats = summarize(pulses);

  const riseTimes: number[] = [];
  const fallTimes: number[] = [];
  const overshoots: number[] = [];
  for (const rise of edges.rising) {
    const lo = crossingBefore(samples, rise, lowLevel, Math.max(0, Math.floor(rise) - maxSpan));
    const hi = crossingAfter(samples, rise, highLevel, Math.min(n - 1, Math.ceil(rise) + maxSpan));
    if (lo !== null && hi !== null && hi > lo) riseTimes.push(tAt(time, hi) - tAt(time, lo));
    const nextFall = edges.falling.find((f) => f > rise);
    const end = nextFall ?? n - 1;
    const len = end - rise;
    if (len > 4) {
      const a = Math.round(rise + len * 0.3);
      const b = Math.round(rise + len * 0.7);
      let top = 0;
      let cnt = 0;
      for (let i = a; i <= b; i++) {
        top += samples[i];
        cnt++;
      }
      top /= Math.max(1, cnt);
      const before = Math.round(rise - len * 0.4);
      const beforeEnd = Math.round(rise - len * 0.1);
      let bottom = 0;
      let cnt2 = 0;
      for (let i = Math.max(0, before); i < Math.max(0, beforeEnd); i++) {
        bottom += samples[i];
        cnt2++;
      }
      bottom /= Math.max(1, cnt2);
      let peak = -Infinity;
      for (let i = Math.max(0, Math.floor(rise)); i <= Math.min(n - 1, Math.ceil(end)); i++) peak = Math.max(peak, samples[i]);
      if (top !== bottom) overshoots.push(((peak - top) / Math.abs(top - bottom)) * 100);
    }
    if (riseTimes.length >= maxPeriods) break;
  }
  for (const fall of edges.falling) {
    const hi = crossingBeforeDown(samples, fall, highLevel, Math.max(0, Math.floor(fall) - maxSpan));
    const lo = crossingAfterDown(samples, fall, lowLevel, Math.min(n - 1, Math.ceil(fall) + maxSpan));
    if (hi !== null && lo !== null && lo > hi) fallTimes.push(tAt(time, lo) - tAt(time, hi));
    if (fallTimes.length >= maxPeriods) break;
  }
  const riseStats = summarize(riseTimes);
  const fallStats = summarize(fallTimes);
  const overshootStats = summarize(overshoots);
  // Overshoot is only meaningful for pulse-like edges: if the edges take up
  // most of the period (sine, triangle) the "settled top" has no plateau.
  const pulseLike = !Number.isFinite(periodStats.mean) || !Number.isFinite(riseStats.mean + fallStats.mean) || riseStats.mean + fallStats.mean < 0.35 * periodStats.mean;
  const overshootValue = pulseLike ? overshootStats.mean : NaN;

  const imax = maxIndex(samples, n);
  const imin = minIndex(samples, n);

  const mk = (id: MeasureId, value: number, unit: string, markers: Marker[] = [], extra: Partial<Measurement> = {}): Measurement => ({
    id,
    value,
    unit,
    valid: Number.isFinite(value),
    markers,
    ...extra,
  });
  const marker = (idx: number, label: string): Marker => ({ t: tAt(time, idx), v: samples[Math.min(n - 1, Math.max(0, Math.round(idx)))], channel, label });

  const freq = periods.length ? 1 / periodStats.mean : NaN;
  const measures: Measurement[] = [
    mk('frequency', freq, 'Hz', edges.rising.slice(0, 3).map((r) => marker(r, 'crossing')), {
      mean: periods.length ? 1 / periodStats.mean : undefined,
      std: periods.length ? Math.abs(periodStats.std / (periodStats.mean * periodStats.mean)) : undefined,
    }),
    mk('period', periods.length ? periodStats.mean : NaN, 's', [], { mean: periodStats.mean, std: periodStats.std, perPeriod: periods.slice(0, 200) }),
    mk('vpp', st.pp, '', [marker(imax, 'max'), marker(imin, 'min')]),
    mk('max', st.max, '', [marker(imax, 'max')]),
    mk('min', st.min, '', [marker(imin, 'min')]),
    mk('mean', st.mean, ''),
    mk('rms', st.rms, ''),
    mk('acRms', st.acRms, ''),
    mk('amplitude', st.pp / 2, '', [marker(imax, 'max'), marker(imin, 'min')]),
    mk('riseTime', riseStats.mean, 's', [], { mean: riseStats.mean, std: riseStats.std, perPeriod: riseTimes.slice(0, 200) }),
    mk('fallTime', fallStats.mean, 's', [], { mean: fallStats.mean, std: fallStats.std, perPeriod: fallTimes.slice(0, 200) }),
    mk('dutyCycle', duty.length ? dutyStats.mean * 100 : NaN, '%', [], { mean: dutyStats.mean * 100, std: dutyStats.std * 100, perPeriod: duty.slice(0, 200) }),
    mk('pulseWidth', pulses.length ? pulseStats.mean : NaN, 's', [], { mean: pulseStats.mean, std: pulseStats.std, perPeriod: pulses.slice(0, 200) }),
    mk('overshoot', overshootValue, '%', [], { mean: overshootValue, std: overshootStats.std }),
  ];

  // Mark the first measured edge for the time-domain measures.
  if (riseTimes.length && edges.rising.length) {
    const rise = edges.rising[0];
    const lo = crossingBefore(samples, rise, lowLevel, Math.max(0, Math.floor(rise) - maxSpan));
    const hi = crossingAfter(samples, rise, highLevel, Math.min(n - 1, Math.ceil(rise) + maxSpan));
    if (lo !== null && hi !== null) {
      measures.find((m) => m.id === 'riseTime')!.markers = [marker(lo, 'low'), marker(hi, 'high')];
    }
  }
  if (edges.rising.length && edges.falling.length) {
    measures.find((m) => m.id === 'dutyCycle')!.markers = [marker(edges.rising[0], 'rise'), marker(edges.falling[0], 'fall')];
  }

  return { channel, name, measures };
}

/** Least-squares sinusoid fit around a frequency guess (grid + refine). */
export function fitSinusoid(
  samples: ArrayLike<number>,
  sampleRate: number,
  f0: number,
  searchRel = 0.002,
  count = samples.length,
): { freq: number; amplitude: number; phase: number; residual: number } {
  const n = Math.min(count, samples.length);
  const fitAt = (f: number) => {
    const w = (2 * Math.PI * f) / sampleRate;
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    let c = 1;
    let s = 0;
    let cc = 0;
    let ss = 0;
    let cs = 0;
    let xc = 0;
    let xs = 0;
    let xx = 0;
    for (let i = 0; i < n; i++) {
      const x = samples[i];
      cc += c * c;
      ss += s * s;
      cs += c * s;
      xc += x * c;
      xs += x * s;
      xx += x * x;
      if ((i & 4095) === 4095) {
        const a = w * (i + 1);
        c = Math.cos(a);
        s = Math.sin(a);
      } else {
        const nc = c * cw - s * sw;
        s = s * cw + c * sw;
        c = nc;
      }
    }
    const det = cc * ss - cs * cs;
    if (Math.abs(det) < 1e-12) return { f, amp: 0, phase: 0, res: Infinity };
    const a = (xc * ss - xs * cs) / det;
    const b = (xs * cc - xc * cs) / det;
    const res = xx - a * xc - b * xs;
    return { f, amp: Math.hypot(a, b), phase: Math.atan2(b, a), res };
  };
  let best = { f: f0, amp: 0, phase: 0, res: Infinity };
  let lo = f0 * (1 - searchRel);
  let hi = f0 * (1 + searchRel);
  for (let pass = 0; pass < 2; pass++) {
    const steps = 41;
    for (let k = 0; k <= steps; k++) {
      const f = lo + ((hi - lo) * k) / steps;
      const r = fitAt(f);
      if (r.res < best.res) best = r;
    }
    const span = (hi - lo) / steps;
    // Parabolic refinement around the best grid point.
    const left = fitAt(Math.max(1e-9, best.f - span));
    const right = fitAt(best.f + span);
    const denom = left.res - 2 * best.res + right.res;
    if (denom > 0) {
      const delta = Math.max(-1, Math.min(1, (0.5 * (left.res - right.res)) / denom));
      const refined = fitAt(best.f + delta * span);
      if (refined.res < best.res) best = refined;
    }
    lo = Math.max(1e-9, best.f - span);
    hi = best.f + span;
  }
  return { freq: best.f, amplitude: best.amp, phase: best.phase, residual: best.res };
}

const wrapDeg = (deg: number): number => {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
};

/**
 * Phase and delay between two channels at the dominant frequency.
 * Positive phase means B lags A; delay is the corresponding time shift.
 */
export function measurePhase(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  time: TimeBase,
  opts: MeasureOptions = {},
): { phase: number; delay: number; freq: number; valid: boolean; markers: Marker[] } {
  const n = Math.min(a.length, b.length, timeLength(time));
  const st = stats(a, 0, n);
  const edges = findCrossings(a, (st.max + st.min) / 2, (opts.hysteresis ?? 0.05) * st.pp);
  if (edges.rising.length < 2) return { phase: NaN, delay: NaN, freq: NaN, valid: false, markers: [] };
  const period = (tAt(time, edges.rising[edges.rising.length - 1]) - tAt(time, edges.rising[0])) / (edges.rising.length - 1);
  const f0 = 1 / period;
  const fs = 1 / averageDt(time, n);
  const fa = fitSinusoid(a, fs, f0, 0.002, n);
  const fb = fitSinusoid(b, fs, f0, 0.002, n);
  const phase = wrapDeg(((fb.phase - fa.phase) * 180) / Math.PI);
  const delay = (phase / 360) * (1 / fa.freq);
  const t0 = tAt(time, edges.rising[0]);
  const markers: Marker[] = [
    { t: t0, v: 0, channel: 0, label: 'A' },
    { t: t0 + delay, v: 0, channel: 1, label: 'B' },
  ];
  return { phase, delay, freq: (fa.freq + fb.freq) / 2, valid: true, markers };
}

/** Median period, used by the UI to size analysis windows. */
export function medianPeriod(samples: ArrayLike<number>): number {
  const st = stats(samples);
  const edges = findCrossings(samples, (st.max + st.min) / 2, 0.05 * st.pp);
  if (edges.rising.length < 2) return NaN;
  const diffs: number[] = [];
  for (let i = 1; i < edges.rising.length; i++) diffs.push(edges.rising[i] - edges.rising[i - 1]);
  return median(diffs);
}
