/**
 * Mesas privadas (lobbies): quem tem o link e a senha entra, escolhe o lugar e
 * espera o anfitrião começar. O anfitrião pode completar a mesa com robôs, remover
 * jogadores, sortear lugares e gerar uma nova senha.
 *
 * Esta classe só guarda e valida o estado; o envio de eventos fica no gateway.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BOT_PERSONAS,
  getMode,
  type Avatar,
  type BotLevelId,
  type ErrorCode,
  type GameModeId,
  type PrivateTableView,
  type Seat,
  type TablePeek,
  type TeamId,
} from '@truco/shared';
import { shuffle, type Rng } from '../engine/rng';
import { generateTableCode } from './tableCode';

export interface TableMember {
  playerId: string;
  nickname: string;
  avatar: Avatar;
  bot: BotLevelId | null;
}

export interface PrivateTable {
  id: string;
  code: string;
  mode: GameModeId;
  hostId: string;
  seats: (TableMember | null)[];
  status: 'lobby' | 'playing';
  roomId: string | null;
  createdAt: number;
  lastActivity: number;
  failedAttempts: number;
  lockedUntil: number;
}

export type TableSnapshot = PrivateTable;

type Fail = { ok: false; code: ErrorCode; message: string };
export type TableResult<T = object> = ({ ok: true } & T) | Fail;

const fail = (code: ErrorCode, message: string): Fail => ({ ok: false, code, message });

/** Senhas erradas antes de bloquear novas entradas. */
export const MAX_FAILED_ATTEMPTS = 8;
export const LOCK_MS = 10 * 60_000;
/** Mesa sem ninguém conectado por este tempo é encerrada. */
export const TABLE_IDLE_MS = 60 * 60_000;

function sameCode(a: string, b: string): boolean {
  const x = Buffer.from(a.padEnd(6, ' '));
  const y = Buffer.from(b.padEnd(6, ' '));
  return x.length === y.length && timingSafeEqual(x, y);
}

const teamOf = (seat: Seat): TeamId => (seat % 2) as TeamId;

export class PrivateTableManager {
  private tables = new Map<string, PrivateTable>();

  constructor(
    private readonly rng: Rng,
    private readonly now: () => number = Date.now,
  ) {}

  get(id: string | null | undefined): PrivateTable | undefined {
    return id ? this.tables.get(id) : undefined;
  }

  byRoom(roomId: string): PrivateTable | undefined {
    for (const t of this.tables.values()) if (t.roomId === roomId) return t;
    return undefined;
  }

  count(): number {
    return this.tables.size;
  }

  create(host: { playerId: string; nickname: string; avatar: Avatar }, mode: GameModeId): PrivateTable {
    const size = getMode(mode)?.players ?? 4;
    const t = this.now();
    const table: PrivateTable = {
      id: randomBytes(9).toString('base64url'),
      code: generateTableCode(this.rng),
      mode,
      hostId: host.playerId,
      seats: Array.from({ length: size }, () => null),
      status: 'lobby',
      roomId: null,
      createdAt: t,
      lastActivity: t,
      failedAttempts: 0,
      lockedUntil: 0,
    };
    table.seats[0] = { playerId: host.playerId, nickname: host.nickname, avatar: host.avatar, bot: null };
    this.tables.set(table.id, table);
    return table;
  }

  seatOf(table: PrivateTable, playerId: string): Seat {
    return table.seats.findIndex((m) => m?.playerId === playerId);
  }

  isLocked(table: PrivateTable): boolean {
    return table.lockedUntil > this.now();
  }

  humans(table: PrivateTable): TableMember[] {
    return table.seats.filter((m): m is TableMember => !!m && !m.bot);
  }

  /** Entrada com senha. Quem já está na mesa volta sem precisar da senha. */
  join(table: PrivateTable, member: { playerId: string; nickname: string; avatar: Avatar }, code: string): TableResult<{ seat: Seat }> {
    const existing = this.seatOf(table, member.playerId);
    if (existing >= 0) return { ok: true, seat: existing };
    if (this.isLocked(table)) return fail('TABLE_LOCKED', 'Muitas senhas erradas. Peça ao anfitrião uma nova senha.');
    if (!sameCode(code, table.code)) {
      table.failedAttempts++;
      if (table.failedAttempts >= MAX_FAILED_ATTEMPTS) table.lockedUntil = this.now() + LOCK_MS;
      return fail('WRONG_CODE', 'Senha incorreta.');
    }
    if (table.status === 'playing') return fail('TABLE_BUSY', 'A partida dessa mesa já começou. Espere ela acabar.');
    const seat = table.seats.findIndex((m) => m === null);
    if (seat < 0) return fail('TABLE_FULL', 'A mesa está cheia.');
    table.seats[seat] = { playerId: member.playerId, nickname: member.nickname, avatar: member.avatar, bot: null };
    this.touch(table);
    return { ok: true, seat };
  }

