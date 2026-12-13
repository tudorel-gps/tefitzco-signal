import { fft } from './fft';
import { nextPow2 } from './math';
import { WindowName, windowValues } from './windows';

export type FilterKind = 'lowpass' | 'highpass' | 'bandpass' | 'bandstop';
export type FilterImplementation = 'fir' | 'iir';

export interface FilterOptions {
  kind: FilterKind;
  /** Lower cutoff (lowpass/highpass/bandpass/bandstop), Hz. */
  cutoff: number;
  /** Upper cutoff for band filters, Hz. */
  cutoff2?: number;
  implementation: FilterImplementation;
  /** FIR taps (odd), default 101. */
  taps?: number;
  firWindow?: WindowName;
  /** IIR Butterworth order (even, 2..8), default 4. */
  order?: number;
  zeroPhase?: boolean;
}

export interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export interface FilterDesign {
  kind: FilterKind;
  implementation: FilterImplementation;
  fir?: Float64Array;
  sections?: Biquad[];
  sampleRate: number;
}

interface Complex {
  re: number;
  im: number;
}

const cadd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
const csub = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
const cmul = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const cdiv = (a: Complex, b: Complex): Complex => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
const csqrt = (a: Complex): Complex => {
  const r = Math.hypot(a.re, a.im);
  const re = Math.sqrt(Math.max(0, (r + a.re) / 2));
  const im = Math.sign(a.im || 1) * Math.sqrt(Math.max(0, (r - a.re) / 2));
  return { re, im };
};

