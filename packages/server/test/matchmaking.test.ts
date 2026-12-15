import { describe, expect, it } from 'vitest';
import { drawSeats, Matchmaker } from '../src/matchmaking/Matchmaker';
import { cryptoRng } from '../src/engine/rng';

describe('Matchmaker', () => {
  it('forma partidas apenas com 4 jogadores, em ordem de chegada', () => {
    const mm = new Matchmaker();
    for (const p of ['a', 'b', 'c']) mm.join(p, 'paulista-2v2');
    expect(mm.take('paulista-2v2')).toBeNull();
    mm.join('d', 'paulista-2v2');
    mm.join('e', 'paulista-2v2');
    expect(mm.take('paulista-2v2')).toEqual(['a', 'b', 'c', 'd']);
    expect(mm.waiting('paulista-2v2')).toEqual(['e']);
  });

  it('entrar de novo não duplica o jogador; sair remove', () => {
    const mm = new Matchmaker();
    mm.join('a', 'paulista-2v2');
    mm.join('a', 'paulista-2v2');
    expect(mm.waiting('paulista-2v2')).toEqual(['a']);
    expect(mm.leave('a')).toBe('paulista-2v2');
    expect(mm.leave('a')).toBeNull();
  });

  it('modalidades têm filas isoladas', () => {
    const mm = new Matchmaker();
    for (const p of ['a', 'b']) mm.join(p, 'paulista-1v1');
    for (const p of ['c', 'd', 'e']) mm.join(p, 'paulista-2v2');
    expect(mm.take('paulista-2v2')).toBeNull();
    expect(mm.take('paulista-1v1')).toEqual(['a', 'b']);
  });
});

describe('Sorteio de duplas', () => {
  it('as 3 combinações de duplas possíveis ocorrem com frequência equilibrada', () => {
    const counts: Record<string, number> = {};
    const N = 30_000;
    for (let i = 0; i < N; i++) {
      const seats = drawSeats(['P', 'J', 'M', 'L'], cryptoRng);
      // dupla do Pedro: quem senta à frente dele (assento + 2)
      const p = seats.indexOf('P');
      const partner = seats[(p + 2) % 4];
      counts[partner] = (counts[partner] ?? 0) + 1;
    }
    expect(Object.keys(counts).sort()).toEqual(['J', 'L', 'M']);
    for (const n of Object.values(counts)) expect(Math.abs(n - N / 3) / (N / 3)).toBeLessThan(0.05);
  });

  it('o assento inicial também é aleatório', () => {
    const firstSeat: Record<string, number> = {};
    for (let i = 0; i < 8000; i++) {
      const s = drawSeats(['P', 'J', 'M', 'L'], cryptoRng);
      firstSeat[s[0]] = (firstSeat[s[0]] ?? 0) + 1;
    }
    for (const n of Object.values(firstSeat)) expect(n).toBeGreaterThan(1600);
  });
});
