import { CsvScan } from '../lib/csv';
import { MinMaxPyramid } from '../lib/decimate';
import { EXAMPLE_IDS, ExampleId, generateExample } from '../lib/examples';
import { tefitzcoCsvChunks, toTefitzcoCsv } from '../lib/export/csv';
import { renderPdf, renderSvg } from '../lib/export/plot';
import { designFilter, applyFilter, FilterOptions } from '../lib/filters';
import { ChannelMeasurements, MeasureOptions, measureChannel, measurePhase, Measurement } from '../lib/measurements';
import { CsvImportOptions, NeedsColumnSelection, parseCsvWaveform } from '../lib/parsers/csv-import';
import { formatSi } from '../lib/si';
import { computeSpectrum, Spectrum } from '../lib/spectrum';
import { computeSpectrogram, Spectrogram } from '../lib/spectrogram';
import { timeArray, timeAt, timeLength, Waveform } from '../lib/types';
import { parseWav } from '../lib/wav';
import { WindowName, WINDOW_NAMES } from '../lib/windows';
import type { WorkerTask } from '../workers/protocol';
import { clear, downloadBlob, downloadText, el } from './dom';
import { getLang, Lang, setLang, t } from './i18n';
import { specToPngBlob } from './plot-canvas';
import { SpectrogramView } from './spectrogram-view';
import { SpectrumChart } from './spectrum-chart';
import { CHANNEL_COLORS, ChartReadout, TimeChart } from './time-chart';
import { AnalysisWorkerClient, WorkerTaskError, WorkerUnavailable } from './worker-client';

export const FAMILY_LINKS = {
  plot: 'https://tefitzco.com/plot',
  lab: 'https://tefitzco.com/lab',
  calc: 'https://tefitzco.com/calc',
  filters: 'https://tefitzco.com/filters',
};

type TabId = 'time' | 'spectrum' | 'spectrogram' | 'filter';

interface SpectrumOptionsUi {
  window: WindowName;
  db: boolean;
  logX: boolean;
}

interface SpectrogramOptionsUi {
  fftSize: number;
  overlap: number;
  window: WindowName;
}

interface AppState {
  waveform: Waveform | null;
  formatLabel: string;
  pyramids: MinMaxPyramid[];
  visible: boolean[];
  activeChannel: number;
  filtered: Array<Float32Array | null>;
  measurements: ChannelMeasurements | null;
  phase: { phase: number; delay: number; freq: number; valid: boolean } | null;
  spectrum: Spectrum | null;
  spectrumOpts: SpectrumOptionsUi;
  spectrumKey: string;
  spectrogram: Spectrogram | null;
  spectrogramOpts: SpectrogramOptionsUi;
  spectrogramKey: string;
  filterOpts: FilterOptions;
  filterZeroPhase: boolean;
  tab: TabId;
  busy: string | null;
  status: { message: string; kind: 'info' | 'error' } | null;
  selectedMeasure: string | null;
}

const STORAGE_THEME = 'tefitzco-signal-theme';
const STORAGE_LANG = 'tefitzco-signal-lang';

export class App {
  readonly root: HTMLElement;
  private worker = new AnalysisWorkerClient();
  private timeChart!: TimeChart;
  private spectrumChart!: SpectrumChart;
  private spectrogramView!: SpectrogramView;
  private taskToken = 0;
  private spectrumToken = 0;
  private spectrogramToken = 0;
  private lastReadout: ChartReadout | null = null;
  private state: AppState = {
    waveform: null,
    formatLabel: '',
    pyramids: [],
    visible: [],
    activeChannel: 0,
    filtered: [],
    measurements: null,
    phase: null,
    spectrum: null,
    spectrumOpts: { window: 'hann', db: false, logX: false },
    spectrumKey: '',
    spectrogram: null,
    spectrogramOpts: { fftSize: 1024, overlap: 0.5, window: 'hann' },
    spectrogramKey: '',
    filterOpts: { kind: 'lowpass', cutoff: 1000, implementation: 'iir', order: 4, taps: 101, firWindow: 'hamming' },
    filterZeroPhase: true,
    tab: 'time',
    busy: null,
    status: null,
    selectedMeasure: null,
  };

  constructor(root: HTMLElement) {
    this.root = root;
  }

  mount(): void {
    const savedTheme = localStorage.getItem(STORAGE_THEME);
    const prefersDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = savedTheme ?? (prefersDark ? 'dark' : 'light');
    const savedLang = localStorage.getItem(STORAGE_LANG) as Lang | null;
    const browserLang: Lang = (navigator.language || 'en').toLowerCase().startsWith('ro') ? 'ro' : 'en';
    setLang(savedLang ?? browserLang);

    this.root.innerHTML = this.shellHtml();
    this.applyI18n();

    const canvas = this.root.querySelector<HTMLCanvasElement>('#time-canvas')!;
    const spectrumCanvas = this.root.querySelector<HTMLCanvasElement>('#spectrum-canvas')!;
    const spectrogramCanvas = this.root.querySelector<HTMLCanvasElement>('#spectrogram-canvas')!;
    this.timeChart = new TimeChart(canvas);
    this.spectrumChart = new SpectrumChart(spectrumCanvas);
    this.spectrogramView = new SpectrogramView(spectrogramCanvas);
    this.timeChart.onCursorsChange = (r) => this.renderReadout(r);

    this.buildFamilyLinks();
    this.bindEvents();
    this.renderSide();
    this.updateLangButton();
    this.updateThemeButton();
    this.setTab('time');
    void this.loadExample('sine');
  }