const sinc = (x: number): number => (Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

/** Windowed-sinc FIR design. Cutoffs in Hz. */
export function designFir(
  kind: FilterKind,
  cutoff: number,
  cutoff2: number | undefined,
  taps: number,
  windowName: WindowName,
  fs: number,
): Float64Array {
  let ntaps = Math.max(3, Math.round(taps));
  if (ntaps % 2 === 0) ntaps++;
  const m = ntaps - 1;
  const center = m / 2;
  const w = windowValues(windowName, ntaps);
  const nyq = fs / 2;
  const f1 = Math.max(1e-9, Math.min(nyq * 0.999, cutoff)) / fs;
  const f2 = Math.max(1e-9, Math.min(nyq * 0.999, cutoff2 ?? nyq * 0.5)) / fs;
  const low = (fc: number): Float64Array => {
    const h = new Float64Array(ntaps);
    for (let i = 0; i <= m; i++) {
      const x = i - center;
      h[i] = 2 * fc * sinc(2 * fc * x) * w[i];
    }
    return h;
  };
  const delta = (): Float64Array => {
    const h = new Float64Array(ntaps);
    h[Math.round(center)] = 1;
    return h;
  };
  const lp1 = low(f1);
  let h: Float64Array;
  switch (kind) {
    case 'lowpass':
      h = lp1;
      break;
    case 'highpass': {
      const d = delta();
      h = d.map((v, i) => v - lp1[i]);
      break;
    }
    case 'bandpass': {
      const lp2 = low(f2);
      h = lp2.map((v, i) => v - lp1[i]);
      break;
    }
    case 'bandstop': {
      const lp2 = low(f2);
      const d = delta();
      h = d.map((v, i) => v - (lp2[i] - lp1[i]));
      break;
    }
  }
  // Normalise the passband gain to 0 dB.
  const ref = kind === 'highpass' ? nyq * 0.999 : kind === 'bandpass' ? Math.sqrt(f1 * f2) : 0;
  const magAt = (freq: number): number => {
    const omega = (2 * Math.PI * freq) / fs;
    let re = 0;
    let im = 0;
    for (let i = 0; i < ntaps; i++) {
      re += h[i] * Math.cos(omega * i);
      im -= h[i] * Math.sin(omega * i);
    }
    return Math.hypot(re, im);
  };
  const gain = magAt(ref);
  if (gain > 0) for (let i = 0; i < ntaps; i++) h[i] /= gain;
  return h;
}

/** Butterworth Q values for a cascade of biquads (even order). */
export function butterworthQs(order: number): number[] {
  const qs: number[] = [];
  for (let k = 0; k < order / 2; k++) {
    qs.push(1 / (2 * Math.cos((Math.PI * (2 * k + 1)) / (2 * order))));
  }
  return qs;
}

/**
 * Digital Butterworth sections via bilinear transform of the analog
 * prototype. The cutoff is pre-warped, so |H| = -3 dB exactly at fc.
 */
export function designButterworth(
  kind: FilterKind,
  cutoff: number,
  cutoff2: number | undefined,
  order: number,
  fs: number,
): Biquad[] {
  const n = Math.max(2, Math.round(order / 2) * 2);
  const nyq = fs / 2;
  const f1 = Math.max(1e-6, Math.min(nyq * 0.999, cutoff));
  const f2 = Math.max(f1 * 1.0001, Math.min(nyq * 0.999, cutoff2 ?? f1 * 2));
  const w1 = 2 * fs * Math.tan((Math.PI * f1) / fs);
  const w2 = 2 * fs * Math.tan((Math.PI * f2) / fs);
  const omega0 = Math.sqrt(w1 * w2);
  const bandwidth = w2 - w1;

  const poles: Complex[] = [];
  for (let k = 0; k < n; k++) {
    const ang = (Math.PI * (2 * k + n + 1)) / (2 * n);
    const p: Complex = { re: Math.cos(ang), im: Math.sin(ang) };
    if (kind === 'lowpass') {
      poles.push({ re: p.re * w1, im: p.im * w1 });
    } else if (kind === 'highpass') {
      const q = cdiv({ re: w1, im: 0 }, p);
      poles.push(q);
    } else if (kind === 'bandpass') {
      const bp = { re: bandwidth * p.re, im: bandwidth * p.im };
      const disc = csqrt(csub(cmul(bp, bp), { re: 4 * omega0 * omega0, im: 0 }));
      poles.push(cmul({ re: 0.5, im: 0 }, cadd(bp, disc)));
      poles.push(cmul({ re: 0.5, im: 0 }, csub(bp, disc)));
    } else {
      const disc = csqrt(csub({ re: bandwidth * bandwidth, im: 0 }, cmul({ re: 4 * omega0 * omega0, im: 0 }, cmul(p, p))));
      poles.push(cdiv(cadd({ re: bandwidth, im: 0 }, disc), { re: 2 * p.re, im: 2 * p.im }));
      poles.push(cdiv(csub({ re: bandwidth, im: 0 }, disc), { re: 2 * p.re, im: 2 * p.im }));
    }
  }

  // Bilinear transform s -> z.
  const k2 = 2 * fs;
  const digital = poles.map((s) => cdiv({ re: k2 + s.re, im: s.im }, { re: k2 - s.re, im: -s.im }));

  // Digital zeros per section type.
  const z0 = cdiv({ re: k2, im: omega0 }, { re: k2, im: -omega0 });

  // Pair conjugate poles into biquads.
  const sections: Biquad[] = [];
  const used = new Array(digital.length).fill(false);
  for (let i = 0; i < digital.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    let j = -1;
    for (let k = i + 1; k < digital.length; k++) {
      if (!used[k] && Math.abs(digital[k].re - digital[i].re) < 1e-6 && Math.abs(digital[k].im + digital[i].im) < 1e-6) {
        j = k;
        break;
      }
    }
    if (j < 0) {
      // Real pole: keep the section first order.
      const p = digital[i];
      sections.push({ b0: 1, b1: 0, b2: 0, a1: -p.re, a2: 0 });
      continue;
    }
    used[j] = true;
    const p = digital[i];
    const q = digital[j];
    const a1 = -(p.re + q.re);
    const a2 = p.re * q.re - p.im * q.im;
    let b: [number, number, number];
    switch (kind) {
      case 'lowpass':
        b = [1, 2, 1];
        break;
      case 'highpass':
        b = [1, -2, 1];
        break;
      case 'bandpass':
        b = [1, 0, -1];
        break;
      case 'bandstop':
        b = [1, -2 * z0.re, z0.re * z0.re + z0.im * z0.im];
        break;
    }
    sections.push({ b0: b[0], b1: b[1], b2: b[2], a1, a2 });
  }

  // Normalise passband gain to 0 dB at a reference frequency.
  const refHz = kind === 'highpass' ? nyq * 0.999 : kind === 'bandpass' ? Math.sqrt(f1 * f2) : kind === 'bandstop' ? (f1 > 1 ? f1 / 2 : nyq * 0.999) : 0;
  const mag = Math.max(1e-12, biquadCascadeMagnitude(sections, fs, refHz));
  const s0 = sections[0];
  s0.b0 /= mag;
  s0.b1 /= mag;
  s0.b2 /= mag;
  return sections;
}

function biquadMagnitude(s: Biquad, fs: number, freq: number): number {
  const w = (2 * Math.PI * freq) / fs;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  const nr = s.b0 + s.b1 * c1 + s.b2 * c2;
  const ni = -(s.b1 * s1 + s.b2 * s2);
  const dr = 1 + s.a1 * c1 + s.a2 * c2;
  const di = -(s.a1 * s1 + s.a2 * s2);
  return Math.hypot(nr, ni) / Math.max(1e-15, Math.hypot(dr, di));
}

export function biquadCascadeMagnitude(sections: Biquad[], fs: number, freq: number): number {
  let m = 1;
  for (const s of sections) m *= biquadMagnitude(s, fs, freq);
  return m;
}

export function biquadCascadeDb(sections: Biquad[], fs: number, freq: number): number {
  return 20 * Math.log10(Math.max(1e-15, biquadCascadeMagnitude(sections, fs, freq)));
}

/** FIR magnitude response in dB at a frequency. */
export function firResponseDb(h: Float64Array, fs: number, freq: number): number {
  const w = (2 * Math.PI * freq) / fs;
  let re = 0;
  let im = 0;
  for (let i = 0; i < h.length; i++) {
    re += h[i] * Math.cos(w * i);
    im -= h[i] * Math.sin(w * i);
  }
  return 20 * Math.log10(Math.max(1e-15, Math.hypot(re, im)));
}

/** Direct-form II transposed biquad cascade. */
export function applyBiquadSections(input: Float32Array, sections: Biquad[], reverse = false): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  let x = input;
  if (reverse) {
    x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = input[n - 1 - i];
  }
  for (let i = 0; i < n; i++) out[i] = x[i];
  for (const s of sections) {
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < n; i++) {
      const x0 = out[i];
      const y = s.b0 * x0 + z1;
      z1 = s.b1 * x0 - s.a1 * y + z2;
      z2 = s.b2 * x0 - s.a2 * y;
      out[i] = y;
    }
  }
  if (reverse) {
    const back = new Float32Array(n);
    for (let i = 0; i < n; i++) back[i] = out[n - 1 - i];
    return back;
  }
  return out;
}

