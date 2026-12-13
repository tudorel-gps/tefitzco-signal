import { MinMaxPyramid } from '../lib/decimate';
import { PlotMarker, PlotSeries, PlotSpec, PlotTick } from '../lib/export/plot';
import { Marker } from '../lib/measurements';
import { formatSi } from '../lib/si';
import { TimeBase, Waveform, timeAt, timeLength } from '../lib/types';
import { t } from './i18n';

export const CHANNEL_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f'];

export interface TimeChartState {
  waveform: Waveform | null;
  pyramids: MinMaxPyramid[];
  filtered: Array<Float32Array | null>;
  filteredPyramids: Array<MinMaxPyramid | null>;
  visible: boolean[];
  showFiltered: boolean;
  t0: number;
  t1: number;
  cursorA: number | null;
  cursorB: number | null;
  cursorHA: number | null;
  cursorHB: number | null;
  markers: Marker[];
}

export interface ChartReadout {
  tA: number | null;
  tB: number | null;
  dt: number | null;
  invDt: number | null;
  vA: number | null;
  vB: number | null;
  dv: number | null;
  valuesA: number[];
  valuesB: number[];
}

interface Margins {
  l: number;
  r: number;
  t: number;
  b: number;
}

const MARGINS: Margins = { l: 64, r: 18, t: 26, b: 46 };

export function niceTicks(min: number, max: number, target = 6): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const first = Math.ceil(min / step - 1e-9) * step;
  const out: number[] = [];
  for (let k = 0; k * step + first <= max + step * 1e-9; k++) out.push(first + k * step);
  return out;
}

function timeUnitOf(wf: Waveform): string {
  return wf.meta.timeUnit || 's';
}

function channelUnit(wf: Waveform, index: number): string {
  return wf.channels[index]?.unit || '';
}

function indexAt(time: TimeBase, tValue: number): number {
  if (time.kind === 'uniform') {
    if (time.dt === 0) return 0;
    return (tValue - time.t0) / time.dt;
  }
  const arr = time.t;
  let lo = 0;
  let hi = arr.length - 1;
  if (tValue <= arr[0]) return 0;
  if (tValue >= arr[hi]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= tValue) lo = mid;
    else hi = mid;
  }
  return lo + (tValue - arr[lo]) / Math.max(1e-30, arr[hi] - arr[lo]);
}

export function valueAt(samples: ArrayLike<number>, time: TimeBase, tValue: number): number | null {
  const idx = indexAt(time, tValue);
  if (!Number.isFinite(idx) || idx < 0 || idx >= samples.length) return null;
  const i = Math.floor(idx);
  const f = idx - i;
  const a = samples[i];
  const b = samples[Math.min(samples.length - 1, i + 1)];
  return a + f * (b - a);
}

export class TimeChart {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  state: TimeChartState = {
    waveform: null,
    pyramids: [],
    filtered: [],
    filteredPyramids: [],
    visible: [],
    showFiltered: false,
    t0: 0,
    t1: 1,
    cursorA: null,
    cursorB: null,
    cursorHA: null,
    cursorHB: null,
    markers: [],
  };
  onCursorsChange?: (readout: ChartReadout) => void;
  private drag: { kind: 'A' | 'B' | 'HA' | 'HB' | 'pan'; startX: number; startY: number; t0: number; t1: number } | null = null;
  private yMin = -1;
  private yMax = 1;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private observer: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas-2d-unavailable');
    this.ctx = ctx;
    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', () => (this.drag = null));
    canvas.addEventListener('pointercancel', () => (this.drag = null));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('dblclick', () => this.fit());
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

  setData(waveform: Waveform, pyramids: MinMaxPyramid[], visible?: boolean[]): void {
    this.state.waveform = waveform;
    this.state.pyramids = pyramids;
    this.state.visible = visible ?? waveform.channels.map(() => true);
    this.state.filtered = waveform.channels.map(() => null);
    this.state.filteredPyramids = waveform.channels.map(() => null);
    this.state.showFiltered = false;
    this.state.markers = [];
    this.fit();
  }

