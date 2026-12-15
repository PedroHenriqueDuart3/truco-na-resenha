/**
 * Síntese procedural de efeitos sonoros (100% originais, gerados por código).
 * Roda dentro do Web Worker: gera os samples PCM e os transfere para a thread
 * principal, que apenas os embrulha em AudioBuffers — sem travar a interface.
 */

export const SOUND_NAMES = ['deal', 'play', 'truco', 'accept', 'run', 'trick', 'win', 'lose', 'pop', 'signal', 'turn', 'click'] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

type Gen = (t: number, i: number) => number;

function render(sampleRate: number, seconds: number, gen: Gen): Float32Array {
  const n = Math.floor(sampleRate * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = gen(i / sampleRate, i);
  // normaliza e aplica fade-out curto para evitar estalos
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const gain = peak > 0 ? 0.9 / peak : 1;
  const fade = Math.min(n, Math.floor(sampleRate * 0.01));
  for (let i = 0; i < n; i++) {
    out[i] *= gain;
    if (i >= n - fade) out[i] *= (n - i) / fade;
  }
  return out;
}

/** Ruído com semente (determinístico). */
function noise(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

const env = (t: number, attack: number, decay: number) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));
const TAU = Math.PI * 2;

/** Filtro passa-baixa de um polo, aplicado a um gerador de ruído. */
function lowpassNoise(sampleRate: number, cutoff: number, seed: number) {
  const n = noise(seed);
  const a = Math.exp((-TAU * cutoff) / sampleRate);
  let y = 0;
  return () => (y = (1 - a) * n() + a * y);
}

function tone(freq: (t: number) => number, sampleRate: number, shape: 'sine' | 'tri' | 'saw' | 'square' = 'sine') {
  let phase = 0;
  return (t: number) => {
    phase += freq(t) / sampleRate;
    const p = phase % 1;
    switch (shape) {
      case 'tri': return 1 - 4 * Math.abs(p - 0.5);
      case 'saw': return 2 * p - 1;
      case 'square': return p < 0.5 ? 0.6 : -0.6;
      default: return Math.sin(TAU * p);
    }
  };
}

export function synthesizeAll(sampleRate: number): Record<SoundName, Float32Array> {
  const sr = sampleRate;

  const deal = (() => {
    const lp = lowpassNoise(sr, 4500, 7);
    const hp = noise(3);
    return render(sr, 0.16, (t) => (lp() * 0.7 + hp() * 0.15) * env(t, 0.008, 0.035) * (1 + 0.5 * Math.sin(TAU * 40 * t)));
  })();

  const play = (() => {
    const lp = lowpassNoise(sr, 2600, 11);
    const thump = tone(() => 140, sr);
    return render(sr, 0.22, (t) => lp() * env(t, 0.002, 0.03) * 1.2 + thump(t) * env(t, 0.004, 0.06) * 0.6);
  })();

  const truco = (() => {
    const notes = [220, 277.18, 329.63, 440];
    const oscs = notes.map((f) => tone((t) => f * (1 + 0.006 * Math.sin(TAU * 6 * t)), sr, 'saw'));
    const hit = lowpassNoise(sr, 1800, 5);
    let y = 0;
    return render(sr, 0.75, (t) => {
      const raw = oscs.reduce((acc, o) => acc + o(t), 0) / notes.length;
      y = y + 0.18 * (raw - y); // suaviza o "metal"
      return y * env(t, 0.02, 0.28) + hit() * env(t, 0.001, 0.04) * 0.8;
    });
  })();

  const accept = (() => {
    const a = tone((t) => (t < 0.09 ? 660 : 990), sr, 'tri');
    return render(sr, 0.3, (t) => a(t) * env(t % 0.09, 0.005, 0.07) * (t < 0.27 ? 1 : 0));
  })();

  const run = (() => {
    const a = tone((t) => 420 * Math.pow(0.45, t / 0.5), sr, 'tri');
    return render(sr, 0.55, (t) => a(t) * env(t, 0.01, 0.25));
  })();

  const trick = (() => {
    const a = tone(() => 1046.5, sr);
    const b = tone(() => 1568, sr);
    return render(sr, 0.45, (t) => (a(t) * 0.7 + b(t) * 0.35) * env(t, 0.003, 0.14));
  })();

  const arpeggio = (freqs: number[], step: number, shape: 'sine' | 'tri' | 'square') => {
    const oscs = freqs.map((f) => tone(() => f, sr, shape));
    return render(sr, step * freqs.length + 0.5, (t) => {
      let v = 0;
      oscs.forEach((o, i) => {
        const start = i * step;
        if (t >= start) v += o(t) * env(t - start, 0.006, i === freqs.length - 1 ? 0.35 : 0.16);
        else o(t);
      });
      return v;
    });
  };

  const win = arpeggio([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.09, 'tri');
  const lose = arpeggio([392, 349.23, 311.13, 261.63], 0.13, 'tri');

  const pop = (() => {
    const a = tone((t) => 320 + 1600 * Math.min(1, t / 0.06), sr);
    return render(sr, 0.1, (t) => a(t) * env(t, 0.004, 0.03));
  })();

  const signal = (() => {
    const a = tone(() => 1400, sr);
    return render(sr, 0.18, (t) => a(t) * (env(t, 0.002, 0.02) + (t > 0.08 ? env(t - 0.08, 0.002, 0.025) : 0)));
  })();

  const turn = (() => {
    const a = tone(() => 880, sr);
    const b = tone(() => 1320, sr);
    return render(sr, 0.5, (t) => (a(t) + 0.5 * b(t)) * env(t, 0.004, 0.18) * 0.7);
  })();

  const click = (() => {
    const lp = lowpassNoise(sr, 6000, 2);
    return render(sr, 0.04, (t) => lp() * env(t, 0.001, 0.006));
  })();

  return { deal, play, truco, accept, run, trick, win, lose, pop, signal, turn, click };
}
