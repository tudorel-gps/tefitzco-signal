import type { CsvScan } from '../lib/csv';
import type { WorkerRequest, WorkerResponse, WorkerTask } from '../workers/protocol';

export class WorkerTaskError extends Error {
  scan?: CsvScan;
  constructor(message: string, scan?: CsvScan) {
    super(message);
    this.name = 'WorkerTaskError';
    this.scan = scan;
  }
}

export class WorkerUnavailable extends Error {
  constructor() {
    super('worker-unavailable');
    this.name = 'WorkerUnavailable';
  }
}

/** Promise-based client for the analysis Web Worker. */
export class AnalysisWorkerClient {
  private worker: Worker | null = null;
  private seq = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor() {
    try {
      if (typeof Worker === 'undefined') throw new Error('no-worker');
      this.worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        const job = this.pending.get(res.id);
        if (!job) return;
        this.pending.delete(res.id);
        if (res.ok) job.resolve(res.result);
        else job.reject(new WorkerTaskError(res.error.message, res.error.scan));
      };
      this.worker.onerror = () => {
        for (const job of this.pending.values()) job.reject(new WorkerUnavailable());
        this.pending.clear();
      };
    } catch {
      this.worker = null;
    }
  }

  get available(): boolean {
    return this.worker !== null;
  }

  call<T>(task: WorkerTask, transfer: Transferable[] = []): Promise<T> {
    if (!this.worker) return Promise.reject(new WorkerUnavailable());
    const id = this.seq++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      const request: WorkerRequest = { ...task, id };
      this.worker!.postMessage(request, transfer);
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const job of this.pending.values()) job.reject(new WorkerUnavailable());
    this.pending.clear();
  }
}
