import { PlotSeries, PlotSpec, PlotTick } from '../lib/export/plot';
import { formatSi } from '../lib/si';
import { Spectrum } from '../lib/spectrum';
import { t } from './i18n';
import { niceTicks } from './time-chart';

export interface SpectrumViewOptions {
  db: boolean;
  logX: boolean;
}

const MARGINS = { l: 68, r: 20, t: 26, b: 46 };

export class SpectrumChart {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  spectrum: Spectrum | null = null;
  options: SpectrumViewOptions = { db: false, logX: false };
  channelLabel = 'CH1';
  private width = 0;
  private height = 0;
  private dpr = 1;
  private observer: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas-2d-unavailable');
    this.ctx = ctx;
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => {
        this.resize();
        this.draw();
      });
      this.observer.observe(canvas.parentElement ?? canvas);
    }
  }

  dispose(): void {
    this.observer?.disconnect();
  }

  setSpectrum(s: Spectrum | null, options?: Partial<SpectrumViewOptions>, channelLabel?: string): void {
    this.spectrum = s;
    if (options) this.options = { ...this.options, ...options };
    if (channelLabel) this.channelLabel = channelLabel;
    this.draw();
  }

  private plotRect() {
    return {
      x: MARGINS.l,
      y: MARGINS.t,
      w: Math.max(10, this.width - MARGINS.l - MARGINS.r),
      h: Math.max(10, this.height - MARGINS.t - MARGINS.b),
    };
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    this.width = parent?.clientWidth || this.canvas.clientWidth || 800;
    this.height = parent?.clientHeight || this.canvas.clientHeight || 420;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private domains(): { fMin: number; fMax: number; yMin: number; yMax: number } {
    const s = this.spectrum!;
    const fMax = s.sampleRate / 2;
    const fMin = this.options.logX ? Math.max(s.freqs[1] || 1, fMax / 1e6) : 0;
    if (this.options.db) {
      let maxDb = -Infinity;
      for (let k = 1; k < s.db.length; k++) maxDb = Math.max(maxDb, s.db[k]);
      const top = Math.ceil(maxDb / 10) * 10;
      return { fMin, fMax, yMin: Math.max(-170, top - 120), yMax: top };
    }
    let maxA = 0;
    for (let k = 1; k < s.amplitude.length; k++) maxA = Math.max(maxA, s.amplitude[k]);
    return { fMin, fMax, yMin: 0, yMax: maxA > 0 ? maxA * 1.06 : 1 };
  }

  private columnPoints(rect: { x: number; w: number }, d: { fMin: number; fMax: number }, pixels: number): Float32Array {
    const s = this.spectrum!;
    const out = new Float32Array(pixels * 2);
    const log = this.options.logX;
    const fToX = (f: number) => {
      if (log) {
        const a = Math.log10(Math.max(d.fMin, f));
        const b = Math.log10(d.fMax);
        return rect.x + ((a - Math.log10(d.fMin)) / (b - Math.log10(d.fMin))) * rect.w;
      }
      return rect.x + ((f - 0) / d.fMax) * rect.w;
    };
    const xToF = (x: number) => {
      const frac = (x - rect.x) / rect.w;
      if (log) return d.fMin * (d.fMax / d.fMin) ** frac;
      return frac * d.fMax;
    };
    for (let px = 0; px < pixels; px++) {
      const f0 = xToF(rect.x + px);
      const f1 = xToF(rect.x + px + 1);
      const lo = Math.min(f0, f1);
      const hi = Math.max(f0, f1);
      const k0 = Math.max(1, Math.floor((lo / s.sampleRate) * s.nfft));
      const k1 = Math.min(s.amplitude.length - 1, Math.ceil((hi / s.sampleRate) * s.nfft));
      let best = -Infinity;
      for (let k = k0; k <= k1; k++) {
        const v = this.options.db ? s.db[k] : s.amplitude[k];
        if (v > best) best = v;
      }
      if (!Number.isFinite(best)) best = this.options.db ? -170 : 0;
      out[px * 2] = fToX(lo);
      out[px * 2 + 1] = best;
    }
    return out;
  }

  private xTicks(fMin: number, fMax: number, count: number): number[] {
    if (!this.options.logX) return niceTicks(fMin, fMax, count).filter((v) => v > 0);
    const out: number[] = [];
    const start = Math.floor(Math.log10(Math.max(1, fMin)));
    const end = Math.ceil(Math.log10(fMax));
    for (let e = start; e <= end; e++) {
      for (const m of [1, 2, 5]) {
        const v = m * 10 ** e;
        if (v >= fMin && v <= fMax) out.push(v);
      }
    }
    return out;
  }

  draw(): void {
    if (!this.width || !this.height) this.resize();
    const ctx = this.ctx;
    const dark = document.documentElement.dataset.theme === 'dark';
    const cssVar = (name: string, fallback: string) => getComputedStyle(this.canvas).getPropertyValue(name).trim() || fallback;
    const bg = cssVar('--chart-bg', dark ? '#111827' : '#ffffff');
    const fg = cssVar('--fg', dark ? '#e5e7eb' : '#111827');
    const muted = cssVar('--muted', dark ? '#9ca3af' : '#6b7280');
    const grid = cssVar('--grid', dark ? '#1f2937' : '#e5e7eb');
    const border = cssVar('--border', dark ? '#374151' : '#d1d5db');
    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.spectrum) {
      ctx.fillStyle = muted;
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('ui.noSpectrum'), this.width / 2, this.height / 2);
      ctx.restore();
      return;
    }
    const p = this.plotRect();
    const d = this.domains();
    const yOf = (v: number) => p.y + p.h - ((v - d.yMin) / Math.max(1e-30, d.yMax - d.yMin)) * p.h;
    const xOf = (f: number) => {
      if (this.options.logX) {
        return p.x + ((Math.log10(Math.max(d.fMin, f)) - Math.log10(d.fMin)) / (Math.log10(d.fMax) - Math.log10(d.fMin))) * p.w;
      }
      return p.x + (f / d.fMax) * p.w;
    };

    ctx.font = '11px system-ui, sans-serif';
    for (const tv of this.xTicks(d.fMin, d.fMax, Math.round(p.w / 100))) {
      const x = xOf(tv);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x, p.y + p.h);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(formatSi(tv, 'Hz', 3), x, p.y + p.h + 16);
    }
    for (const vv of niceTicks(d.yMin, d.yMax, Math.round(p.h / 50))) {
      const y = yOf(vv);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(p.x, y);
      ctx.lineTo(p.x + p.w, y);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'right';
      ctx.fillText(this.options.db ? `${vv.toFixed(0)} dB` : formatSi(vv, '', 3), p.x - 8, y + 4);
    }
    ctx.strokeStyle = border;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(`${t('ui.frequency')} (Hz)`, p.x + p.w / 2, p.y + p.h + 34);
    ctx.save();
    ctx.translate(16, p.y + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(this.options.db ? `${t('ui.amplitudeAxis')} (dB)` : `${t('ui.amplitudeAxis')} (${this.spectrum ? 'V' : ''})`, 0, 0);
    ctx.restore();

    const pixels = Math.max(32, Math.round(p.w));
    const pts = this.columnPoints(p, d, pixels);
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < pixels; i++) {
      const x = pts[i * 2];
      const y = yOf(pts[i * 2 + 1]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Peak and harmonic markers.
    const peakX = xOf(this.spectrum.peak.freq);
    const peakY = yOf(this.options.db ? 20 * Math.log10(Math.max(1e-15, this.spectrum.peak.amplitude)) : this.spectrum.peak.amplitude);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(peakX, peakY, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = '10px system-ui, sans-serif';
    ctx.fillText(formatSi(this.spectrum.peak.freq, 'Hz'), Math.min(peakX + 6, p.x + p.w - 70), Math.max(p.y + 12, peakY - 8));
    ctx.fillStyle = '#16a34a';
    for (const h of this.spectrum.harmonics) {
      const x = xOf(h.freq);
      if (x < p.x || x > p.x + p.w) continue;
      const y = yOf(this.options.db ? 20 * Math.log10(Math.max(1e-15, h.amplitude)) : h.amplitude);
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Legend.
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x + 10, p.y + 12);
    ctx.lineTo(p.x + 30, p.y + 12);
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.fillText(`${this.channelLabel} · ${this.spectrum.window}`, p.x + 36, p.y + 16);
    ctx.restore();
  }

  toPlotSpec(): PlotSpec | null {
    if (!this.spectrum) return null;
    const width = 960;
    const height = 560;
    const margins = { l: 80, r: 24, t: 52, b: 62 };
    const plot = { x: margins.l, y: margins.t, width: width - margins.l - margins.r, height: height - margins.t - margins.b };
    const d = this.domains();
    const yOf = (v: number) => plot.y + plot.height - ((v - d.yMin) / Math.max(1e-30, d.yMax - d.yMin)) * plot.height;
    const xOf = (f: number) => {
      if (this.options.logX) {
        return plot.x + ((Math.log10(Math.max(d.fMin, f)) - Math.log10(d.fMin)) / (Math.log10(d.fMax) - Math.log10(d.fMin))) * plot.width;
      }
      return plot.x + (f / d.fMax) * plot.width;
    };
    const pts = this.columnPoints({ x: plot.x, w: plot.width }, d, Math.round(plot.width));
    const points: number[] = [];
    for (let i = 0; i < pts.length; i += 2) points.push(pts[i], yOf(pts[i + 1]));
    const series: PlotSeries[] = [{ label: `${this.channelLabel} · ${this.spectrum.window}`, color: '#2563eb', points }];
    const xTicks: PlotTick[] = this.xTicks(d.fMin, d.fMax, 8).map((v) => ({ pos: xOf(v), label: formatSi(v, 'Hz', 3) }));
    const yTicks: PlotTick[] = niceTicks(d.yMin, d.yMax, 8).map((v) => ({
      pos: yOf(v),
      label: this.options.db ? `${v.toFixed(0)} dB` : formatSi(v, '', 3),
    }));
    return {
      width,
      height,
      background: '#ffffff',
      foreground: '#111827',
      grid: '#e5e7eb',
      plot,
      title: `${t('ui.spectrum')} · ${this.channelLabel}`,
      subtitle: `${formatSi(this.spectrum.sampleRate / 2, 'Hz')} ${t('ui.duration')} · ${this.spectrum.window}`,
      xLabel: `${t('ui.frequency')} (Hz)`,
      yLabel: this.options.db ? `${t('ui.amplitudeAxis')} (dB)` : t('ui.amplitudeAxis'),
      xTicks,
      yTicks,
      series,
      legend: true,
      footer: 'Tefitzco SIGNAL',
    };
  }
}