  private shellHtml(): string {
    return `
<div class="app">
  <header class="topbar">
    <div class="brand">
      <span class="logo" aria-hidden="true">∿</span>
      <h1>Tefitzco <span>SIGNAL</span></h1>
    </div>
    <p class="role" data-i18n="app.role"></p>
    <div class="top-actions">
      <nav class="family-links" id="family-links"></nav>
      <button class="chip" id="lang-btn" type="button">RO</button>
      <button class="chip" id="theme-btn" type="button" aria-label="theme">◐</button>
    </div>
  </header>
  <section class="import-bar">
    <div class="dropzone" id="dropzone">
      <span class="drop-icon" aria-hidden="true">⇪</span>
      <span data-i18n="ui.dropzone"></span>
      <button class="link-btn" id="browse-btn" type="button" data-i18n="ui.browse"></button>
      <input type="file" id="file-input" accept=".csv,.txt,.tsv,.wav,text/csv,audio/wav" hidden>
    </div>
    <div class="examples">
      <label for="example-select" data-i18n="ui.examples"></label>
      <select id="example-select">
        <option value="" data-i18n="ui.orExample"></option>
        <option value="sine" data-i18n="example.sine"></option>
        <option value="square" data-i18n="example.square"></option>
        <option value="noisySine" data-i18n="example.noisySine"></option>
        <option value="rcStep" data-i18n="example.rcStep"></option>
        <option value="distortedSine" data-i18n="example.distortedSine"></option>
      </select>
    </div>
    <div class="file-info" id="file-info"></div>
    <div class="status" id="status"></div>
  </section>
  <main class="workspace">
    <section class="chart-card">
      <nav class="tabs" id="tabs">
        <button class="tab active" type="button" data-tab="time"><span data-i18n="ui.tab.time"></span></button>
        <button class="tab" type="button" data-tab="spectrum"><span data-i18n="ui.tab.spectrum"></span></button>
        <button class="tab" type="button" data-tab="spectrogram"><span data-i18n="ui.tab.spectrogram"></span></button>
        <button class="tab" type="button" data-tab="filter"><span data-i18n="ui.tab.filter"></span></button>
      </nav>
      <div class="chart-toolbar">
        <span class="hint" id="chart-hint"></span>
        <button class="chip" id="fit-btn" type="button" data-i18n="ui.resetZoom"></button>
      </div>
      <div class="canvas-wrap" id="canvas-wrap">
        <canvas id="time-canvas"></canvas>
        <canvas id="spectrum-canvas" hidden></canvas>
        <canvas id="spectrogram-canvas" hidden></canvas>
      </div>
      <div class="readout" id="readout"></div>
    </section>
    <aside class="side" id="side"></aside>
  </main>
  <footer class="footer" data-i18n="ui.footer"></footer>
</div>`;
  }

  private buildFamilyLinks(): void {
    const nav = this.root.querySelector('#family-links')!;
    const see = el('span', { 'data-i18n': 'ui.seeAlso' });
    const links: Array<[string, keyof typeof FAMILY_LINKS]> = [
      ['ui.plot', 'plot'],
      ['ui.lab', 'lab'],
      ['ui.calc', 'calc'],
      ['ui.filters', 'filters'],
    ];
    nav.append(see);
    for (const [key, id] of links) {
      const a = el('a', { href: FAMILY_LINKS[id], target: '_blank', rel: 'noopener noreferrer', 'data-i18n': key });
      nav.append(a);
    }
  }

  private applyI18n(): void {
    for (const node of this.root.querySelectorAll<HTMLElement>('[data-i18n]')) {
      node.textContent = t(node.dataset.i18n!);
    }
  }

  private updateLangButton(): void {
    const btn = this.root.querySelector<HTMLButtonElement>('#lang-btn');
    if (btn) btn.textContent = getLang() === 'en' ? 'RO' : 'EN';
  }

  private updateThemeButton(): void {
    const btn = this.root.querySelector<HTMLButtonElement>('#theme-btn');
    if (btn) btn.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
  }

