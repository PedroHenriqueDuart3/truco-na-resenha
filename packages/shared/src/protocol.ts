/**
 * Contrato de comunicação cliente ⇄ servidor (Socket.IO).
 *
 * Princípio: o servidor é a autoridade. O cliente só envia INTENÇÕES
 * (jogar a carta X, pedir truco, responder) e recebe uma VISÃO personalizada
 * do estado (PlayerView), que nunca contém cartas de outros jogadores.
 */
import type { Card, CardId } from './cards';
import type { BotLevelId } from './bots';
import type { Avatar } from './catalog';
import type { GameModeId } from './rules';

export type Seat = number;
export type TeamId = 0 | 1;

/* ------------------------------------------------------------------ */
/* Ações do jogador                                                     */
/* ------------------------------------------------------------------ */

export type PlayerAction =
  | { type: 'play'; cardId: CardId; covered?: boolean }
  | { type: 'truco' }
  | { type: 'respond'; response: 'accept' | 'run' | 'raise' }
  | { type: 'maoDeOnze'; decision: 'play' | 'run' };

export interface ActionEnvelope {
  /** ID único gerado no cliente — protege contra reenvio/duplicidade. */
  actionId: string;
  action: PlayerAction;
}

export type Ack<T = unknown> = { ok: true; data?: T; duplicate?: boolean } | { ok: false; code: ErrorCode; message: string };

export type ErrorCode =
  | 'INVALID_PAYLOAD'
  | 'RATE_LIMITED'
  | 'NO_SESSION'
  | 'NO_PROFILE'
  | 'INVALID_NICKNAME'
  | 'INVALID_AVATAR'
  | 'INVALID_MODE'
  | 'INVALID_LEVEL'
  | 'ALREADY_IN_GAME'
  | 'NOT_IN_GAME'
  | 'NOT_YOUR_TURN'
  | 'INVALID_ACTION'
  | 'CARD_NOT_IN_HAND'
  | 'BET_PENDING'
  | 'NOT_ALLOWED'
  | 'GAME_OVER'
  | 'TABLE_NOT_FOUND'
  | 'WRONG_CODE'
  | 'TABLE_FULL'
  | 'TABLE_LOCKED'
  | 'TABLE_BUSY'
  | 'NOT_HOST'
  | 'SEAT_TAKEN'
  | 'TABLE_NOT_READY'
  | 'INTERNAL';

/* ------------------------------------------------------------------ */
/* Visão do jogo (por jogador)                                          */
/* ------------------------------------------------------------------ */

export type MatchPhase = 'maoDeOnzeDecision' | 'playing' | 'trickEnd' | 'handEnd' | 'finished';
export type HandKind = 'normal' | 'maoDeOnze' | 'maoDeFerro';

export interface PublicPlayer {
  seat: Seat;
  playerId: string;
  nickname: string;
  avatar: Avatar;
  team: TeamId;
  connected: boolean;
  /** Nível do robô, ou null para pessoas. Robôs são sempre identificados na mesa. */
  bot: BotLevelId | null;
  cardsInHand: number;
  isDealer: boolean;
  isMao: boolean;
}

/** Carta jogada na mesa. Carta coberta: card = null para todos, exceto o dono. */
export interface TablePlay {
  seat: Seat;
  card: Card | null;
  covered: boolean;
}

export interface TrickSummary {
  winnerTeam: TeamId | null;
  winnerSeat: Seat | null;
}

/** Carta na mão do jogador. Na mão de ferro as cartas são ocultas até para o dono. */
export interface HandCard {
  id: CardId;
  card: Card | null;
}

export interface BetView {
  value: number;
  previousValue: number;
  requesterSeat: Seat;
  requesterTeam: TeamId;
}

export interface LegalActions {
  play: boolean;
  playCovered: boolean;
  /** Próximo valor que pode ser pedido (truco/seis/nove/doze) ou null. */
  truco: number | null;
  respond: boolean;
  /** Valor para aumentar na resposta, ou null. */
  raiseTo: number | null;
  maoDeOnze: boolean;
}

export interface HandResultView {
  winnerTeam: TeamId | null;
  points: number;
  reason: 'tricks' | 'run' | 'maoDeOnzeRun' | 'allTied';
}

export interface PlayerStatsView {
  seat: Seat;
  tricksWon: number;
  trucosCalled: number;
  cardsPlayed: number;
  manilhasPlayed: number;
}

export interface MatchResultView {
  winnerTeam: TeamId;
  reason: 'points' | 'abandon';
  abandonedSeat: Seat | null;
  finalScore: [number, number];
  handsPlayed: number;
  handsWon: [number, number];
  biggestBet: number;
  durationMs: number;
  stats: PlayerStatsView[];
}

