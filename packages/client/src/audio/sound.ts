/**
 * Reprodução de efeitos sonoros com Web Audio. Os samples são gerados no Worker
 * na primeira interação do usuário (exigência dos navegadores móveis).
 */
import type { SoundName } from '../workers/synth';
import { synthesizeSounds } from '../workers/workerClient';

let ctx: AudioContext | null = null;
let buffers: Partial<Record<SoundName, AudioBuffer>> = {};
let loading: Promise<void> | null = null;
let enabled = true;
let master: GainNode | null = null;

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (on) void unlockAudio();
}

/** Deve ser chamado a partir de um gesto do usuário (toque/clique). */
export function unlockAudio(): Promise<void> {
  if (!enabled) return Promise.resolve();
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return Promise.resolve();
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  if (!loading) {
    const c = ctx;
    loading = synthesizeSounds(c.sampleRate).then((raw) => {
      for (const [name, data] of Object.entries(raw) as [SoundName, Float32Array][]) {
        const buf = c.createBuffer(1, data.length, c.sampleRate);
        buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        buffers[name] = buf;
      }
    });
  }
  return loading;
}

const VOLUME: Partial<Record<SoundName, number>> = { click: 0.35, deal: 0.5, signal: 0.6, pop: 0.6, turn: 0.55, truco: 0.9 };

export function playSound(name: SoundName, delayMs = 0) {
  if (!enabled || !ctx || !master) return;
  const buf = buffers[name];
  if (!buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = VOLUME[name] ?? 0.8;
  src.playbackRate.value = name === 'deal' || name === 'play' ? 0.92 + Math.random() * 0.16 : 1;
  src.connect(g).connect(master);
  src.start(ctx.currentTime + delayMs / 1000);
}

export function resetAudioForTests() {
  buffers = {};
}
