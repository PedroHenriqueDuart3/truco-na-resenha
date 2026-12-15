/**
 * Modelos internos da engine. Todo o estado é JSON puro (serializável),
 * o que permite snapshots para sobreviver a reinícios do servidor.
 */
import type {
  Card,
  GameEvent,
  HandKind,
  HandResultView,
  MatchPhase,
  RulesConfig,
  Seat,
  TeamId,
} from '@truco/shared';

export type { Seat, TeamId };

export interface PlayedCard {
  seat: Seat;
  card: Card;
  covered: boolean;
}

/** Uma vaza (rodada de uma carta por jogador). */
export interface Trick {
  leader: Seat;
  plays: PlayedCard[];
  /** null = empate ("cangou"). */
  winnerTeam: TeamId | null;
  winnerSeat: Seat | null;
}

export interface BetRequest {
  value: number;
  previousValue: number;
  requesterSeat: Seat;
  requesterTeam: TeamId;
}

export type HandResult = HandResultView;

/** Uma mão (Round): 3 cartas por jogador, até 3 vazas. */
export interface Round {
  number: number;
  dealer: Seat;
  /** Primeiro a jogar ("mão"). */
  mao: Seat;
  kind: HandKind;
  onzeTeam: TeamId | null;
  vira: Card;
  hands: Card[][];
  tricks: Trick[];
  current: { leader: Seat; plays: PlayedCard[] };
  turn: Seat;
  /** Valor aceito da mão. */
  value: number;
  bet: BetRequest | null;
  /** Dupla que tem o direito de pedir o próximo aumento (null = qualquer uma). */
  raiseRight: TeamId | null;
  /** Vencedor já definido, aguardando a exibição da vaza final. */
  decided: { winnerTeam: TeamId | null; reason: HandResult['reason'] } | null;
  result: HandResult | null;
}

export interface PlayerStats {
  tricksWon: number;
  trucosCalled: number;
  cardsPlayed: number;
  manilhasPlayed: number;
}

/** Estado completo de uma partida (Match / GameState). */
export interface MatchState {
  rules: RulesConfig;
  playerCount: number;
  score: [number, number];
  phase: MatchPhase;
  round: Round;
  handsWon: [number, number];
  biggestBet: number;
  winner: TeamId | null;
  finishReason: 'points' | 'abandon' | null;
  abandonedSeat: Seat | null;
  stats: PlayerStats[];
  startedAt: number;
  finishedAt: number | null;
  eventSeq: number;
  events: GameEvent[];
  /** Incrementa a cada mudança — usado para versionar a visão enviada aos clientes. */
  version: number;
}

export type ActionResult = { ok: true } | { ok: false; code: import('@truco/shared').ErrorCode; message: string };

export const teamOf = (seat: Seat): TeamId => (seat % 2) as TeamId;
export const otherTeam = (team: TeamId): TeamId => (team === 0 ? 1 : 0);
