import { describe, expect, it } from 'vitest';
import { resolveHand, resolveTrick } from '../src/engine/resolution';
import { c } from './helpers';

const plays = (...ids: string[]) => ids.map((id, i) => ({ seat: i, card: c(id), covered: false }));

describe('Resolução de vaza', () => {
  const vira = c('5o'); // manilhas: 6

  it('vence a carta mais forte', () => {
    const r = resolveTrick(plays('3o', '2p', 'Ae', 'Kc'), 0, vira, 'tiedTrickLeader');
    expect(r).toEqual({ winnerTeam: 0, winnerSeat: 0, nextLeader: 0 });
  });

  it('manilha vence carta comum e zap vence tudo', () => {
    expect(resolveTrick(plays('3o', '6o', '3e', '3c'), 0, vira, 'tiedTrickLeader').winnerSeat).toBe(1);
    expect(resolveTrick(plays('6c', '6e', '6p', '6o'), 0, vira, 'tiedTrickLeader').winnerSeat).toBe(2);
  });

  it('empata quando as maiores são de duplas diferentes', () => {
    const r = resolveTrick(plays('3o', '3p', '4e', '4c'), 0, vira, 'tiedTrickLeader');
    expect(r.winnerTeam).toBeNull();
    expect(r.winnerSeat).toBeNull();
    expect(r.nextLeader).toBe(0);
  });

  it('empate com regra "firstTopCard" passa a vez para quem jogou a primeira maior', () => {
    const p = [
      { seat: 2, card: c('4e'), covered: false },
      { seat: 3, card: c('3p'), covered: false },
      { seat: 0, card: c('3o'), covered: false },
      { seat: 1, card: c('Ke'), covered: false },
    ];
    expect(resolveTrick(p, 2, vira, 'firstTopCard').nextLeader).toBe(3);
  });

  it('parceiros com a mesma maior carta vencem (não é empate)', () => {
    const r = resolveTrick(plays('3o', '2p', '3e', 'Kc'), 0, vira, 'tiedTrickLeader');
    expect(r.winnerTeam).toBe(0);
    expect(r.winnerSeat).toBe(0); // quem jogou primeiro a carta vencedora
  });

  it('carta coberta perde para qualquer carta aberta', () => {
    const p = [
      { seat: 0, card: c('6p'), covered: true },
      { seat: 1, card: c('4e'), covered: false },
      { seat: 2, card: c('3e'), covered: true },
      { seat: 3, card: c('5c'), covered: false },
    ];
    expect(resolveTrick(p, 0, vira, 'tiedTrickLeader').winnerSeat).toBe(3);
  });

  it('todas cobertas = empate', () => {
    const p = [0, 1, 2, 3].map((s) => ({ seat: s, card: c('3e'), covered: true }));
    expect(resolveTrick(p, 1, vira, 'tiedTrickLeader')).toEqual({ winnerTeam: null, winnerSeat: null, nextLeader: 1 });
  });
});

describe('Resolução da mão (desempates do Truco Paulista)', () => {
  it('fica indefinida após só uma vaza', () => {
    expect(resolveHand([0])).toBeUndefined();
    expect(resolveHand([null])).toBeUndefined();
  });
  it('quem vence duas vazas vence a mão', () => {
    expect(resolveHand([0, 0])).toBe(0);
    expect(resolveHand([1, 0, 1])).toBe(1);
    expect(resolveHand([0, 1, 0])).toBe(0);
  });
  it('vence a 1ª e empata a 2ª → vence quem ganhou a 1ª', () => {
    expect(resolveHand([1, null])).toBe(1);
  });
  it('empata a 1ª → vence quem ganhar a 2ª', () => {
    expect(resolveHand([null, 0])).toBe(0);
    expect(resolveHand([null, 1])).toBe(1);
  });
  it('empata a 1ª e a 2ª → decide a 3ª', () => {
    expect(resolveHand([null, null])).toBeUndefined();
    expect(resolveHand([null, null, 1])).toBe(1);
  });
  it('1 a 1 e empate na 3ª → vence quem ganhou a 1ª', () => {
    expect(resolveHand([0, 1, null])).toBe(0);
    expect(resolveHand([1, 0, null])).toBe(1);
  });
  it('três empates → empate total', () => {
    expect(resolveHand([null, null, null])).toBe('tie');
  });
  it('1 a 1 → indefinida até a 3ª', () => {
    expect(resolveHand([0, 1])).toBeUndefined();
  });
});
