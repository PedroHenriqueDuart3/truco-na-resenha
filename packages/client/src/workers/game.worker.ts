/// <reference lib="webworker" />
/**
 * Web Worker do cliente. Tarefas pesadas fora da thread de UI:
 *  1. síntese dos efeitos sonoros (PCM transferido sem cópia);
 *  2. análise de Monte Carlo da força da mão, recalculada a cada jogada.
 * Nenhuma regra crítica vive aqui: o servidor é a única autoridade da partida.
 */
import { analyzeHand, type AnalysisRequest, type AnalysisResult } from './handAnalysis';
import { synthesizeAll, type SoundName } from './synth';

export type WorkerRequest =
  | { type: 'synth'; sampleRate: number }
  | { type: 'analyze'; reqId: number; payload: AnalysisRequest };

export type WorkerResponse =
  | { type: 'sounds'; sampleRate: number; sounds: Partial<Record<SoundName, Float32Array>> }
  | { type: 'analysis'; reqId: number; result: AnalysisResult };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'synth') {
    const sounds = synthesizeAll(msg.sampleRate);
    const transfer = Object.values(sounds).map((a) => a.buffer as ArrayBuffer);
    const res: WorkerResponse = { type: 'sounds', sampleRate: msg.sampleRate, sounds };
    ctx.postMessage(res, transfer);
  } else if (msg.type === 'analyze') {
    const res: WorkerResponse = { type: 'analysis', reqId: msg.reqId, result: analyzeHand(msg.payload) };
    ctx.postMessage(res);
  }
};
