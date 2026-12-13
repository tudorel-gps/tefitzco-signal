import { formatSi } from '../lib/si';
import { Spectrogram } from '../lib/spectrogram';
import { t } from './i18n';
import { niceTicks } from './time-chart';

const MARGINS = { l: 70, r: 76, t: 26, b: 46 };

const VIRIDIS: Array<[number, number, number]> = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];

function viridis(x: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, x)) * (VIRIDIS.length - 1);
  const i = Math.floor(v);
  const f = v - i;
  const a = VIRIDIS[i];
  const b = VIRIDIS[Math.min(VIRIDIS.length - 1, i + 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export class SpectrogramView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  spec: Spectrogram | null = null;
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

  setSpectrogram(spec: Spectrogram | null, channelLabel?: string): void {
    this.spec = spec;
    if (channelLabel) this.channelLabel = channelLabel;
    this.draw();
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

  draw(): void {
    if (!this.width || !this.height) this.resize();
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawInto(this.ctx, this.width, this.height, this.spec, this.channelLabel);
  }

  /** Render the heat map and axes into any 2D context. */
  drawInto(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    spec: Spectrogram | null,
    channelLabel: string,
  ): void {
    const dark = document.documentElement.dataset.theme === 'dark';
    const cssVar = (name: string, fallback: string) =>
      typeof getComputedStyle === 'function'
        ? getComputedStyle(this.canvas).getPropertyValue(name).trim() || fallback
        : fallback;
    const bg = cssVar('--chart-bg', dark ? '#111827' : '#ffffff');
    const fg = cssVar('--fg', dark ? '#e5e7eb' : '#111827');
    const muted = cssVar('--muted', dark ? '#9ca3af' : '#6b7280');
    const grid = cssVar('--grid', dark ? '#1f2937' : '#e5e7eb');
    const border = cssVar('--border', dark ? '#374151' : '#d1d5db');
    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    if (!spec || spec.frames === 0) {
      ctx.fillStyle = muted;
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('ui.noSpectrum'), width / 2, height / 2);
      ctx.restore();
      return;
    }
    const p = {
      x: MARGINS.l,
      y: MARGINS.t,
      w: Math.max(10, width - MARGINS.l - MARGINS.r),
      h: Math.max(10, height - MARGINS.t - MARGINS.b),
    };

    const off = document.createElement('canvas');
    off.width = spec.frames;
    off.height = spec.bins;
    const octx = off.getContext('2d');
    if (octx) {
      const img = octx.createImageData(spec.frames, spec.bins);
      const maxDb = spec.maxDb;
      const range = Math.max(20, Math.min(120, maxDb - spec.minDb));
      for (let f = 0; f < spec.frames; f++) {
        for (let k = 0; k < spec.bins; k++) {
          const v = spec.data[f * spec.bins + k];
          const db = 20 * Math.log10(Math.max(v, 1e-12));
          const norm = 1 - Math.max(0, Math.min(1, (db - (maxDb - range)) / range));
          const [r, g, b] = viridis(norm);
          const idx = ((spec.bins - 1 - k) * spec.frames + f) * 4;
          img.data[idx] = r;
          img.data[idx + 1] = g;
          img.data[idx + 2] = b;
          img.data[idx + 3] = 255;
        }
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, p.x, p.y, p.w, p.h);
    }

    const tMax = spec.times[spec.frames - 1] + spec.fftSize / spec.sampleRate;
    const fMax = spec.sampleRate / 2;
    ctx.font = '11px system-ui, sans-serif';
    for (const tv of niceTicks(0, tMax, Math.round(p.w / 100))) {
      const x = p.x + (tv / tMax) * p.w;
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x, p.y + p.h);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(formatSi(tv, 's', 3), x, p.y + p.h + 16);
    }
    for (const fv of niceTicks(0, fMax, Math.round(p.h / 55))) {
      const y = p.y + p.h - (fv / fMax) * p.h;
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(p.x, y);
      ctx.lineTo(p.x + p.w, y);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'right';
      ctx.fillText(formatSi(fv, 'Hz', 3), p.x - 8, y + 4);
    }
    ctx.strokeStyle = border;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(`${t('ui.time')} (s)`, p.x + p.w / 2, p.y + p.h + 34);
    ctx.save();
    ctx.translate(16, p.y + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${t('ui.frequency')} (Hz)`, 0, 0);
    ctx.restore();

    const cbX = p.x + p.w + 14;
    const cbW = 14;
    for (let i = 0; i < p.h; i++) {
      const [r, g, b] = viridis(1 - i / p.h);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(cbX, p.y + i, cbW, 1);
    }
    ctx.strokeStyle = border;
    ctx.strokeRect(cbX, p.y, cbW, p.h);
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    const maxDb = Math.round(spec.maxDb);
    const minDb = Math.round(Math.max(spec.maxDb - 120, spec.minDb));
    ctx.fillText(`${maxDb} dB`, cbX + cbW + 4, p.y + 10);
    ctx.fillText(`${minDb}`, cbX + cbW + 4, p.y + p.h - 2);
    ctx.fillStyle = fg;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(channelLabel, p.x + 8, p.y + 16);
    ctx.restore();
  }

  toPngBlob(scale = 2): Promise<Blob | null> {
    if (!this.spec) return Promise.resolve(null);
    const w = 960;
    const h = 560;
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);
    ctx.scale(scale, scale);
    this.drawInto(ctx, w, h, this.spec, this.channelLabel);
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  }
}