  setFiltered(index: number, samples: Float32Array | null): void {
    this.state.filtered[index] = samples;
    this.state.filteredPyramids[index] = samples ? new MinMaxPyramid(samples) : null;
    this.state.showFiltered = samples !== null;
    this.draw();
  }

  setMarkers(markers: Marker[]): void {
    this.state.markers = markers;
    this.draw();
  }

  get duration(): number {
    const wf = this.state.waveform;
    if (!wf) return 0;
    const n = timeLength(wf.time);
    return n > 1 ? timeAt(wf.time, n - 1) - timeAt(wf.time, 0) : 0;
  }

  get tStart(): number {
    return this.state.waveform ? timeAt(this.state.waveform.time, 0) : 0;
  }

  get tEnd(): number {
    const wf = this.state.waveform;
    if (!wf) return 1;
    return timeAt(wf.time, timeLength(wf.time) - 1);
  }

  fit(): void {
    if (!this.state.waveform) return;
    this.state.t0 = this.tStart;
    this.state.t1 = this.tEnd || this.tStart + 1;
    const span = this.state.t1 - this.state.t0;
    this.state.cursorA = this.state.t0 + span * 0.25;
    this.state.cursorB = this.state.t0 + span * 0.75;
    const ch = this.state.waveform.channels[0];
    if (ch) {
      let min = Infinity;
      let max = -Infinity;
      for (const v of ch.samples) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const pp = max - min || 1;
      this.state.cursorHA = min + pp * 0.33;
      this.state.cursorHB = min + pp * 0.66;
    }
    this.draw();
    this.emitReadout();
  }

  private plotRect(): { x: number; y: number; w: number; h: number } {
    return {
      x: MARGINS.l,
      y: MARGINS.t,
      w: Math.max(10, this.width - MARGINS.l - MARGINS.r),
      h: Math.max(10, this.height - MARGINS.t - MARGINS.b),
    };
  }

  private xOf(tValue: number): number {
    const p = this.plotRect();
    return p.x + ((tValue - this.state.t0) / Math.max(1e-30, this.state.t1 - this.state.t0)) * p.w;
  }

  private tOf(x: number): number {
    const p = this.plotRect();
    return this.state.t0 + ((x - p.x) / p.w) * (this.state.t1 - this.state.t0);
  }

  private yOf(v: number): number {
    const p = this.plotRect();
    return p.y + p.h - ((v - this.yMin) / Math.max(1e-30, this.yMax - this.yMin)) * p.h;
  }