  /** Sai da mesa. Se o anfitrião sair, outra pessoa assume; sem pessoas, a mesa é encerrada. */
  leave(table: PrivateTable, playerId: string): { closed: boolean } {
    const seat = this.seatOf(table, playerId);
    if (seat >= 0) table.seats[seat] = null;
    if (this.humans(table).length === 0) {
      this.tables.delete(table.id);
      return { closed: true };
    }
    if (table.hostId === playerId) table.hostId = this.humans(table)[0].playerId;
    this.touch(table);
    return { closed: false };
  }

  moveSeat(table: PrivateTable, playerId: string, to: Seat): TableResult {
    if (table.status !== 'lobby') return fail('TABLE_BUSY', 'A partida já começou.');
    const from = this.seatOf(table, playerId);
    if (from < 0) return fail('NOT_ALLOWED', 'Você não está nesta mesa.');
    if (!Number.isInteger(to) || to < 0 || to >= table.seats.length) return fail('INVALID_PAYLOAD', 'Lugar inválido.');
    if (from === to) return { ok: true };
    if (table.seats[to]) return fail('SEAT_TAKEN', 'Esse lugar já está ocupado.');
    table.seats[to] = table.seats[from];
    table.seats[from] = null;
    this.touch(table);
    return { ok: true };
  }

  /** Anfitrião coloca, troca o nível ou remove (level = null) um robô. */
  setBot(table: PrivateTable, hostId: string, seat: Seat, level: BotLevelId | null): TableResult {
    const guard = this.hostGuard(table, hostId, seat);
    if (guard) return guard;
    const current = table.seats[seat];
    if (current && !current.bot) return fail('SEAT_TAKEN', 'Esse lugar é de uma pessoa.');
    if (level === null) {
      table.seats[seat] = null;
    } else if (current?.bot) {
      current.bot = level;
    } else {
      const used = new Set(table.seats.map((m) => m?.nickname));
      const persona = shuffle(BOT_PERSONAS, this.rng).find((p) => !used.has(p.name)) ?? BOT_PERSONAS[0];
      table.seats[seat] = { playerId: `bot-${randomBytes(6).toString('base64url')}`, nickname: persona.name, avatar: persona.avatar, bot: level };
    }
    this.touch(table);
    return { ok: true };
  }

  /** Anfitrião remove uma pessoa da mesa. */
  kick(table: PrivateTable, hostId: string, seat: Seat): TableResult<{ playerId: string }> {
    const guard = this.hostGuard(table, hostId, seat);
    if (guard) return guard;
    const target = table.seats[seat];
    if (!target || target.bot) return fail('NOT_ALLOWED', 'Não há uma pessoa nesse lugar.');
    if (target.playerId === hostId) return fail('NOT_ALLOWED', 'Você não pode remover a si mesmo.');
    table.seats[seat] = null;
    this.touch(table);
    return { ok: true, playerId: target.playerId };
  }

  /** Sorteia os lugares (e, portanto, as duplas). */
  shuffleSeats(table: PrivateTable, hostId: string): TableResult {
    if (table.hostId !== hostId) return fail('NOT_HOST', 'Só o anfitrião pode sortear os lugares.');
    if (table.status !== 'lobby') return fail('TABLE_BUSY', 'A partida já começou.');
    table.seats = shuffle(table.seats, this.rng);
    this.touch(table);
    return { ok: true };
  }

  /** Nova senha: invalida a anterior e desbloqueia as entradas. */
  newCode(table: PrivateTable, hostId: string): TableResult {
    if (table.hostId !== hostId) return fail('NOT_HOST', 'Só o anfitrião pode gerar uma nova senha.');
    let code = generateTableCode(this.rng);
    while (code === table.code) code = generateTableCode(this.rng);
    table.code = code;
    table.failedAttempts = 0;
    table.lockedUntil = 0;
    this.touch(table);
    return { ok: true };
  }

