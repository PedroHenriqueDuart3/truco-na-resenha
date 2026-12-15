/**
 * Configuração da variante de regras adotada.
 * Ver docs/REGRAS.md para a explicação de cada opção.
 */
export interface RulesConfig {
  /** Pontos para vencer a partida. */
  targetScore: number;
  /** Escada de apostas: mão normal, truco, seis, nove, doze. */
  betLadder: readonly number[];
  /** Habilita a mão de onze (dupla com 11 pontos decide se joga). */
  maoDeOnze: boolean;
  /** Valor da mão de onze quando a dupla decide jogar. */
  maoDeOnzeValue: number;
  /** Pontos entregues aos adversários quando a dupla com 11 corre. */
  maoDeOnzeRunPoints: number;
  /** Habilita a mão de ferro (11 x 11: jogo às cegas, vale 1, sem truco). */
  maoDeFerro: boolean;
  /** Permite jogar carta coberta (virada) a partir da 2ª vaza. */
  allowCoveredCards: boolean;
  /** O que acontece se as três vazas empatarem. 'nobody' = ninguém pontua; 'mao' = dupla do mão vence. */
  allTiedResult: 'nobody' | 'mao';
  /** Quem inicia a vaza seguinte a um empate. */
  tieNextLeader: 'tiedTrickLeader' | 'firstTopCard';
}

export const DEFAULT_RULES: RulesConfig = Object.freeze({
  targetScore: 12,
  betLadder: Object.freeze([1, 3, 6, 9, 12]),
  maoDeOnze: true,
  maoDeOnzeValue: 3,
  maoDeOnzeRunPoints: 1,
  maoDeFerro: true,
  allowCoveredCards: true,
  allTiedResult: 'nobody',
  tieNextLeader: 'tiedTrickLeader',
}) as RulesConfig;

export const BET_NAMES: Record<number, string> = { 3: 'TRUCO', 6: 'SEIS', 9: 'NOVE', 12: 'DOZE' };

export function nextBetValue(current: number, ladder: readonly number[] = DEFAULT_RULES.betLadder): number | null {
  const idx = ladder.indexOf(current);
  if (idx < 0 || idx >= ladder.length - 1) return null;
  return ladder[idx + 1];
}

export type GameModeId = 'paulista-2v2' | 'paulista-3v3' | 'paulista-1v1';

export interface GameModeInfo {
  id: GameModeId;
  name: string;
  description: string;
  players: number;
  enabled: boolean;
}

/** Modalidades disponíveis. Assentos pares formam um time e ímpares o outro. */
export const GAME_MODES: readonly GameModeInfo[] = [
  { id: 'paulista-2v2', name: 'Truco Paulista 2x2', description: 'Duplas sorteadas, até 12 pontos', players: 4, enabled: true },
  { id: 'paulista-3v3', name: 'Truco Paulista 3x3', description: 'Trios sorteados, até 12 pontos', players: 6, enabled: true },
  { id: 'paulista-1v1', name: 'Truco Paulista 1x1', description: 'Mano a mano, até 12 pontos', players: 2, enabled: true },
];

/** Maior mesa entre as modalidades (limite para validar assentos). */
export const MAX_SEATS = Math.max(...GAME_MODES.map((m) => m.players));

export function getMode(id: unknown): GameModeInfo | undefined {
  return GAME_MODES.find((m) => m.id === id);
}
