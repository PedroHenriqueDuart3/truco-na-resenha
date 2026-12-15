/**
 * Mesas privadas: o anfitrião cria a mesa e convida pelo LINK (/mesa/<id>)
 * junto com uma SENHA de 6 dígitos, gerada no servidor com aleatoriedade
 * criptográfica. Só entra quem tem os dois.
 */
import type { BotLevelId } from './bots';
import type { Avatar } from './catalog';
import type { Seat } from './protocol';
import type { GameModeId } from './rules';

export const TABLE_CODE_LENGTH = 6;

export function isTableCodeFormat(v: unknown): v is string {
  return typeof v === 'string' && /^\d{6}$/.test(v);
}

export function isTableIdFormat(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{10,24}$/.test(v);
}

/** Caminho do convite (o link não contém a senha). */
export const tablePath = (id: string) => `/mesa/${id}`;

/** Extrai o id da mesa de um caminho como "/mesa/abc123…". */
export function tableIdFromPath(path: string): string | null {
  const m = /^\/mesa\/([A-Za-z0-9_-]{10,24})\/?$/.exec(path);
  return m ? m[1] : null;
}

/** Vaga no lobby. Não tem time: os times só existem depois do sorteio, quando a partida começa. */
export interface TableSeatView {
  seat: Seat;
  kind: 'empty' | 'human' | 'bot';
  playerId: string | null;
  nickname: string | null;
  avatar: Avatar | null;
  bot: BotLevelId | null;
  connected: boolean;
  isHost: boolean;
}

export interface PrivateTableView {
  id: string;
  /** Senha da mesa — enviada apenas a quem já está na mesa. */
  code: string;
  mode: GameModeId;
  hostPlayerId: string;
  status: 'lobby' | 'playing';
  roomId: string | null;
  seats: TableSeatView[];
  mySeat: Seat;
  /** Entradas bloqueadas por excesso de senhas erradas (o anfitrião pode gerar outra senha). */
  locked: boolean;
}

/** Informação pública de uma mesa, mostrada antes de digitar a senha. */
export interface TablePeek {
  id: string;
  mode: GameModeId;
  hostNickname: string;
  humans: number;
  seats: number;
  status: 'lobby' | 'playing';
  locked: boolean;
}

export interface TableClosed {
  tableId: string;
  reason: 'kicked' | 'closed';
}