/** Direct convolution, or FFT overlap-add for long signals. */
export function convolve(input: Float32Array, h: Float64Array): Float32Array {
  const n = input.length;
  const m = h.length;
  if (n === 0) return new Float32Array(0);
  if (n * m <= 2e7) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let acc = 0;
      const jmax = Math.min(m, i + 1);
      for (let j = 0; j < jmax; j++) acc += h[j] * input[i - j];
      out[i] = acc;
    }
    return out;
  }
  const block = 65536;
  const nfft = nextPow2(block + m - 1);
  const hr = new Float64Array(nfft);
  const hi = new Float64Array(nfft);
  for (let i = 0; i < m; i++) hr[i] = h[i];
  fft(hr, hi);
  const out = new Float32Array(n + m - 1);
  const xr = new Float64Array(nfft);
  const xi = new Float64Array(nfft);
  for (let offset = 0; offset < n; offset += block) {
    const size = Math.min(block, n - offset);
    xr.fill(0);
    xi.fill(0);
    for (let i = 0; i < size; i++) xr[i] = input[offset + i];
    fft(xr, xi);
    for (let i = 0; i < nfft; i++) {
      const re = xr[i] * hr[i] - xi[i] * hi[i];
      const im = xr[i] * hi[i] + xi[i] * hr[i];
      xr[i] = re;
      xi[i] = im;
    }
    fft(xr, xi, true);
    for (let i = 0; i < nfft && offset + i < out.length; i++) out[offset + i] += xr[i];
  }
  return out.subarray(0, n);
}