  private bindEvents(): void {
    const dropzone = this.root.querySelector<HTMLElement>('#dropzone')!;
    const fileInput = this.root.querySelector<HTMLInputElement>('#file-input')!;
    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) void this.loadFile(file);
      fileInput.value = '';
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragging');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragging');
      const file = e.dataTransfer?.files?.[0];
      if (file) void this.loadFile(file);
    });

    this.root.querySelector('#example-select')!.addEventListener('change', (e) => {
      const value = (e.target as HTMLSelectElement).value as ExampleId;
      if (value) void this.loadExample(value);
      (e.target as HTMLSelectElement).value = '';
    });

    this.root.querySelector('#tabs')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (btn) this.setTab(btn.dataset.tab as TabId);
    });

    this.root.querySelector('#fit-btn')!.addEventListener('click', () => {
      this.timeChart.fit();
    });

    this.root.querySelector('#lang-btn')!.addEventListener('click', () => {
      const next: Lang = getLang() === 'en' ? 'ro' : 'en';
      setLang(next);
      localStorage.setItem(STORAGE_LANG, next);
      this.applyI18n();
      this.updateLangButton();
      this.renderSide();
      this.redrawCharts();
      if (this.lastReadout) this.renderReadout(this.lastReadout);
    });

    this.root.querySelector('#theme-btn')!.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme === 'dark';
      document.documentElement.dataset.theme = dark ? 'light' : 'dark';
      localStorage.setItem(STORAGE_THEME, dark ? 'light' : 'dark');
      this.updateThemeButton();
      this.redrawCharts();
    });

    const side = this.root.querySelector('#side')!;
    side.addEventListener('change', (e) => this.onSideChange(e));
    side.addEventListener('click', (e) => this.onSideClick(e));
  }

  private redrawCharts(): void {
    this.timeChart.draw();
    this.spectrumChart.draw();
    this.spectrogramView.draw();
  }

  private onSideChange(e: Event): void {
    const target = e.target as HTMLInputElement | HTMLSelectElement;
    const role = target.dataset.role;
    if (!role) return;
    switch (role) {
      case 'channel-visible': {
        const index = Number(target.dataset.channel);
        this.state.visible[index] = (target as HTMLInputElement).checked;
        this.timeChart.state.visible = this.state.visible;
        this.timeChart.draw();
        break;
      }
      case 'active-channel': {
        this.state.activeChannel = Number(target.value);
        this.state.measurements = null;
        this.state.spectrum = null;
        this.state.spectrumKey = '';
        this.state.spectrogram = null;
        this.state.spectrogramKey = '';
        this.renderSide();
        if (this.state.tab === 'spectrum') void this.ensureSpectrum();
        else if (this.state.tab === 'spectrogram') void this.ensureSpectrogram();
        else void this.computeMeasurements();
        break;
      }
      case 'spectrum-window':
        this.state.spectrumOpts.window = target.value as WindowName;
        this.state.spectrumKey = '';
        void this.ensureSpectrum();
        break;
      case 'spectrum-scale':
        this.state.spectrumOpts.db = target.value === 'db';
        this.spectrumChart.setSpectrum(this.state.spectrum, { db: this.state.spectrumOpts.db });
        this.renderSide();
        break;
      case 'spectrum-freq-scale':
        this.state.spectrumOpts.logX = target.value === 'log';
        this.spectrumChart.setSpectrum(this.state.spectrum, { logX: this.state.spectrumOpts.logX });
        this.renderSide();
        break;
      case 'spectrogram-size':
        this.state.spectrogramOpts.fftSize = Number(target.value);
        this.state.spectrogramKey = '';
        void this.ensureSpectrogram();
        break;
      case 'spectrogram-overlap':
        this.state.spectrogramOpts.overlap = Number(target.value);
        this.state.spectrogramKey = '';
        void this.ensureSpectrogram();
        break;
      case 'spectrogram-window':
        this.state.spectrogramOpts.window = target.value as WindowName;
        this.state.spectrogramKey = '';
        void this.ensureSpectrogram();
        break;
      case 'filter-impl':
        this.state.filterOpts.implementation = target.value as FilterOptions['implementation'];
        this.renderSide();
        break;
      case 'filter-kind':
        this.state.filterOpts.kind = target.value as FilterOptions['kind'];
        this.renderSide();
        break;
      case 'filter-cutoff':
        this.state.filterOpts.cutoff = Number(target.value);
        break;
      case 'filter-cutoff2':
        this.state.filterOpts.cutoff2 = Number(target.value);
        break;
      case 'filter-taps':
        this.state.filterOpts.taps = Math.max(3, Number(target.value) | 0);
        break;
      case 'filter-order':
        this.state.filterOpts.order = Math.max(2, Number(target.value) | 0);
        break;
      case 'filter-window':
        this.state.filterOpts.firWindow = target.value as WindowName;
        break;
      case 'filter-zero-phase':
        this.state.filterZeroPhase = (target as HTMLInputElement).checked;
        break;
    }
  }

  private onSideClick(e: Event): void {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-measure]');
    if (row) {
      const id = row.dataset.measure!;
      this.state.selectedMeasure = this.state.selectedMeasure === id ? null : id;
      this.updateMarkers();
      this.renderSide();
      return;
    }
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!action) return;
    const kind = action.dataset.action;
    if (kind === 'export-chart') void this.exportChart(action.dataset.format as 'png' | 'svg' | 'pdf');
    else if (kind === 'export-data') void this.exportTimeCsv();
    else if (kind === 'export-filtered') void this.exportFilteredCsv();
    else if (kind === 'export-spectrum') void this.exportSpectrumCsv();
    else if (kind === 'export-measurements') this.exportMeasurements(action.dataset.format === 'md' ? 'md' : 'csv');
    else if (kind === 'apply-filter') void this.applyFilterAction();
    else if (kind === 'clear-filter') {
      this.state.filtered[this.state.activeChannel] = null;
      this.timeChart.setFiltered(this.state.activeChannel, null);
      this.renderSide();
    }
  }

  private setBusy(message: string | null): void {
    this.state.busy = message;
    this.renderStatus();
  }

  private setStatus(message: string | null, kind: 'info' | 'error' = 'info'): void {
    this.state.status = message ? { message, kind } : null;
    this.renderStatus();
  }

  private renderStatus(): void {
    const node = this.root.querySelector('#status');
    if (!node) return;
    clear(node);
    if (this.state.busy) {
      node.append(el('span', { class: 'spinner' }), el('span', { text: this.state.busy }));
    } else if (this.state.status) {
      node.append(el('span', { class: `status-msg ${this.state.status.kind}`, text: this.state.status.message }));
    }
  }

  private setTab(tab: TabId): void {
    this.state.tab = tab;
    for (const btn of this.root.querySelectorAll<HTMLElement>('[data-tab]')) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    const timeCanvas = this.root.querySelector<HTMLCanvasElement>('#time-canvas')!;
    const spectrumCanvas = this.root.querySelector<HTMLCanvasElement>('#spectrum-canvas')!;
    const spectrogramCanvas = this.root.querySelector<HTMLCanvasElement>('#spectrogram-canvas')!;
    timeCanvas.hidden = !(tab === 'time' || tab === 'filter');
    spectrumCanvas.hidden = tab !== 'spectrum';
    spectrogramCanvas.hidden = tab !== 'spectrogram';
    const hint = this.root.querySelector('#chart-hint')!;
    const fit = this.root.querySelector<HTMLButtonElement>('#fit-btn')!;
    fit.hidden = !(tab === 'time' || tab === 'filter');
    if (tab === 'time' || tab === 'filter') hint.textContent = `${t('ui.zoomHint')} · ${t('ui.cursorHint')}`;
    else if (tab === 'spectrum') hint.textContent = t('ui.spectrumMetrics');
    else hint.textContent = t('ui.fftSize');
    this.renderSide();
    if (tab === 'spectrum') {
      this.spectrumChart.resize();
      void this.ensureSpectrum();
      this.spectrumChart.draw();
    } else if (tab === 'spectrogram') {
      this.spectrogramView.resize();
      void this.ensureSpectrogram();
      this.spectrogramView.draw();
    } else {
      this.timeChart.resize();
      this.timeChart.draw();
    }
  }

  private async loadFile(file: File): Promise<void> {
    this.setStatus(null);
    this.setBusy(t('ui.parsing'));
    try {
      const buffer = await file.arrayBuffer();
      const head = new Uint8Array(buffer.slice(0, 4));
      const isWav = head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46;
      if (isWav || /\.wav$/i.test(file.name)) {
        const result = await this.runTask<{ waveform: Waveform }>(
          { kind: 'wav', buffer, fileName: file.name },
          () => parseWav(buffer, file.name),
        );
        await this.setWaveform(result.waveform, 'WAV');
      } else {
        const text = new TextDecoder().decode(buffer);
        await this.importCsvText(text, file.name);
      }
    } catch (err) {
      this.setBusy(null);
      this.setStatus(`${t('ui.error.load')} ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  private async importCsvText(text: string, fileName: string, selection?: CsvImportOptions): Promise<void> {
    this.setBusy(t('ui.parsing'));
    try {
      const result = await this.runTask<{ waveform: Waveform; format: string }>(
        { kind: 'parseCsv', text, fileName, options: selection ?? {} },
        () => parseCsvWaveform(text, fileName, selection ?? {}),
      );
      await this.setWaveform(result.waveform, result.format);
    } catch (err) {
      this.setBusy(null);
      if (err instanceof WorkerTaskError && err.scan) {
        this.openColumnDialog(err.scan, text, fileName);
        return;
      }
      if (err instanceof NeedsColumnSelection) {
        this.openColumnDialog(err.scan, text, fileName);
        return;
      }
      this.setStatus(`${t('ui.error.load')} ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  private async loadExample(id: ExampleId): Promise<void> {
    if (!EXAMPLE_IDS.includes(id)) return;
    const example = generateExample(id);
    await this.setWaveform(example.waveform, t(`example.${id}`));
  }

  private async setWaveform(wf: Waveform, formatLabel: string): Promise<void> {
    this.state.waveform = wf;
    this.state.formatLabel = formatLabel;
    this.state.visible = wf.channels.map(() => true);
    this.state.activeChannel = 0;
    this.state.filtered = wf.channels.map(() => null);
    this.state.measurements = null;
    this.state.phase = null;
    this.state.spectrum = null;
    this.state.spectrumKey = '';
    this.state.spectrogram = null;
    this.state.spectrogramKey = '';
    this.state.selectedMeasure = null;
    this.state.status = null;
    const pyramids: MinMaxPyramid[] = [];
    for (const ch of wf.channels) {
      pyramids.push(new MinMaxPyramid(ch.samples));
      await new Promise((r) => setTimeout(r, 0));
    }
    this.state.pyramids = pyramids;
    this.timeChart.setData(wf, pyramids, this.state.visible);
    this.updateFileInfo();
    this.renderSide();
    this.setBusy(null);
    if (this.state.tab === 'spectrum') void this.ensureSpectrum();
    else if (this.state.tab === 'spectrogram') void this.ensureSpectrogram();
    else void this.computeMeasurements();
  }

  private updateFileInfo(): void {
    const node = this.root.querySelector('#file-info');
    if (!node) return;
    clear(node);
    const wf = this.state.waveform;
    if (!wf) {
      node.append(el('span', { class: 'muted', text: t('ui.noFile') }));
      return;
    }
    const n = timeLength(wf.time);
    const duration = n > 1 ? timeAt(wf.time, n - 1) - timeAt(wf.time, 0) : 0;
    const rows: Array<[string, string]> = [
      [t('ui.fileInfo'), wf.sourceName],
      [t('ui.format'), this.state.formatLabel],
      [t('ui.rows'), n.toLocaleString()],
      [t('ui.duration'), formatSi(duration, 's')],
      [t('ui.sampleRate'), wf.sampleRate ? formatSi(wf.sampleRate, 'Hz') : '—'],
      [t('ui.channels'), String(wf.channels.length)],
    ];
    for (const [k, v] of rows) {
      node.append(el('span', { class: 'info-item' }, el('b', { text: `${k}: ` }), el('span', { text: v })));
    }
  }

  private effectiveSampleRate(): number | null {
    const wf = this.state.waveform;
    if (!wf) return null;
    if (wf.sampleRate) return wf.sampleRate;
    const n = timeLength(wf.time);
    if (n < 2) return null;
    const duration = timeAt(wf.time, n - 1) - timeAt(wf.time, 0);
    return duration > 0 ? (n - 1) / duration : null;
  }

  private async runTask<T>(task: WorkerTask, fallback: () => T | Promise<T>): Promise<T> {
    if (this.worker.available) {
      try {
        return await this.worker.call<T>(task);
      } catch (err) {
        if (err instanceof WorkerTaskError) throw err;
        if (!(err instanceof WorkerUnavailable)) throw err;
        this.setStatus(t('ui.error.worker'));
      }
    }
    return await fallback();
  }

  private async computeMeasurements(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const index = this.state.activeChannel;
    const ch = wf.channels[index];
    if (!ch) return;
    const token = ++this.taskToken;
    this.setBusy(t('ui.loading'));
    try {
      const options: MeasureOptions = {};
      const result = await this.runTask<ChannelMeasurements>(
        { kind: 'measure', samples: ch.samples, time: wf.time, channel: index, name: ch.label, options },
        () => measureChannel(ch.samples, wf.time, index, ch.label, options),
      );
      if (token !== this.taskToken) return;
      this.state.measurements = result;
      if (wf.channels.length >= 2) {
        const a = wf.channels[0].samples;
        const b = wf.channels[1].samples;
        this.state.phase = await this.runTask(
          { kind: 'phase', a, b, time: wf.time, options },
          () => measurePhase(a, b, wf.time, options),
        );
      }
      this.renderSide();
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      if (token === this.taskToken) this.setBusy(null);
    }
  }

  private async ensureSpectrum(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const fs = this.effectiveSampleRate();
    if (!fs) {
      this.setStatus(t('ui.error.load'), 'error');
      return;
    }
    const ch = wf.channels[this.state.activeChannel];
    if (!ch) return;
    const key = `${this.state.activeChannel}|${this.state.spectrumOpts.window}|${ch.samples.length}`;
    if (this.state.spectrumKey === key && this.state.spectrum) return;
    const token = ++this.spectrumToken;
    this.setBusy(t('ui.computing'));
    try {
      const opts = { window: this.state.spectrumOpts.window };
      const spectrum = await this.runTask<Spectrum>(
        { kind: 'spectrum', samples: ch.samples, sampleRate: fs, options: opts },
        () => computeSpectrum(ch.samples, fs, opts),
      );
      if (token !== this.spectrumToken) return;
      this.state.spectrum = spectrum;
      this.state.spectrumKey = key;
      this.spectrumChart.setSpectrum(spectrum, { db: this.state.spectrumOpts.db, logX: this.state.spectrumOpts.logX }, ch.label);
      this.renderSide();
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      if (token === this.spectrumToken) this.setBusy(null);
    }
  }

  private async ensureSpectrogram(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const fs = this.effectiveSampleRate();
    if (!fs) return;
    const ch = wf.channels[this.state.activeChannel];
    if (!ch) return;
    // Keep the STFT window usable for short records.
    const n = ch.samples.length;
    const allowed = [8192, 4096, 2048, 1024, 512, 256].filter((s) => s <= Math.max(256, n / 4));
    const clamped = Math.min(this.state.spectrogramOpts.fftSize, allowed[0] ?? 256);
    if (clamped !== this.state.spectrogramOpts.fftSize) {
      this.state.spectrogramOpts.fftSize = clamped;
      this.renderSide();
    }
    const { fftSize, overlap, window: win } = this.state.spectrogramOpts;
    const key = `${this.state.activeChannel}|${fftSize}|${overlap}|${win}|${ch.samples.length}`;
    if (this.state.spectrogramKey === key && this.state.spectrogram) return;
    const token = ++this.spectrogramToken;
    this.setBusy(t('ui.computing'));
    try {
      const opts = { fftSize, overlap, window: win };
      const spec = await this.runTask<Spectrogram>(
        { kind: 'spectrogram', samples: ch.samples, sampleRate: fs, options: opts },
        () => computeSpectrogram(ch.samples, fs, opts),
      );
      if (token !== this.spectrogramToken) return;
      this.state.spectrogram = spec;
      this.state.spectrogramKey = key;
      this.spectrogramView.setSpectrogram(spec, ch.label);
      this.renderSide();
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      if (token === this.spectrogramToken) this.setBusy(null);
    }
  }

  private async applyFilterAction(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const fs = this.effectiveSampleRate();
    if (!fs) return;
    const ch = wf.channels[this.state.activeChannel];
    if (!ch) return;
    const opts = this.state.filterOpts;
    try {
      designFilter(opts, fs); // validate and surface a clear error
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
      return;
    }
    this.setBusy(t('ui.loading'));
    try {
      const zeroPhase = this.state.filterZeroPhase;
      const filtered = await this.runTask<Float32Array>(
        { kind: 'filter', samples: ch.samples, sampleRate: fs, options: opts, zeroPhase },
        () => applyFilter(ch.samples, designFilter(opts, fs), zeroPhase),
      );
      this.state.filtered[this.state.activeChannel] = filtered;
      this.timeChart.setFiltered(this.state.activeChannel, filtered);
      this.setStatus(t('ui.filterApplied'));
      this.renderSide();
    } catch (err) {
      this.setStatus(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      this.setBusy(null);
    }
  }

  private openColumnDialog(scan: CsvScan, text: string, fileName: string): void {
    this.setBusy(null);
    const overlay = el('div', { class: 'modal-overlay' });
    const dialog = el('div', { class: 'modal' });
    dialog.append(el('h2', { text: t('ui.selectColumns') }));
    dialog.append(el('p', { class: 'muted', text: t('ui.selectColumnsHint') }));

    const table = el('table', { class: 'preview-table' });
    const maxRows = Math.min(10, scan.preview.length);
    for (let r = 0; r < maxRows; r++) {
      const tr = el('tr', { class: r === scan.headerRow ? 'header-row' : r === scan.unitRow ? 'unit-row' : '' });
      for (let c = 0; c < scan.columns; c++) {
        tr.append(el(r === scan.headerRow ? 'th' : 'td', { text: scan.preview[r]?.[c] ?? '' }));
      }
      table.append(tr);
    }
    dialog.append(table);

    const timeSelect = el('select', { 'data-role': 'dialog-time' }) as HTMLSelectElement;
    for (let c = 0; c < scan.columns; c++) {
      const label = scan.preview[scan.headerRow ?? 0]?.[c] || `#${c + 1}`;
      timeSelect.append(el('option', { value: String(c), text: label }) as HTMLOptionElement);
    }
    const initialTime = scan.kinds.indexOf('time');
    timeSelect.value = String(initialTime >= 0 ? initialTime : 0);

    const channelsBox = el('div', { class: 'channel-checks' });
    for (let c = 0; c < scan.columns; c++) {
      if (c === Number(timeSelect.value)) continue;
      const label = scan.preview[scan.headerRow ?? 0]?.[c] || `#${c + 1}`;
      const cb = el('input', { type: 'checkbox' }) as HTMLInputElement;
      cb.checked = scan.kinds[c] === 'channel' || (scan.numeric[c] && c !== initialTime);
      cb.dataset.column = String(c);
      channelsBox.append(el('label', { class: 'check-row' }, cb, el('span', { text: label })));
    }

    const delimiter = el('input', { type: 'text', value: scan.delimiter === '\t' ? '\\t' : scan.delimiter, size: 3 }) as HTMLInputElement;
    const headerRow = el('input', { type: 'number', value: scan.headerRow === null ? '' : String(scan.headerRow), min: '-1' }) as HTMLInputElement;
    const unitRow = el('input', { type: 'number', value: scan.unitRow === null ? '' : String(scan.unitRow), min: '-1' }) as HTMLInputElement;
    const decimalComma = el('input', { type: 'checkbox' }) as HTMLInputElement;
    decimalComma.checked = scan.decimalComma.some(Boolean);

    const field = (label: string, input: HTMLElement) => el('label', { class: 'field' }, el('span', { text: label }), input);
    dialog.append(
      el('div', { class: 'form-grid' }, field(t('ui.timeColumn'), timeSelect), field(t('ui.delimiter'), delimiter), field(t('ui.headerRow'), headerRow), field(t('ui.unitRow'), unitRow)),
      el('div', { class: 'field' }, el('span', { text: t('ui.channelColumns') }), channelsBox),
      el('label', { class: 'check-row' }, decimalComma, el('span', { text: t('ui.decimalComma') })),
    );

    const confirm = el('button', { class: 'primary', type: 'button', text: t('ui.confirm') });
    const cancel = el('button', { type: 'button', text: t('ui.cancel') });
    dialog.append(el('div', { class: 'modal-actions' }, cancel, confirm));
    overlay.append(dialog);
    document.body.append(overlay);
    const close = () => overlay.remove();
    cancel.addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    confirm.addEventListener('click', () => {
      const channels: number[] = [];
      for (const cb of channelsBox.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) {
        if (cb.checked) channels.push(Number(cb.dataset.column));
      }
      const selection: CsvImportOptions = {
        timeColumn: Number(timeSelect.value),
        channelColumns: channels,
        delimiter: delimiter.value === '\\t' ? '\t' : delimiter.value,
        headerRow: headerRow.value === '' ? null : Number(headerRow.value),
        unitRow: unitRow.value === '' ? null : Number(unitRow.value),
        decimalComma: scan.decimalComma.map(() => decimalComma.checked),
      };
      close();
      void this.importCsvText(text, fileName, selection);
    });
  }

  private renderSide(): void {
    const side = this.root.querySelector('#side');
    if (!side) return;
    clear(side);
    switch (this.state.tab) {
      case 'time':
        side.append(this.channelsSection(), this.measurementsSection(), this.exportSection('time'));
        break;
      case 'spectrum':
        side.append(this.spectrumSection(), this.spectrumMetricsSection(), this.exportSection('spectrum'));
        break;
      case 'spectrogram':
        side.append(this.spectrogramSection(), this.exportSection('spectrogram'));
        break;
      case 'filter':
        side.append(this.filterSection(), this.channelsSection(), this.exportSection('filter'));
        break;
    }
  }

  private panel(title: string, ...children: Array<Node | string>): HTMLElement {
    return el('section', { class: 'panel' }, el('h2', { text: title }), ...children);
  }

  private channelSelect(role: string): HTMLElement {
    const select = el('select', { 'data-role': role }) as HTMLSelectElement;
    this.state.waveform?.channels.forEach((ch, i) => {
      const opt = el('option', { value: String(i), text: `${ch.label}${ch.unit ? ` (${ch.unit})` : ''}` }) as HTMLOptionElement;
      select.append(opt);
    });
    select.value = String(this.state.activeChannel);
    return el('div', { class: 'field inline' }, select);
  }

  private channelsSection(): HTMLElement {
    const wf = this.state.waveform;
    const list = el('div', { class: 'channel-list' });
    if (wf) {
      wf.channels.forEach((ch, i) => {
        const cb = el('input', { type: 'checkbox' }) as HTMLInputElement;
        cb.checked = this.state.visible[i];
        cb.dataset.role = 'channel-visible';
        cb.dataset.channel = String(i);
        list.append(
          el(
            'label',
            { class: 'channel-row' },
            cb,
            el('span', { class: 'swatch', style: `background:${CHANNEL_COLORS[i % CHANNEL_COLORS.length]}` }),
            el('span', { class: 'channel-name', text: ch.label }),
            el('span', { class: 'muted', text: ch.unit }),
          ),
        );
      });
    }
    return this.panel(t('ui.channels'), list);
  }

  private formatMeasure(m: Measurement): string {
    if (!m.valid || !Number.isFinite(m.value)) return '—';
    if (m.unit === '%') return `${m.value.toFixed(2)} %`;
    if (m.unit === '°') return `${m.value.toFixed(2)}°`;
    return formatSi(m.value, m.unit, 4);
  }

  private formatStat(m: Measurement): string {
    const parts: string[] = [];
    if (m.mean !== undefined && Number.isFinite(m.mean)) parts.push(`${t('ui.mean')} ${this.formatMeasure({ ...m, value: m.mean })}`);
    if (m.std !== undefined && Number.isFinite(m.std)) parts.push(`${t('ui.std')} ${this.formatMeasure({ ...m, value: m.std })}`);
    return parts.join(' · ');
  }

  private measurementsSection(): HTMLElement {
    const body = el('div');
    const wf = this.state.waveform;
    if (!wf) {
      body.append(el('p', { class: 'muted', text: t('ui.noMeasurements') }));
      return this.panel(t('ui.measurements'), body);
    }
    body.append(this.channelSelect('active-channel'));
    const m = this.state.measurements;
    if (!m) {
      body.append(el('p', { class: 'muted', text: t('ui.loading') }));
    } else {
      const table = el('table', { class: 'measure-table' });
      for (const measure of m.measures) {
        const tr = el('tr', {
          'data-measure': measure.id,
          class: this.state.selectedMeasure === measure.id ? 'selected' : '',
          title: t(`m.${measure.id}.desc`),
        });
        tr.append(
          el('td', { class: 'm-name', text: t(`m.${measure.id}`) }),
          el('td', { class: 'm-value', text: this.formatMeasure(measure) }),
          el('td', { class: 'm-stat', text: this.formatStat(measure) }),
        );
        table.append(tr);
      }
      body.append(table);
      body.append(el('p', { class: 'hint', text: t('ui.clickRow') }));
      if (this.state.phase?.valid) {
        body.append(
          el(
            'div',
            { class: 'phase-box' },
            el('div', {}, el('b', { text: `${t('ui.phase')}: ` }), el('span', { text: `${this.state.phase.phase.toFixed(2)}°` })),
            el('div', {}, el('b', { text: `${t('ui.delay')}: ` }), el('span', { text: formatSi(Math.abs(this.state.phase.delay), 's') })),
          ),
        );
      }
    }
    return this.panel(t('ui.measurements'), body);
  }

  private updateMarkers(): void {
    const m = this.state.measurements;
    if (!m || !this.state.selectedMeasure) {
      this.timeChart.setMarkers([]);
      return;
    }
    const selected = m.measures.find((x) => x.id === this.state.selectedMeasure);
    this.timeChart.setMarkers(selected?.markers ?? []);
  }

  private exportSection(tab: TabId): HTMLElement {
    const chartRow = el('div', { class: 'btn-row' });
    for (const [format, label] of [
      ['png', t('ui.exportPng')],
      ['svg', t('ui.exportSvg')],
      ['pdf', t('ui.exportPdf')],
    ] as const) {
      chartRow.append(el('button', { type: 'button', 'data-action': 'export-chart', 'data-format': format, text: label }));
    }
    const dataRow = el('div', { class: 'btn-row' });
    if (tab === 'time') {
      dataRow.append(el('button', { type: 'button', 'data-action': 'export-data', text: t('ui.exportCsv') }));
      dataRow.append(el('button', { type: 'button', 'data-action': 'export-measurements', 'data-format': 'csv', text: t('ui.exportMeasurementsCsv') }));
      dataRow.append(el('button', { type: 'button', 'data-action': 'export-measurements', 'data-format': 'md', text: t('ui.exportMeasurementsMd') }));
    } else if (tab === 'spectrum') {
      dataRow.append(el('button', { type: 'button', 'data-action': 'export-spectrum', text: t('ui.exportSpectrumCsv') }));
    } else if (tab === 'filter') {
      dataRow.append(el('button', { type: 'button', 'data-action': 'export-filtered', text: t('ui.exportFilteredCsv') }));
    }
    return this.panel(`${t('ui.export')}`, el('div', { class: 'muted small', text: t('ui.exportChart') }), chartRow, el('div', { class: 'muted small', text: t('ui.exportData') }), dataRow);
  }

  private windowSelect(role: string, value: WindowName): HTMLElement {
    const select = el('select', { 'data-role': role }) as HTMLSelectElement;
    for (const w of WINDOW_NAMES) {
      const opt = el('option', { value: w, text: w === 'rect' ? 'Rectangular' : w[0].toUpperCase() + w.slice(1) }) as HTMLOptionElement;
      select.append(opt);
    }
    select.value = value;
    return select;
  }

  private spectrumSection(): HTMLElement {
    const opts = this.state.spectrumOpts;
    const scale = el('select', { 'data-role': 'spectrum-scale' }) as HTMLSelectElement;
    scale.append(el('option', { value: 'linear', text: t('ui.linear') }) as HTMLOptionElement, el('option', { value: 'db', text: t('ui.db') }) as HTMLOptionElement);
    scale.value = opts.db ? 'db' : 'linear';
    const freq = el('select', { 'data-role': 'spectrum-freq-scale' }) as HTMLSelectElement;
    freq.append(el('option', { value: 'linear', text: t('ui.linear') }) as HTMLOptionElement, el('option', { value: 'log', text: t('ui.log') }) as HTMLOptionElement);
    freq.value = opts.logX ? 'log' : 'linear';
    return this.panel(
      t('ui.spectrum'),
      this.channelSelect('active-channel'),
      el('div', { class: 'field' }, el('span', { text: t('ui.window') }), this.windowSelect('spectrum-window', opts.window)),
      el('div', { class: 'field' }, el('span', { text: t('ui.amplitudeAxis') }), scale),
      el('div', { class: 'field' }, el('span', { text: t('ui.frequencyAxis') }), freq),
    );
  }

  private spectrumMetricsSection(): HTMLElement {
    const s = this.state.spectrum;
    const body = el('div');
    if (!s) {
      body.append(el('p', { class: 'muted', text: t('ui.computing') }));
      return this.panel(t('ui.spectrumMetrics'), body);
    }
    const rows: Array<[string, string]> = [
      [t('ui.peakFreq'), formatSi(s.peak.freq, 'Hz')],
      [t('ui.thd'), `${s.thdPercent.toFixed(2)} %`],
      [t('ui.snr'), `${s.snr.toFixed(2)} dB`],
      [t('ui.sinad'), `${s.sinad.toFixed(2)} dB`],
      [t('ui.enob'), s.enob.toFixed(2)],
    ];
    const grid = el('div', { class: 'metric-grid' });
    for (const [k, v] of rows) grid.append(el('div', { class: 'metric' }, el('span', { class: 'muted', text: k }), el('b', { text: v })));
    body.append(grid);
    if (s.harmonics.length) {
      const list = el('div', { class: 'harmonic-list' });
      for (const h of s.harmonics.slice(0, 6)) {
        list.append(el('div', { class: 'harmonic-row' }, el('span', { text: `H${h.order} · ${formatSi(h.freq, 'Hz')}` }), el('span', { text: formatSi(h.amplitude, 'V') })));
      }
      body.append(el('h3', { text: t('ui.harmonics') }), list);
    }
    return this.panel(t('ui.spectrumMetrics'), body);
  }

  private spectrogramSection(): HTMLElement {
    const opts = this.state.spectrogramOpts;
    const size = el('select', { 'data-role': 'spectrogram-size' }) as HTMLSelectElement;
    for (const n of [256, 512, 1024, 2048, 4096, 8192]) size.append(el('option', { value: String(n), text: String(n) }) as HTMLOptionElement);
    size.value = String(opts.fftSize);
    const overlap = el('select', { 'data-role': 'spectrogram-overlap' }) as HTMLSelectElement;
    for (const [v, label] of [
      [0, '0 %'],
      [0.5, '50 %'],
      [0.75, '75 %'],
      [0.9, '90 %'],
    ] as const) {
      overlap.append(el('option', { value: String(v), text: label }) as HTMLOptionElement);
    }
    overlap.value = String(opts.overlap);
    return this.panel(
      t('ui.spectrogram'),
      this.channelSelect('active-channel'),
      el('div', { class: 'field' }, el('span', { text: t('ui.fftSize') }), size),
      el('div', { class: 'field' }, el('span', { text: t('ui.overlap') }), overlap),
      el('div', { class: 'field' }, el('span', { text: t('ui.window') }), this.windowSelect('spectrogram-window', opts.window)),
    );
  }

  private filterSection(): HTMLElement {
    const o = this.state.filterOpts;
    const impl = el('select', { 'data-role': 'filter-impl' }) as HTMLSelectElement;
    impl.append(el('option', { value: 'iir', text: t('ui.iir') }) as HTMLOptionElement, el('option', { value: 'fir', text: t('ui.fir') }) as HTMLOptionElement);
    impl.value = o.implementation;
    const kind = el('select', { 'data-role': 'filter-kind' }) as HTMLSelectElement;
    for (const k of ['lowpass', 'highpass', 'bandpass', 'bandstop'] as const) {
      kind.append(el('option', { value: k, text: t(`filter.${k}`) }) as HTMLOptionElement);
    }
    kind.value = o.kind;
    const cutoff = el('input', { type: 'number', value: String(o.cutoff), min: '0', step: 'any', 'data-role': 'filter-cutoff' });
    const band = o.kind === 'bandpass' || o.kind === 'bandstop';
    const cutoff2 = el('input', { type: 'number', value: String(o.cutoff2 ?? o.cutoff * 10), min: '0', step: 'any', 'data-role': 'filter-cutoff2' });
    const controls: Node[] = [];
    if (o.implementation === 'fir') {
      controls.push(el('div', { class: 'field' }, el('span', { text: t('ui.taps') }), el('input', { type: 'number', value: String(o.taps ?? 101), min: '3', step: '2', 'data-role': 'filter-taps' })));
      controls.push(el('div', { class: 'field' }, el('span', { text: t('ui.filterWindow') }), this.windowSelect('filter-window', o.firWindow ?? 'hamming')));
    } else {
      controls.push(el('div', { class: 'field' }, el('span', { text: t('ui.order') }), el('input', { type: 'number', value: String(o.order ?? 4), min: '2', max: '8', step: '2', 'data-role': 'filter-order' })));
    }
    const zeroPhase = el('input', { type: 'checkbox', 'data-role': 'filter-zero-phase' }) as HTMLInputElement;
    zeroPhase.checked = this.state.filterZeroPhase;
    const hasFiltered = this.state.filtered[this.state.activeChannel] !== null;
    return this.panel(
      t('ui.filter'),
      this.channelSelect('active-channel'),
      el('div', { class: 'field' }, el('span', { text: t('ui.filterImpl') }), impl),
      el('div', { class: 'field' }, el('span', { text: t('ui.filterType') }), kind),
      el('div', { class: 'field' }, el('span', { text: t('ui.cutoff') }), cutoff),
      ...(band ? [el('div', { class: 'field' }, el('span', { text: t('ui.cutoff2') }), cutoff2)] : []),
      ...controls,
      el('label', { class: 'check-row' }, zeroPhase, el('span', { text: t('ui.zeroPhase') })),
      el(
        'div',
        { class: 'btn-row' },
        el('button', { class: 'primary', type: 'button', 'data-action': 'apply-filter', text: t('ui.apply') }),
        ...(hasFiltered ? [el('button', { type: 'button', 'data-action': 'clear-filter', text: t('ui.before') })] : []),
      ),
      el('p', { class: 'hint', text: t('ui.filterHint') }),
    );
  }

  private renderReadout(r: ChartReadout): void {
    this.lastReadout = r;
    const node = this.root.querySelector('#readout');
    if (!node) return;
    clear(node);
    const unit = this.state.waveform?.channels[0]?.unit ?? '';
    const item = (label: string, value: string) => el('span', { class: 'readout-item' }, el('b', { text: `${label} ` }), el('span', { text: value }));
    node.append(
      item(t('ui.cursorA'), r.tA === null ? '—' : formatSi(r.tA, 's')),
      item(t('ui.cursorB'), r.tB === null ? '—' : formatSi(r.tB, 's')),
      item(t('ui.dt'), r.dt === null ? '—' : formatSi(r.dt, 's')),
      item(t('ui.invDt'), r.invDt === null ? '—' : formatSi(r.invDt, 'Hz')),
      item(t('ui.dv'), r.dv === null ? '—' : formatSi(r.dv, unit)),
    );
    const wf = this.state.waveform;
    if (wf && r.valuesA.length) {
      const values = wf.channels
        .map((ch, i) => `${ch.label}=${Number.isFinite(r.valuesA[i]) ? formatSi(r.valuesA[i], ch.unit) : '—'}`)
        .join(' · ');
      node.append(el('span', { class: 'readout-values', text: `${t('ui.cursorA')}: ${values}` }));
    }
  }

  private baseName(): string {
    const name = this.state.waveform?.sourceName ?? 'signal';
    return name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
  }

  private async exportChart(format: 'png' | 'svg' | 'pdf'): Promise<void> {
    if (this.state.tab === 'spectrogram') {
      if (format !== 'png') {
        this.setStatus(`${t('ui.exportPng')} ${t('ui.unsupported').toLowerCase()}`, 'error');
        return;
      }
      const blob = await this.spectrogramView.toPngBlob(2);
      if (blob) downloadBlob(`${this.baseName()}_spectrogram.png`, blob);
      return;
    }
    const spec = this.state.tab === 'spectrum' ? this.spectrumChart.toPlotSpec() : this.timeChart.toPlotSpec();
    if (!spec) return;
    if (format === 'png') {
      downloadBlob(`${this.baseName()}_${this.state.tab}.png`, await specToPngBlob(spec, 2));
    } else if (format === 'svg') {
      downloadText(`${this.baseName()}_${this.state.tab}.svg`, renderSvg(spec), 'image/svg+xml');
    } else {
      downloadBlob(`${this.baseName()}_${this.state.tab}.pdf`, new Blob([renderPdf(spec)], { type: 'application/pdf' }));
    }
  }

  private async exportTimeCsv(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const parts: BlobPart[] = [];
    const columns = wf.channels.map((ch, i) => ({
      name: ch.label,
      unit: ch.unit,
      values: this.state.filtered[i] ?? ch.samples,
    }));
    for (const chunk of tefitzcoCsvChunks({
      xName: 'time',
      xUnit: wf.meta.timeUnit || 's',
      x: timeArray(wf.time),
      columns,
      meta: { source: wf.sourceName },
      created: new Date().toISOString(),
    })) {
      parts.push(chunk);
    }
    downloadBlob(`${this.baseName()}_time.csv`, new Blob(parts, { type: 'text/csv' }));
  }

  private async exportFilteredCsv(): Promise<void> {
    const wf = this.state.waveform;
    if (!wf) return;
    const columns = wf.channels
      .map((ch, i) => ({ name: `${ch.label}_filtered`, unit: ch.unit, values: this.state.filtered[i] }))
      .filter((c): c is { name: string; unit: string; values: Float32Array } => c.values !== null);
    if (!columns.length) {
      this.setStatus(t('ui.before'), 'error');
      return;
    }
    const parts: BlobPart[] = [];
    for (const chunk of tefitzcoCsvChunks({
      xName: 'time',
      xUnit: wf.meta.timeUnit || 's',
      x: timeArray(wf.time),
      columns,
      meta: { source: wf.sourceName, filter: `${this.state.filterOpts.implementation}-${this.state.filterOpts.kind}` },
      created: new Date().toISOString(),
    })) {
      parts.push(chunk);
    }
    downloadBlob(`${this.baseName()}_filtered.csv`, new Blob(parts, { type: 'text/csv' }));
  }

  private async exportSpectrumCsv(): Promise<void> {
    const s = this.state.spectrum;
    const wf = this.state.waveform;
    if (!s || !wf) return;
    const ch = wf.channels[this.state.activeChannel];
    const csv = toTefitzcoCsv({
      xName: 'frequency',
      xUnit: 'Hz',
      x: s.freqs,
      columns: [
        { name: ch.label, unit: ch.unit || 'V', values: s.amplitude },
        { name: `${ch.label}_dB`, unit: 'dB', values: s.db },
      ],
      meta: { source: wf.sourceName, window: s.window },
      created: new Date().toISOString(),
    });
    downloadText(`${this.baseName()}_spectrum.csv`, csv, 'text/csv');
  }

  private exportMeasurements(format: 'csv' | 'md'): void {
    const m = this.state.measurements;
    if (!m) return;
    const channel = this.state.waveform?.channels[m.channel];
    const rows = m.measures.map((x) => ({
      channel: channel?.label ?? `CH${m.channel + 1}`,
      measurement: t(`m.${x.id}`),
      value: Number.isFinite(x.value) ? x.value : '',
      unit: x.unit,
      mean: x.mean ?? '',
      std: x.std ?? '',
    }));
    let text: string;
    if (format === 'csv') {
      const lines = ['channel,measurement,value,unit,mean,std'];
      for (const r of rows) lines.push([r.channel, r.measurement, r.value, r.unit, r.mean, r.std].join(','));
      if (this.state.phase?.valid) {
        lines.push([channel?.label ?? 'CH1', t('ui.phase'), this.state.phase.phase, 'deg', '', ''].join(','));
        lines.push([channel?.label ?? 'CH1', t('ui.delay'), this.state.phase.delay, 's', '', ''].join(','));
      }
      text = `${lines.join('\n')}\n`;
      downloadText(`${this.baseName()}_measurements.csv`, text, 'text/csv');
    } else {
      const lines = ['| Measurement | Value | Unit | Mean | Std |', '| --- | --- | --- | --- | --- |'];
      for (const r of rows) {
        lines.push(`| ${r.measurement} | ${typeof r.value === 'number' ? r.value.toPrecision(6) : '—'} | ${r.unit} | ${typeof r.mean === 'number' ? r.mean.toPrecision(6) : ''} | ${typeof r.std === 'number' ? r.std.toPrecision(6) : ''} |`);
      }
      if (this.state.phase?.valid) {
        lines.push(`| ${t('ui.phase')} | ${this.state.phase.phase.toFixed(2)} | ° | | |`);
        lines.push(`| ${t('ui.delay')} | ${this.state.phase.delay.toExponential(4)} | s | | |`);
      }
      text = `${lines.join('\n')}\n`;
      downloadText(`${this.baseName()}_measurements.md`, text, 'text/markdown');
    }
  }
}
