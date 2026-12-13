/** Deterministic signal generators shared by the tests. */

export function sine(fs: number, f: number, amp: number, n: number, phase = 0): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * f * i) / fs + phase);
  return out;
}

export function square(fs: number, f: number, amp: number, n: number, duty = 0.5): Float64Array {
  const out = new Float64Array(n);
  const period = fs / f;
  for (let i = 0; i < n; i++) {
    const phase = (i % period) / period;
    out[i] = phase < duty ? amp : -amp;
  }
  return out;
}

export function rcStep(fs: number, rc: number, t0: number, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    out[i] = t < t0 ? 0 : 1 - Math.exp(-(t - t0) / rc);
  }
  return out;
}
