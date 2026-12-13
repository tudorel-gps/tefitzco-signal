import type { CsvScan } from '../lib/csv';
import type { CsvImportOptions } from '../lib/parsers/csv-import';
import type { SpectrumOptions } from '../lib/spectrum';
import type { FilterOptions } from '../lib/filters';
import type { SpectrogramOptions } from '../lib/spectrogram';
import type { MeasureOptions } from '../lib/measurements';
import type { TimeBase } from '../lib/types';

export type WorkerTask =
  | { kind: 'parseCsv'; text: string; fileName: string; options: CsvImportOptions }
  | { kind: 'wav'; buffer: ArrayBuffer; fileName: string }
  | { kind: 'spectrum'; samples: Float32Array; sampleRate: number; options: SpectrumOptions }
  | { kind: 'filter'; samples: Float32Array; sampleRate: number; options: FilterOptions; zeroPhase: boolean }
  | { kind: 'spectrogram'; samples: Float32Array; sampleRate: number; options: SpectrogramOptions }
  | { kind: 'measure'; samples: Float32Array; time: TimeBase; channel: number; name: string; options: MeasureOptions }
  | { kind: 'phase'; a: Float32Array; b: Float32Array; time: TimeBase; options: MeasureOptions };

export type WorkerRequest = WorkerTask & { id: number };

export interface WorkerErrorPayload {
  message: string;
  scan?: CsvScan;
}

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: WorkerErrorPayload };
