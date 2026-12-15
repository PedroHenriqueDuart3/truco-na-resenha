import { BET_NAMES, TEAM_NAMES, type TeamId } from '@truco/shared';

export type SeatPos = 'bottom' | 'right' | 'top' | 'left';

/** Posição na tela relativa ao jogador local (ordem anti-horária: eu → direita → frente → esquerda). */
export function relPos(seat: number, mySeat: number, players = 4): SeatPos {
  const rel = (seat - mySeat + players) % players;
  return (['bottom', 'right', 'top', 'left'] as const)[rel];
}

export const teamName = (team: TeamId) => TEAM_NAMES[team];
export const usOrThem = (team: TeamId | null, myTeam: TeamId) => (team === null ? 'Ninguém' : team === myTeam ? 'Nós' : 'Eles');

export function betName(value: number): string {
  return BET_NAMES[value] ?? `${value}`;
}

export function valueLabel(value: number): string {
  return value === 1 ? '1 ponto' : `${value} pontos`;
}