export type GameEvent = { seq: number } & (
  | { type: 'handStart'; hand: number; dealer: Seat; mao: Seat; kind: HandKind }
  | { type: 'cardPlayed'; seat: Seat; covered: boolean; cardId: CardId | null }
  | { type: 'betCalled'; seat: Seat; team: TeamId; value: number }
  | { type: 'betAccepted'; seat: Seat; team: TeamId; value: number }
  | { type: 'betRun'; seat: Seat; team: TeamId; value: number }
  | { type: 'onzeDecision'; seat: Seat; team: TeamId; decision: 'play' | 'run' }
  | { type: 'trickEnd'; index: number; winnerTeam: TeamId | null; winnerSeat: Seat | null }
  | { type: 'handEnd'; winnerTeam: TeamId | null; points: number; reason: HandResultView['reason'] }
  | { type: 'matchEnd'; winnerTeam: TeamId; reason: 'points' | 'abandon' }
  | { type: 'autoPlay'; seat: Seat }
);

export type GameEventType = GameEvent['type'];

export interface PlayerView {
  roomId: string;
  mode: GameModeId;
  version: number;
  serverTime: number;
  mySeat: Seat;
  myTeam: TeamId;
  players: PublicPlayer[];
  score: [number, number];
  targetScore: number;
  phase: MatchPhase;
  handNumber: number;
  handKind: HandKind;
  onzeTeam: TeamId | null;
  vira: Card;
  /** Valor atual (aceito) da mão. */
  handValue: number;
  bet: BetView | null;
  turn: Seat | null;
  /** Jogadores de quem o servidor espera ação, e o prazo (epoch ms). */
  awaiting: Seat[];
  deadline: number | null;
  myHand: HandCard[];
  /** Cartas do parceiro — só durante a decisão da mão de onze, e só para a dupla com 11. */
  partnerHand: Card[] | null;
  table: TablePlay[];
  tricks: TrickSummary[];
  /** Vaza recém-terminada (fase trickEnd). */
  lastTrick: { plays: TablePlay[]; winnerSeat: Seat | null; winnerTeam: TeamId | null } | null;
  handResult: HandResultView | null;
  legal: LegalActions;
  matchResult: MatchResultView | null;
  /** Últimos eventos (para animações e sons). */
  events: GameEvent[];
}

/* ------------------------------------------------------------------ */
/* Comunicação                                                          */
/* ------------------------------------------------------------------ */

export interface Signal {
  fromSeat: Seat;
  signalId: string;
  at: number;
}

export interface ChatMessage {
  fromSeat: Seat;
  messageId: string;
  scope: 'public' | 'team';
  at: number;
}

/* ------------------------------------------------------------------ */
/* Sessão / fila                                                        */
/* ------------------------------------------------------------------ */

export interface HelloRequest {
  token?: string;
  /** 'tab' = token da aba (sessionStorage); 'stored' = token salvo no aparelho (localStorage). */
  resume?: 'tab' | 'stored';
}

export interface HelloResponse {
  token: string;
  playerId: string;
  resumed: boolean;
  profile: { nickname: string; avatar: Avatar } | null;
  roomId: string | null;
  /** Mesa privada em que o jogador está (lobby), se houver. */
  tableId: string | null;
}

export interface QueueStatus {
  mode: GameModeId;
  waiting: number;
  needed: number;
  position: number;
}

export interface MatchFound {
  roomId: string;
  mode: GameModeId;
}

export interface ServerStats {
  online: number;
  playing: number;
  queued: Record<string, number>;
}

/** Nomes de eventos Socket.IO. */
export const EV = {
  hello: 'session:hello',
  setProfile: 'profile:set',
  queueJoin: 'queue:join',
  queueLeave: 'queue:leave',
  queueStatus: 'queue:status',
  matchFound: 'match:found',
  action: 'game:action',
  signal: 'game:signal',
  chat: 'game:chat',
  leave: 'game:leave',
  requestState: 'game:requestState',
  state: 'game:state',
  gameClosed: 'game:closed',
  stats: 'server:stats',
  replaced: 'session:replaced',
  error: 'server:error',
  /** Inicia uma partida contra robôs (payload: { mode, level }). */
  botsStart: 'bots:start',
  /* Mesas privadas */
  tableCreate: 'table:create',
  tablePeek: 'table:peek',
  tableJoin: 'table:join',
  tableLeave: 'table:leave',
  tableSeat: 'table:seat',
  tableBot: 'table:bot',
  tableKick: 'table:kick',
  tableShuffle: 'table:shuffle',
  tableNewCode: 'table:newCode',
  tableStart: 'table:start',
  tableState: 'table:state',
  tableClosed: 'table:closed',
} as const;

export interface BotsStartRequest {
  mode: GameModeId;
  level: BotLevelId;
}