  /** Verifica se a mesa pode começar. `ready(playerId)` diz se a pessoa está conectada e livre. */
  checkStart(table: PrivateTable, hostId: string, ready: (playerId: string) => boolean): TableResult<{ members: TableMember[] }> {
    if (table.hostId !== hostId) return fail('NOT_HOST', 'Só o anfitrião pode começar a partida.');
    if (table.status !== 'lobby') return fail('TABLE_BUSY', 'A partida já começou.');
    if (table.seats.some((m) => m === null)) return fail('TABLE_NOT_READY', 'Complete a mesa com pessoas ou robôs.');
    const members = table.seats as TableMember[];
    const away = members.find((m) => !m.bot && !ready(m.playerId));
    if (away) return fail('TABLE_NOT_READY', `${away.nickname} não está pronto (desconectado ou em outra partida).`);
    return { ok: true, members };
  }

  markPlaying(table: PrivateTable, roomId: string): void {
    table.status = 'playing';
    table.roomId = roomId;
    this.touch(table);
  }

  /** A partida acabou: a mesa volta para o lobby com as mesmas pessoas e robôs. */
  markLobby(table: PrivateTable): void {
    table.status = 'lobby';
    table.roomId = null;
    this.touch(table);
  }

  view(table: PrivateTable, forPlayerId: string, isConnected: (playerId: string) => boolean): PrivateTableView {
    return {
      id: table.id,
      code: table.code,
      mode: table.mode,
      hostPlayerId: table.hostId,
      status: table.status,
      roomId: table.roomId,
      mySeat: this.seatOf(table, forPlayerId),
      locked: this.isLocked(table),
      seats: table.seats.map((m, seat) => ({
        seat,
        team: teamOf(seat),
        kind: !m ? 'empty' : m.bot ? 'bot' : 'human',
        playerId: m?.playerId ?? null,
        nickname: m?.nickname ?? null,
        avatar: m?.avatar ?? null,
        bot: m?.bot ?? null,
        connected: !!m && (!!m.bot || isConnected(m.playerId)),
        isHost: !!m && m.playerId === table.hostId,
      })),
    };
  }

  peek(table: PrivateTable): TablePeek {
    const host = table.seats.find((m) => m?.playerId === table.hostId);
    return {
      id: table.id,
      mode: table.mode,
      hostNickname: host?.nickname ?? '',
      humans: this.humans(table).length,
      seats: table.seats.length,
      status: table.status,
      locked: this.isLocked(table),
    };
  }

  /** Encerra mesas sem ninguém conectado há muito tempo. Retorna as removidas. */
  prune(isConnected: (playerId: string) => boolean): PrivateTable[] {
    const limit = this.now() - TABLE_IDLE_MS;
    const removed: PrivateTable[] = [];
    for (const t of this.tables.values()) {
      const anyone = this.humans(t).some((m) => isConnected(m.playerId));
      if (anyone) t.lastActivity = this.now();
      else if (t.status === 'lobby' && t.lastActivity < limit) {
        this.tables.delete(t.id);
        removed.push(t);
      }
    }
    return removed;
  }

  snapshot(): TableSnapshot[] {
    return [...this.tables.values()].map((t) => structuredClone(t));
  }

  restore(list: TableSnapshot[] | undefined, roomExists: (roomId: string) => boolean): void {
    for (const t of list ?? []) {
      const table = structuredClone(t);
      if (table.roomId && !roomExists(table.roomId)) {
        table.status = 'lobby';
        table.roomId = null;
      }
      this.tables.set(table.id, table);
    }
  }

  private hostGuard(table: PrivateTable, hostId: string, seat: Seat): Fail | null {
    if (table.hostId !== hostId) return fail('NOT_HOST', 'Só o anfitrião pode fazer isso.');
    if (table.status !== 'lobby') return fail('TABLE_BUSY', 'A partida já começou.');
    if (!Number.isInteger(seat) || seat < 0 || seat >= table.seats.length) return fail('INVALID_PAYLOAD', 'Lugar inválido.');
    return null;
  }

  private touch(table: PrivateTable): void {
    table.lastActivity = this.now();
  }
}
