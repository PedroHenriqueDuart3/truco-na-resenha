/**
 * Sessões temporárias (sem login). Cada jogador recebe:
 *  - token: segredo de 128 bits guardado no navegador, usado para reconectar;
 *  - playerId: identificador público exibido para os outros jogadores.
 * O token nunca é enviado a outros jogadores.
 */
import { randomBytes } from 'node:crypto';
import type { Avatar, GameModeId } from '@truco/shared';

export interface Session {
  token: string;
  playerId: string;
  nickname: string | null;
  avatar: Avatar | null;
  socketId: string | null;
  roomId: string | null;
  /** Mesa privada (lobby) em que a pessoa está. */
  tableId: string | null;
  queuedMode: GameModeId | null;
  createdAt: number;
  lastSeenAt: number;
  /** IDs das últimas ações processadas (proteção contra duplicidade). */
  recentActionIds: string[];
}

export type PersistedSession = Pick<Session, 'token' | 'playerId' | 'nickname' | 'avatar' | 'roomId' | 'createdAt' | 'lastSeenAt'> & { tableId?: string | null };

const RECENT_ACTIONS = 64;
/** Sessões ociosas (sem sala e desconectadas) expiram após este tempo. */
const IDLE_TTL_MS = 6 * 60 * 60 * 1000;

const randomId = (bytes: number) => randomBytes(bytes).toString('base64url');

export class SessionManager {
  private byToken = new Map<string, Session>();
  private byPlayer = new Map<string, Session>();
  private bySocket = new Map<string, Session>();

  constructor(private readonly now: () => number = Date.now) {}

  create(): Session {
    const t = this.now();
    const session: Session = {
      token: randomId(18),
      playerId: randomId(9),
      nickname: null,
      avatar: null,
      socketId: null,
      roomId: null,
      tableId: null,
      queuedMode: null,
      createdAt: t,
      lastSeenAt: t,
      recentActionIds: [],
    };
    this.byToken.set(session.token, session);
    this.byPlayer.set(session.playerId, session);
    return session;
  }

  getByToken(token: string | undefined): Session | undefined {
    return token ? this.byToken.get(token) : undefined;
  }

  getByPlayer(playerId: string): Session | undefined {
    return this.byPlayer.get(playerId);
  }

  getBySocket(socketId: string): Session | undefined {
    return this.bySocket.get(socketId);
  }

  /** Associa a sessão a um socket. Retorna o socket antigo (se houver) para ser derrubado. */
  bind(session: Session, socketId: string): string | null {
    const previous = session.socketId;
    if (previous) this.bySocket.delete(previous);
    session.socketId = socketId;
    session.lastSeenAt = this.now();
    this.bySocket.set(socketId, session);
    return previous && previous !== socketId ? previous : null;
  }

  unbind(socketId: string): Session | undefined {
    const session = this.bySocket.get(socketId);
    if (!session) return undefined;
    this.bySocket.delete(socketId);
    if (session.socketId === socketId) {
      session.socketId = null;
      session.lastSeenAt = this.now();
    }
    return session;
  }

  isConnected(session: Session): boolean {
    return session.socketId !== null;
  }

  /** Registra o ID da ação; retorna false se já foi processada. */
  registerAction(session: Session, actionId: string): boolean {
    if (session.recentActionIds.includes(actionId)) return false;
    session.recentActionIds.push(actionId);
    if (session.recentActionIds.length > RECENT_ACTIONS) session.recentActionIds.shift();
    return true;
  }

  connectedCount(): number {
    return this.bySocket.size;
  }

  prune(): void {
    const limit = this.now() - IDLE_TTL_MS;
    for (const s of this.byToken.values()) {
      if (!s.socketId && !s.roomId && !s.tableId && s.lastSeenAt < limit) {
        this.byToken.delete(s.token);
        this.byPlayer.delete(s.playerId);
      }
    }
  }

  snapshot(): PersistedSession[] {
    return [...this.byToken.values()].map(({ token, playerId, nickname, avatar, roomId, tableId, createdAt, lastSeenAt }) => ({
      token, playerId, nickname, avatar, roomId, tableId, createdAt, lastSeenAt,
    }));
  }

  restore(list: PersistedSession[]): void {
    for (const p of list) {
      const s: Session = { ...p, tableId: p.tableId ?? null, socketId: null, queuedMode: null, recentActionIds: [] };
      this.byToken.set(s.token, s);
      this.byPlayer.set(s.playerId, s);
    }
  }
}
