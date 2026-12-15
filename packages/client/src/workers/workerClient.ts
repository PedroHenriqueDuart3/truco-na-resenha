/**
 * Ponte com o Web Worker (instância única, criada sob demanda).
 * Pedidos de análise antigos são descartados: só a resposta mais recente importa.
 */
import type { AnalysisRequest, AnalysisResult } from './handAnalysis';
import type { SoundName } from './synth';
import type { WorkerRequest, WorkerResponse } from './game.worker';

let worker: Worker | null = null;
let reqSeq = 0;
const pending = new Map<number, (r: AnalysisResult) => void>();
let soundsWaiter: ((s: Partial<Record<SoundName, Float32Array>>) => void) | null = null;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./game.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'analysis') {
        const cb = pending.get(msg.reqId);
        pending.delete(msg.reqId);
        cb?.(msg.result);
      } else if (msg.type === 'sounds') {
        soundsWaiter?.(msg.sounds);
        soundsWaiter = null;
      }
    };
  }
  return worker;
}

function post(msg: WorkerRequest) {
  getWorker().postMessage(msg);
}

export function synthesizeSounds(sampleRate: number): Promise<Partial<Record<SoundName, Float32Array>>> {
  return new Promise((resolve) => {
    soundsWaiter = resolve;
    post({ type: 'synth', sampleRate });
  });
}

/** Analisa a mão; resolve null se um pedido mais novo chegar antes. */
export function analyzeInWorker(payload: AnalysisRequest): Promise<AnalysisResult | null> {
  const reqId = ++reqSeq;
  for (const [id, cb] of pending) {
    pending.delete(id);
    (cb as unknown as (r: AnalysisResult | null) => void)(null);
  }
  return new Promise((resolve) => {
    pending.set(reqId, resolve as (r: AnalysisResult) => void);
    post({ type: 'analyze', reqId, payload });
  });
}
