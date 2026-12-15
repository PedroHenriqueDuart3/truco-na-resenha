import { BET_NAMES, type TeamId } from '@truco/shared';

export type SeatPos = 'bottom' | 'right' | 'topright' | 'top' | 'topleft' | 'left';

/** Posição na tela relativa ao jogador local (ordem anti-horária: eu → direita → frente → esquerda). */
export function relPos(seat: number, mySeat: number, players = 4): SeatPos {
  const rel = (seat - mySeat + players) % players;
  // No mano a mano (1x1) o adversário senta de frente.
  if (players === 2) return rel === 0 ? 'bottom' : 'top';
  // No 3x3 os parceiros ficam nos cantos de cima, intercalados com os adversários.
  if (players === 6) return (['bottom', 'right', 'topright', 'top', 'topleft', 'left'] as const)[rel];
  return (['bottom', 'right', 'top', 'left'] as const)[rel];
}

/** Mesa mano a mano (1x1): sem parceiro, sem sinais e sem falas de dupla. */
export const isSolo = (players: number) => players === 2;

/** 3x3: dois parceiros em vez de um. */
export const isTrio = (players: number) => players === 6;

/** "dupla" no 2x2, "trio" no 3x3. */
export const teamWord = (players: number) => (isTrio(players) ? 'trio' : 'dupla');

export const usOrThem = (team: TeamId | null, myTeam: TeamId) => (team === null ? 'Ninguém' : team === myTeam ? 'Nós' : 'Eles');

export function betName(value: number): string {
  return BET_NAMES[value] ?? `${value}`;
}

export function valueLabel(value: number): string {
  return value === 1 ? '1 ponto' : `${value} pontos`;
}