/** Odd-reflection padding used by zero-phase filtering. */
function padOdd(x: Float32Array, pad: number): Float32Array {
  const n = x.length;
  if (n < 2 || pad <= 0) return x;
  const p = Math.min(pad, n - 1);
  const out = new Float32Array(n + 2 * p);
  for (let i = 0; i < p; i++) out[i] = 2 * x[0] - x[p - i];
  out.set(x, p);
  for (let i = 0; i < p; i++) out[p + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  return out;
}

/** Zero-phase filtering: forward, reverse, forward, reverse. */
export function filtfiltBiquads(input: Float32Array, sections: Biquad[]): Float32Array {
  const pad = Math.min(input.length - 1, 3 * sections.length * 2 + 8);
  const padded = padOdd(input, pad);
  const fwd = applyBiquadSections(padded, sections);
  const rev = new Float32Array(fwd.length);
  for (let i = 0; i < fwd.length; i++) rev[i] = fwd[fwd.length - 1 - i];
  const fwd2 = applyBiquadSections(rev, sections);
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = fwd2[fwd2.length - 1 - (i + pad)];
  return out;
}

export function filtfiltFir(input: Float32Array, h: Float64Array): Float32Array {
  const pad = Math.min(input.length - 1, h.length * 3);
  const padded = padOdd(input, pad);
  const fwd = convolve(padded, h);
  const rev = new Float32Array(fwd.length);
  for (let i = 0; i < fwd.length; i++) rev[i] = fwd[fwd.length - 1 - i];
  const fwd2 = convolve(rev, h);
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = fwd2[fwd2.length - 1 - (i + pad)];
  return out;
}

export function designFilter(opts: FilterOptions, fs: number): FilterDesign {
  if (!(fs > 0)) throw new Error('filter-bad-rate');
  if (!(opts.cutoff > 0) || opts.cutoff >= fs / 2) throw new Error('filter-bad-cutoff');
  if ((opts.kind === 'bandpass' || opts.kind === 'bandstop') && !(opts.cutoff2 && opts.cutoff2 > opts.cutoff && opts.cutoff2 < fs / 2)) {
    throw new Error('filter-bad-cutoff2');
  }
  if (opts.implementation === 'fir') {
    return {
      kind: opts.kind,
      implementation: 'fir',
      fir: designFir(opts.kind, opts.cutoff, opts.cutoff2, opts.taps ?? 101, opts.firWindow ?? 'hamming', fs),
      sampleRate: fs,
    };
  }
  return {
    kind: opts.kind,
    implementation: 'iir',
    sections: designButterworth(opts.kind, opts.cutoff, opts.cutoff2, opts.order ?? 4, fs),
    sampleRate: fs,
  };
}

export function applyFilter(input: Float32Array, design: FilterDesign, zeroPhase = false): Float32Array {
  if (design.implementation === 'fir') {
    const h = design.fir!;
    return zeroPhase ? filtfiltFir(input, h) : convolve(input, h);
  }
  const sections = design.sections!;
  if (zeroPhase) return filtfiltBiquads(input, sections);
  return applyBiquadSections(input, sections);
}

/** Magnitude response in dB of a design at a frequency (single pass). */
export function designResponseDb(design: FilterDesign, freq: number): number {
  if (design.implementation === 'fir') return firResponseDb(design.fir!, design.sampleRate, freq);
  return biquadCascadeDb(design.sections!, design.sampleRate, freq);
}