  private vOf(y: number): number {
    const p = this.plotRect();
    return this.yMin + ((p.y + p.h - y) / p.h) * (this.yMax - this.yMin);
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const cssW = parent?.clientWidth || this.canvas.clientWidth || 800;
    const cssH = parent?.clientHeight || this.canvas.clientHeight || 420;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.width = cssW;
    this.height = cssH;
    const w = Math.round(cssW * this.dpr);
    const h = Math.round(cssH * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private computeYRange(): void {
    const wf = this.state.waveform;
    if (!wf) {
      this.yMin = -1;
      this.yMax = 1;
      return;
    }
    const p = this.plotRect();
    const a = Math.max(0, Math.floor(indexAt(wf.time, this.state.t0)));
    const b = Math.min(timeLength(wf.time), Math.ceil(indexAt(wf.time, this.state.t1)) + 1);
    let min = Infinity;
    let max = -Infinity;
    const scan = (pyramid: MinMaxPyramid | null) => {
      if (!pyramid) return;
      const d = pyramid.query(a, b, Math.max(32, Math.round(p.w)));
      for (let i = 0; i < d.count; i++) {
        if (d.min[i] < min) min = d.min[i];
        if (d.max[i] > max) max = d.max[i];
      }
    };
    for (let c = 0; c < this.state.pyramids.length; c++) {
      if (!this.state.visible[c]) continue;
      scan(this.state.pyramids[c]);
      if (this.state.showFiltered) scan(this.state.filteredPyramids[c] ?? null);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      this.yMin = -1;
      this.yMax = 1;
      return;
    }
    const pp = max - min;
    const margin = pp > 0 ? pp * 0.06 : Math.max(1e-6, Math.abs(max) * 0.1 + 1e-6);
    this.yMin = min - margin;
    this.yMax = max + margin;
  }

  private cssVar(name: string, fallback: string): string {
    const v = getComputedStyle(this.canvas).getPropertyValue(name).trim();
    return v || fallback;
  }

  draw(): void {
    if (!this.width || !this.height) this.resize();
    const ctx = this.ctx;
    const dark = document.documentElement.dataset.theme === 'dark';
    const bg = this.cssVar('--chart-bg', dark ? '#111827' : '#ffffff');
    const fg = this.cssVar('--fg', dark ? '#e5e7eb' : '#111827');
    const muted = this.cssVar('--muted', dark ? '#9ca3af' : '#6b7280');
    const grid = this.cssVar('--grid', dark ? '#1f2937' : '#e5e7eb');
    const border = this.cssVar('--border', dark ? '#374151' : '#d1d5db');

    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);
    const wf = this.state.waveform;
    if (!wf) {
      ctx.fillStyle = muted;
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t('ui.noFile'), this.width / 2, this.height / 2);
      ctx.restore();
      return;
    }
    this.computeYRange();
    const p = this.plotRect();

    // Grid and axes.
    const xTicks = niceTicks(this.state.t0, this.state.t1, Math.max(3, Math.round(p.w / 110)));
    const yTicks = niceTicks(this.yMin, this.yMax, Math.max(3, Math.round(p.h / 55)));
    ctx.font = '11px system-ui, sans-serif';
    ctx.lineWidth = 1;
    for (const tv of xTicks) {
      const x = this.xOf(tv);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x, p.y + p.h);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'center';
      ctx.fillText(formatSi(tv, '', 3), x, p.y + p.h + 16);
    }
    for (const vv of yTicks) {
      const y = this.yOf(vv);
      ctx.strokeStyle = grid;
      ctx.beginPath();
      ctx.moveTo(p.x, y);
      ctx.lineTo(p.x + p.w, y);
      ctx.stroke();
      ctx.fillStyle = muted;
      ctx.textAlign = 'right';
      ctx.fillText(formatSi(vv, '', 3), p.x - 8, y + 4);
    }
    ctx.strokeStyle = border;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(`${t('ui.time')} (${timeUnitOf(wf)})`, p.x + p.w / 2, p.y + p.h + 34);
    ctx.save();
    ctx.translate(16, p.y + p.h / 2);
    ctx.rotate(-Math.PI / 2);
    const unit = channelUnit(wf, this.state.visible.findIndex(Boolean) >= 0 ? this.state.visible.findIndex(Boolean) : 0);
    ctx.fillText(unit ? `${t('ui.value')} (${unit})` : t('ui.value'), 0, 0);
    ctx.restore();

    // Traces.
    const a = Math.max(0, Math.floor(indexAt(wf.time, this.state.t0)));
    const b = Math.min(timeLength(wf.time), Math.ceil(indexAt(wf.time, this.state.t1)) + 1);
    const pixels = Math.max(32, Math.round(p.w));
    for (let c = 0; c < this.state.pyramids.length; c++) {
      if (!this.state.visible[c]) continue;
      const color = CHANNEL_COLORS[c % CHANNEL_COLORS.length];
      if (this.state.showFiltered) {
        const orig = this.state.pyramids[c];
        this.drawTrace(orig, a, b, pixels, wf.time, color, 0.35, 1);
        const filt = this.state.filteredPyramids[c];
        if (filt) this.drawTrace(filt, a, b, pixels, wf.time, color, 1, 1.6);
      } else {
        this.drawTrace(this.state.pyramids[c], a, b, pixels, wf.time, color, 1, 1.2);
      }
    }

