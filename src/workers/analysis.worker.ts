/// <reference lib="webworker" />
import { NeedsColumnSelection, parseCsvWaveform } from '../lib/parsers/csv-import';
import { parseWav } from '../lib/wav';
import { computeSpectrum } from '../lib/spectrum';
import { applyFilter, designFilter } from '../lib/filters';
import { computeSpectrogram } from '../lib/spectrogram';
import { measureChannel, measurePhase } from '../lib/measurements';
import type { WorkerErrorPayload, WorkerRequest, WorkerResponse } from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function collectBuffers(value: unknown, out: Set<ArrayBuffer>, seen: Set<unknown>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (ArrayBuffer.isView(value)) {
    out.add(value.buffer as ArrayBuffer);
    return;
  }
  if (value instanceof ArrayBuffer) {
    out.add(value);
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    collectBuffers((value as Record<string, unknown>)[key], out, seen);
  }
}

function transferables(value: unknown): Transferable[] {
  const buffers = new Set<ArrayBuffer>();
  collectBuffers(value, buffers, new Set());
  return [...buffers];
}

ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    let result: unknown;
    switch (req.kind) {
      case 'parseCsv':
        result = parseCsvWaveform(req.text, req.fileName, req.options);
        break;
      case 'wav':
        result = parseWav(req.buffer, req.fileName);
        break;
      case 'spectrum':
        result = computeSpectrum(req.samples, req.sampleRate, req.options);
        break;
      case 'filter':
        result = applyFilter(req.samples, designFilter(req.options, req.sampleRate), req.zeroPhase);
        break;
      case 'spectrogram':
        result = computeSpectrogram(req.samples, req.sampleRate, req.options);
        break;
      case 'measure':
        result = measureChannel(req.samples, req.time, req.channel, req.name, req.options);
        break;
      case 'phase':
        result = measurePhase(req.a, req.b, req.time, req.options);
        break;
    }
    const response: WorkerResponse = { id: req.id, ok: true, result };
    ctx.postMessage(response, transferables(result));
  } catch (err) {
    const error: WorkerErrorPayload = { message: err instanceof Error ? err.message : String(err) };
    if (err instanceof NeedsColumnSelection) error.scan = err.scan;
    const response: WorkerResponse = { id: req.id, ok: false, error };
    ctx.postMessage(response);
  }
};
