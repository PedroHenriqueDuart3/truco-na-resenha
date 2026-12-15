/**
 * Resolução de vazas e de mãos — funções puras, cobertas por testes.
 *
 * VAZA: vence a carta mais forte. Se as cartas mais fortes forem de duplas
 * diferentes, a vaza EMPATA ("cangou"). Se as mais fortes forem de parceiros,
 * a dupla vence normalmente.
 *
 * MÃO (até 3 vazas) — regras de desempate do Truco Paulista:
 *  1. Quem vencer 2 vazas vence a mão.
 *  2. Empate na 1ª → vence quem ganhar a 2ª. Se a 2ª também empatar, decide a 3ª.
 *  3. Vitória na 1ª e empate na 2ª → vence quem ganhou a 1ª.
 *  4. 1-1 e empate na 3ª → vence quem ganhou a 1ª.
 *  5. Três empates → ninguém pontua (configurável: dupla do "mão" vence).
 */
import { cardPower, COVERED_POWER, type Card, type RulesConfig } from '@truco/shared';
import type { PlayedCard, Seat, TeamId } from './types';
import { teamOf } from './types';

export interface TrickOutcome {
  winnerTeam: TeamId | null;
  winnerSeat: Seat | null;
  nextLeader: Seat;
}

export function playPower(play: PlayedCard, vira: Card): number {
  return play.covered ? COVERED_POWER : cardPower(play.card, vira);
}

export function resolveTrick(
  plays: readonly PlayedCard[],
  leader: Seat,
  vira: Card,
  tieNextLeader: RulesConfig['tieNextLeader'],
): TrickOutcome {
  if (plays.length === 0) throw new Error('Vaza sem cartas');
  const powers = plays.map((p) => playPower(p, vira));
  const top = Math.max(...powers);
  const topPlays = plays.filter((_, i) => powers[i] === top);
  const teams = new Set(topPlays.map((p) => teamOf(p.seat)));

  // Todas cobertas, ou maiores cartas de duplas diferentes → empate.
  if (top === COVERED_POWER || teams.size > 1) {
    const nextLeader = tieNextLeader === 'firstTopCard' ? topPlays[0].seat : leader;
    return { winnerTeam: null, winnerSeat: null, nextLeader };
  }
  const winnerSeat = topPlays[0].seat;
  return { winnerTeam: teamOf(winnerSeat), winnerSeat, nextLeader: winnerSeat };
}

/** Resultado de cada vaza: dupla vencedora ou null (empate). */
export type TrickResults = readonly (TeamId | null)[];

/**
 * Retorna a dupla vencedora da mão, 'tie' (empate total) ou undefined se ainda indefinida.
 */
export function resolveHand(results: TrickResults): TeamId | 'tie' | undefined {
  const wins = [0, 0];
  for (const r of results) if (r !== null) wins[r]++;
  if (wins[0] >= 2) return 0;
  if (wins[1] >= 2) return 1;

  if (results.length >= 2) {
    const [first, second] = results;
    if (first === null && second !== null) return second; // empatou a 1ª, ganhou a 2ª
    if (first !== null && second === null) return first; // ganhou a 1ª, empatou a 2ª
  }
  if (results.length >= 3) {
    const [first, second, third] = results;
    if (third !== null) return third;
    if (first !== null) return first; // 1-1 e empate na 3ª: vale a 1ª
    if (second !== null) return second;
    return 'tie';
  }
  return undefined;
}