    // Legend.
    let ly = p.y + 14;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let c = 0; c < wf.channels.length; c++) {
      if (!this.state.visible[c]) continue;
      const color = CHANNEL_COLORS[c % CHANNEL_COLORS.length];
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x + 10, ly);
      ctx.lineTo(p.x + 30, ly);
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.fillText(wf.channels[c].label, p.x + 36, ly + 4);
      ly += 16;
    }

    // Measurement markers.
    ctx.font = '9px system-ui, sans-serif';
    for (const m of this.state.markers.slice(0, 16)) {
      if (m.t < this.state.t0 || m.t > this.state.t1) continue;
      const x = this.xOf(m.t);
      const y = this.yOf(m.v);
      const color = CHANNEL_COLORS[m.channel % CHANNEL_COLORS.length];
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x, p.y + p.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x - 4, y - 11);
      ctx.lineTo(x + 4, y - 11);
      ctx.closePath();
      ctx.fill();
    }

    // Cursors.
    const drawVCursor = (tv: number | null, label: string, color: string) => {
      if (tv === null || tv < this.state.t0 || tv > this.state.t1) return;
      const x = this.xOf(tv);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, p.y);
      ctx.lineTo(x, p.y + p.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillRect(x - 9, p.y - 16, 18, 14);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(label, x, p.y - 5);
    };
    const drawHCursor = (vv: number | null, label: string, color: string) => {
      if (vv === null) return;
      const y = this.yOf(vv);
      if (y < p.y || y > p.y + p.h) return;
      ctx.strokeStyle = color;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(p.x, y);
      ctx.lineTo(p.x + p.w, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillRect(p.x + p.w - 40, y - 7, 38, 14);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(label, p.x + p.w - 21, y + 4);
    };
    drawVCursor(this.state.cursorA, 'A', '#f59e0b');
    drawVCursor(this.state.cursorB, 'B', '#8b5cf6');
    drawHCursor(this.state.cursorHA, 'A', '#f59e0b');
    drawHCursor(this.state.cursorHB, 'B', '#8b5cf6');

    // Zoom hint.
    ctx.fillStyle = muted;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(t('ui.zoomHint'), this.width - 8, this.height - 6);
    ctx.restore();
  }

  private drawTrace(
    pyramid: MinMaxPyramid,
    a: number,
    b: number,
    pixels: number,
    time: TimeBase,
    color: string,
    alpha: number,
    width: number,
  ): void {
    if (!pyramid || a >= b) return;
    const ctx = this.ctx;
    const d = pyramid.query(a, b, pixels);
    if (d.count === 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    if (d.bucketSize === 1 && d.count < pixels * 2) {
      // Zoomed in: a plain polyline reads better.
      for (let i = 0; i < d.count; i++) {
        const idx = d.start + i;
        const x = this.xOf(timeAt(time, Math.min(timeLength(time) - 1, idx)));
        const y = this.yOf(d.max[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else {
      for (let i = 0; i < d.count; i++) {
        const idx = d.start + i * d.bucketSize + d.bucketSize / 2;
        const x = this.xOf(timeAt(time, Math.min(timeLength(time) - 1, idx)));
        ctx.moveTo(x, this.yOf(d.min[i]));
        ctx.lineTo(x, this.yOf(d.max[i]));
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private emitReadout(): void {
    if (!this.onCursorsChange) return;
    const { cursorA, cursorB, cursorHA, cursorHB } = this.state;
    const wf = this.state.waveform;
    const dt = cursorA !== null && cursorB !== null ? cursorB - cursorA : null;
    const dv = cursorHA !== null && cursorHB !== null ? cursorHB - cursorHA : null;
    const valuesA = wf && cursorA !== null ? wf.channels.map((c) => valueAt(c.samples, wf.time, cursorA) ?? NaN) : [];
    const valuesB = wf && cursorB !== null ? wf.channels.map((c) => valueAt(c.samples, wf.time, cursorB) ?? NaN) : [];
    this.onCursorsChange({
      tA: cursorA,
      tB: cursorB,
      dt,
      invDt: dt && dt !== 0 ? 1 / dt : null,
      vA: cursorHA,
      vB: cursorHB,
      dv,
      valuesA,
      valuesB,
    });
  }

  private nearestCursor(x: number, y: number): 'A' | 'B' | 'HA' | 'HB' | null {
    const threshold = 6;
    if (this.state.cursorA !== null && Math.abs(this.xOf(this.state.cursorA) - x) < threshold) return 'A';
    if (this.state.cursorB !== null && Math.abs(this.xOf(this.state.cursorB) - x) < threshold) return 'B';
    if (this.state.cursorHA !== null && Math.abs(this.yOf(this.state.cursorHA) - y) < threshold) return 'HA';
    if (this.state.cursorHB !== null && Math.abs(this.yOf(this.state.cursorHB) - y) < threshold) return 'HB';
    return null;
  }

  private localPos(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.state.waveform) return;
    const { x, y } = this.localPos(e);
    this.canvas.setPointerCapture(e.pointerId);
    const hit = this.nearestCursor(x, y);
    if (hit) {
      this.drag = { kind: hit, startX: x, startY: y, t0: this.state.t0, t1: this.state.t1 };
    } else {
      this.drag = { kind: 'pan', startX: x, startY: y, t0: this.state.t0, t1: this.state.t1 };
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.drag || !this.state.waveform) return;
    const { x, y } = this.localPos(e);
    const p = this.plotRect();
    if (this.drag.kind === 'pan') {
      const dt = ((x - this.drag.startX) / p.w) * (this.drag.t1 - this.drag.t0);
      const span = this.drag.t1 - this.drag.t0;
      let t0 = this.drag.t0 - dt;
      let t1 = this.drag.t1 - dt;
      const lo = this.tStart;
      const hi = this.tEnd || this.tStart + 1;
      if (t0 < lo) {
        t0 = lo;
        t1 = lo + span;
      }
      if (t1 > hi) {
        t1 = hi;
        t0 = hi - span;
      }
      this.state.t0 = t0;
      this.state.t1 = t1;
    } else if (this.drag.kind === 'A' || this.drag.kind === 'B') {
      const tv = Math.max(this.state.t0, Math.min(this.state.t1, this.tOf(x)));
      if (this.drag.kind === 'A') this.state.cursorA = tv;
      else this.state.cursorB = tv;
    } else {
      const vv = this.vOf(y);
      if (this.drag.kind === 'HA') this.state.cursorHA = vv;
      else this.state.cursorHB = vv;
    }
    this.draw();
    this.emitReadout();
  }

  private onWheel(e: WheelEvent): void {
    if (!this.state.waveform) return;
    e.preventDefault();
    const { x } = this.localPos(e as unknown as PointerEvent);
    const anchor = this.tOf(x);
    const factor = e.deltaY > 0 ? 1.25 : 0.8;
    const span = this.state.t1 - this.state.t0;
    const full = Math.max(1e-12, this.tEnd - this.tStart);
    const minSpan = Math.max(full / 1e7, 1e-12);
    const newSpan = Math.max(minSpan, Math.min(full, span * factor));
    const f = newSpan / span;
    let t0 = anchor - (anchor - this.state.t0) * f;
    let t1 = t0 + newSpan;
    const lo = this.tStart;
    const hi = this.tEnd;
    if (t0 < lo) {
      t0 = lo;
      t1 = lo + newSpan;
    }
    if (t1 > hi) {
      t1 = hi;
      t0 = hi - newSpan;
    }
    this.state.t0 = t0;
    this.state.t1 = t1;
    this.draw();
  }

  /** Build a report-ready PlotSpec of the current view. */
  toPlotSpec(): PlotSpec | null {
    const wf = this.state.waveform;
    if (!wf) return null;
    this.computeYRange();
    const width = 960;
    const height = 560;
    const margins = { l: 78, r: 24, t: 52, b: 62 };
    const plot = { x: margins.l, y: margins.t, width: width - margins.l - margins.r, height: height - margins.t - margins.b };
    const xOf = (tv: number) => plot.x + ((tv - this.state.t0) / Math.max(1e-30, this.state.t1 - this.state.t0)) * plot.width;
    const yOf = (vv: number) => plot.y + plot.height - ((vv - this.yMin) / Math.max(1e-30, this.yMax - this.yMin)) * plot.height;
    const xTicks: PlotTick[] = niceTicks(this.state.t0, this.state.t1, 7).map((v) => ({ pos: xOf(v), label: formatSi(v, '', 3) }));
    const yTicks: PlotTick[] = niceTicks(this.yMin, this.yMax, 6).map((v) => ({ pos: yOf(v), label: formatSi(v, '', 3) }));
    const a = Math.max(0, Math.floor(indexAt(wf.time, this.state.t0)));
    const b = Math.min(timeLength(wf.time), Math.ceil(indexAt(wf.time, this.state.t1)) + 1);
    const series: PlotSeries[] = [];
    for (let c = 0; c < this.state.pyramids.length; c++) {
      if (!this.state.visible[c]) continue;
      const d = this.state.pyramids[c].query(a, b, Math.round(plot.width));
      const points: number[] = [];
      for (let i = 0; i < d.count; i++) {
        const idx = d.start + i * d.bucketSize + d.bucketSize / 2;
        const x = xOf(timeAt(wf.time, Math.min(timeLength(wf.time) - 1, idx)));
        points.push(x, yOf(d.min[i]), yOf(d.max[i]));
      }
      series.push({ label: wf.channels[c].label, color: CHANNEL_COLORS[c % CHANNEL_COLORS.length], points, envelope: true });
      const filt = this.state.filteredPyramids[c];
      if (this.state.showFiltered && filt) {
        const df = filt.query(a, b, Math.round(plot.width));
        const fp: number[] = [];
        for (let i = 0; i < df.count; i++) {
          const idx = df.start + i * df.bucketSize + df.bucketSize / 2;
          fp.push(xOf(timeAt(wf.time, Math.min(timeLength(wf.time) - 1, idx))), yOf(df.max[i]));
        }
        series.push({ label: `${wf.channels[c].label} (${t('ui.after')})`, color: '#0f766e', points: fp, width: 1.6 });
      }
    }
    const markers: PlotMarker[] = this.state.markers
      .filter((m) => m.t >= this.state.t0 && m.t <= this.state.t1)
      .slice(0, 16)
      .map((m) => ({ x: xOf(m.t), y: yOf(m.v), color: CHANNEL_COLORS[m.channel % CHANNEL_COLORS.length], label: m.label }));
    const unit = channelUnit(wf, 0);
    return {
      width,
      height,
      background: '#ffffff',
      foreground: '#111827',
      grid: '#e5e7eb',
      plot,
      title: `${wf.sourceName} · ${t('ui.time')}`,
      subtitle: `${wf.channels.length} ${t('ui.channels').toLowerCase()} · ${formatSi(wf.sampleRate ?? 0, 'Hz')}`,
      xLabel: `${t('ui.time')} (${timeUnitOf(wf)})`,
      yLabel: unit ? `${t('ui.value')} (${unit})` : t('ui.value'),
      xTicks,
      yTicks,
      series,
      markers,
      legend: true,
      footer: 'Tefitzco SIGNAL',
    };
  }
}
