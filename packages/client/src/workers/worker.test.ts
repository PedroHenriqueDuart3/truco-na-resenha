import { describe, expect, it } from 'vitest';
import { parseCardId, type Card } from '@truco/shared';
import { analyzeHand } from './handAnalysis';
import { SOUND_NAMES, synthesizeAll } from './synth';
import { relPos } from '../lib/seats';

const c = (id: string) => parseCardId(id) as Card;

describe('Análise da mão (Web Worker)', () => {
  it('zap tem chance máxima de vencer; 4 comum quase nunca vence', () => {
    const r = analyzeHand({ hand: [c('6p'), c('4e'), c('Ko')], vira: c('5o'), seen: [], opponentCards: 3, seed: 1 });
    const zap = r.cards.find((x) => x.id === '6p')!;
    const four = r.cards.find((x) => x.id === '4e')!;
    expect(zap.manilha).toBe(true);
    expect(zap.beatProb).toBe(1);
    expect(four.beatProb).toBeLessThan(0.02);
  });

  it('mão com manilhas é mais forte que mão de cartas baixas', () => {
    const strong = analyzeHand({ hand: [c('6p'), c('6c'), c('3o')], vira: c('5o'), seen: [], opponentCards: 3, seed: 2 });
    const weak = analyzeHand({ hand: [c('4e'), c('5c'), c('7o')], vira: c('5o'), seen: [], opponentCards: 3, seed: 2 });
    expect(strong.strength).toBeGreaterThan(weak.strength);
    expect(['Forte', 'Muito forte']).toContain(strong.label);
    expect(weak.label).toBe('Fraca');
  });

  it('usa as cartas já vistas: se o zap já saiu, a copas vira a maior', () => {
    const r = analyzeHand({ hand: [c('6c')], vira: c('5o'), seen: [c('6p')], opponentCards: 1, seed: 3 });
    expect(r.cards[0].beatProb).toBe(1);
  });
});

describe('Síntese de áudio (Web Worker)', () => {
  it('gera todos os sons, normalizados e sem valores inválidos', () => {
    const sounds = synthesizeAll(22050);
    for (const name of SOUND_NAMES) {
      const s = sounds[name];
      expect(s.length).toBeGreaterThan(100);
      let peak = 0;
      for (const v of s) {
        expect(Number.isFinite(v)).toBe(true);
        peak = Math.max(peak, Math.abs(v));
      }
      expect(peak).toBeLessThanOrEqual(0.9001);
      expect(peak).toBeGreaterThan(0.3);
    }
  });
});

describe('Posições na mesa', () => {
  it('eu embaixo, parceiro em cima, adversários nas laterais', () => {
    expect(relPos(2, 2)).toBe('bottom');
    expect(relPos(3, 2)).toBe('right');
    expect(relPos(0, 2)).toBe('top');
    expect(relPos(1, 2)).toBe('left');
    // 3x3: adversários e parceiros intercalados, parceiros nos cantos de cima.
    expect([0, 1, 2, 3, 4, 5].map((s) => relPos(s, 0, 6))).toEqual(['bottom', 'right', 'topright', 'top', 'topleft', 'left']);
    expect(relPos(1, 5, 6)).toBe('topright');
    // 1x1: o adversário fica sempre à frente.
    expect(relPos(1, 0, 2)).toBe('top');
    expect(relPos(0, 1, 2)).toBe('top');
    expect(relPos(1, 1, 2)).toBe('bottom');
  });
});
