/**
 * Gateway WebSocket (Socket.IO): traduz eventos de rede em chamadas aos serviços
 * (sessões, matchmaking, salas), aplicando validação de payload, rate limiting,
 * proteção contra duplicidade e controle de acesso às salas.
 */
import type { Server, Socket } from 'socket.io';
import {
  EV,
  getMode,
  isAvatar,
  validateNickname,
  type Ack,
  type ErrorCode,
  type GameModeId,
  type HelloResponse,
  type QueueStatus,
  type ServerStats,
  type TableClosed,
} from '@truco/shared';
import type { Matchmaker } from '../matchmaking/Matchmaker';
import type { RoomManager } from '../rooms/RoomManager';
import { clientIp, type ClientIpOptions } from '../security/clientIp';
import { RateLimiter, type RateCategory } from '../security/RateLimiter';
import { parseAction, parseBotsStart, parseChat, parseHello, parseMode, parseProfile, parseSeat, parseSignal, parseTableBot, parseTableId, parseTableJoin } from '../security/validate';
import { GameRoom } from '../rooms/GameRoom';
import type { PrivateTable, PrivateTableManager } from '../tables/PrivateTableManager';
import type { Session, SessionManager } from '../sessions/SessionManager';
import type { ActionResult } from '../engine/types';

type AckFn = (res: Ack) => void;

const err = (code: ErrorCode, message: string): Ack => ({ ok: false, code, message });
const fromResult = (r: ActionResult): Ack => (r.ok ? { ok: true } : r);

/** Excesso de violações de rate limit derruba a conexão. */
const MAX_VIOLATIONS = 80;

export interface GatewayDeps {
  io: Server;
  sessions: SessionManager;
  matchmaker: Matchmaker;
  rooms: RoomManager;
  tables: PrivateTableManager;
  maxConnectionsPerIp: number;
  clientIp: ClientIpOptions;
  rateLimitMultiplier: number;
  markDirty: () => void;
  log: (msg: string) => void;
}

export function playerChannel(playerId: string): string {
  return `p:${playerId}`;
}

export function attachGateway(deps: GatewayDeps) {
  const { io, sessions, matchmaker, rooms, tables } = deps;
  const connectionsPerIp = new Map<string, number>();
  /** Limite de tentativas de senha por IP (compartilhado entre conexões do mesmo IP). */
  const joinLimiters = new Map<string, RateLimiter>();

  /* ------------------------------ Mesas privadas ------------------------------ */

  const isConnected = (playerId: string) => !!sessions.getByPlayer(playerId)?.socketId;
  const inActiveGame = (s: Session) => {
    const room = rooms.get(s.roomId);
    return !!room && room.hasPlayer(s.playerId) && !room.finished;
  };

  /** Envia a cada pessoa da mesa a sua visão do lobby. */
  const pushTable = (table: PrivateTable) => {
    for (const m of tables.humans(table)) io.to(playerChannel(m.playerId)).emit(EV.tableState, tables.view(table, m.playerId, isConnected));
    deps.markDirty();
  };

  const notifyClosed = (playerId: string, payload: TableClosed) => io.to(playerChannel(playerId)).emit(EV.tableClosed, payload);

  /** Mesa da sessão, se ela ainda faz parte dela. */
  const memberTable = (s: Session): PrivateTable | undefined => {
    const t = tables.get(s.tableId);
    if (!t || tables.seatOf(t, s.playerId) < 0) {
      s.tableId = null;
      return undefined;
    }
    return t;
  };

  /** Sai da mesa (e, se a partida dela estiver em andamento, da partida — W.O.). */
  const leaveTable = (s: Session) => {
    const t = memberTable(s);
    if (!t) return;
    const room = rooms.get(s.roomId);
    if (room && room.id === t.roomId && room.hasPlayer(s.playerId) && !room.finished) room.leave(s.playerId);
    const res = tables.leave(t, s.playerId);
    s.tableId = null;
    if (!res.closed) pushTable(t);
    deps.markDirty();
  };

  // Partida de mesa privada terminou: todos voltam para o lobby da mesa.
  rooms.onFinished = (room) => {
    const t = tables.byRoom(room.id);
    if (!t) return;
    tables.markLobby(t);
    pushTable(t);
  };

  const pruneTimer = setInterval(() => {
    for (const t of tables.prune(isConnected)) {
      for (const m of tables.humans(t)) {
        const s = sessions.getByPlayer(m.playerId);
        if (s?.tableId === t.id) s.tableId = null;
        notifyClosed(m.playerId, { tableId: t.id, reason: 'closed' });
      }
    }
    joinLimiters.clear();
  }, 60_000);

  const broadcastQueue = (mode: GameModeId) => {
    const waiting = matchmaker.waiting(mode);
    const needed = getMode(mode)?.players ?? 4;
    waiting.forEach((playerId, i) => {
      const status: QueueStatus = { mode, waiting: waiting.length, needed, position: i + 1 };
      io.to(playerChannel(playerId)).emit(EV.queueStatus, status);
    });
  };

  const tryMatch = (mode: GameModeId) => {
    for (;;) {
      const ids = matchmaker.take(mode);
      if (!ids) break;
      const players = ids.map((id) => sessions.getByPlayer(id)).filter((s): s is Session => !!s && !!s.nickname);
      if (players.length !== ids.length) {
        // Alguém sumiu entre a fila e o pareamento: devolve os demais à fila.
        for (const p of players.reverse()) matchmaker.join(p.playerId, mode);
        break;
      }
      const room = rooms.create(mode, players);
      deps.log(`Partida ${room.id} criada (${mode}): ${room.seats.map((s) => s.nickname).join(', ')}`);
      for (const p of players) io.to(playerChannel(p.playerId)).emit(EV.matchFound, { roomId: room.id, mode });
      room.start();
    }
    broadcastQueue(mode);
    deps.markDirty();
  };

  const stats = (): ServerStats => ({ online: sessions.connectedCount(), playing: rooms.playingCount(), queued: matchmaker.counts() });
  const statsTimer = setInterval(() => io.emit(EV.stats, stats()), 4_000);

  io.on('connection', (socket: Socket) => {
    const ip = clientIp(socket.handshake.headers, socket.handshake.address, deps.clientIp);
    const count = (connectionsPerIp.get(ip) ?? 0) + 1;
    if (count > deps.maxConnectionsPerIp) {
      socket.emit(EV.error, err('RATE_LIMITED', 'Conexões demais a partir deste endereço.'));
      socket.disconnect(true);
      return;
    }
    connectionsPerIp.set(ip, count);

    const limiter = new RateLimiter(deps.rateLimitMultiplier);
    const current = () => sessions.getBySocket(socket.id);

    /** Registra um handler com rate limit, ack seguro e tratamento de exceções. */
    const on = (event: string, category: RateCategory, handler: (payload: unknown, session: Session | undefined) => Ack) => {
      socket.on(event, (payload: unknown, ack?: unknown) => {
        const reply: AckFn = typeof ack === 'function' ? (ack as AckFn) : () => undefined;
        if (!limiter.take(category)) {
          reply(err('RATE_LIMITED', 'Calma! Muitas ações em pouco tempo.'));
          if (limiter.violations > MAX_VIOLATIONS) socket.disconnect(true);
          return;
        }
        try {
          reply(handler(payload, current()));
        } catch (e) {
          deps.log(`Erro em ${event}: ${(e as Error).stack ?? e}`);
          reply(err('INTERNAL', 'Erro interno.'));
        }
      });
    };

    const requireSession = (s: Session | undefined): s is Session => !!s;

    on(EV.hello, 'session', (payload) => {
      const req = parseHello(payload);
      if (!req) return err('INVALID_PAYLOAD', 'Requisição inválida.');
      let session = sessions.getByToken(req.token);
      // Token salvo no aparelho, mas já em uso por outra aba aberta → nova sessão (permite várias abas).
      if (session && req.resume === 'stored' && session.socketId && session.socketId !== socket.id && io.sockets.sockets.has(session.socketId)) {
        session = undefined;
      }
      const resumed = !!session;
      // Se este socket já tinha outra sessão, solta-a.
      const previousOnSocket = current();
      if (previousOnSocket && previousOnSocket !== session) {
        sessions.unbind(socket.id);
        socket.leave(playerChannel(previousOnSocket.playerId));
      }
      if (!session) session = sessions.create();
      const replaced = sessions.bind(session, socket.id);
      if (replaced) {
        const old = io.sockets.sockets.get(replaced);
        old?.emit(EV.replaced);
        old?.disconnect(true);
      }
      socket.join(playerChannel(session.playerId));

      const room = rooms.get(session.roomId);
      if (!room || !room.hasPlayer(session.playerId)) session.roomId = null;
      const table = memberTable(session);
      if (table) setImmediate(() => pushTable(table));
      const res: HelloResponse = {
        token: session.token,
        playerId: session.playerId,
        resumed,
        profile: session.nickname && session.avatar ? { nickname: session.nickname, avatar: session.avatar } : null,
        roomId: session.roomId,
        tableId: table?.id ?? null,
      };
      if (room && session.roomId) {
        const s = session;
        // Envia o estado logo após o ack.
        setImmediate(() => room.setConnected(s.playerId, true));
      }
      socket.emit(EV.stats, stats());
      deps.markDirty();
      return { ok: true, data: res };
    });

    on(EV.setProfile, 'session', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const p = parseProfile(payload);
      if (!p) return err('INVALID_PAYLOAD', 'Dados inválidos.');
      const nick = validateNickname(p.nickname);
      if (!nick.ok) return err('INVALID_NICKNAME', nick.error);
      if (!isAvatar(p.avatar)) return err('INVALID_AVATAR', 'Avatar inválido.');
      const room = rooms.get(session.roomId);
      if (room && !room.finished) return err('ALREADY_IN_GAME', 'Não é possível mudar o perfil durante a partida.');
      session.nickname = nick.value;
      session.avatar = p.avatar;
      deps.markDirty();
      return { ok: true, data: { nickname: nick.value, avatar: p.avatar } };
    });

    on(EV.queueJoin, 'queue', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      if (!session.nickname || !session.avatar) return err('NO_PROFILE', 'Escolha um apelido primeiro.');
      const mode = parseMode(payload);
      if (!mode || !getMode(mode)?.enabled) return err('INVALID_MODE', 'Modalidade indisponível.');
      const room = rooms.get(session.roomId);
      if (room && room.hasPlayer(session.playerId)) {
        if (!room.finished) return err('ALREADY_IN_GAME', 'Você já está em uma partida.');
        room.leave(session.playerId);
      }
      leaveTable(session);
      session.roomId = null;
      const previous = matchmaker.leave(session.playerId);
      if (previous && previous !== mode) broadcastQueue(previous);
      matchmaker.join(session.playerId, mode);
      session.queuedMode = mode;
      tryMatch(mode);
      return { ok: true };
    });

    // Partida contra robôs: começa na hora, sem passar pela fila pública.
    on(EV.botsStart, 'queue', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      if (!session.nickname || !session.avatar) return err('NO_PROFILE', 'Escolha um apelido primeiro.');
      const req = parseBotsStart(payload);
      if (!req) return err('INVALID_LEVEL', 'Nível ou modalidade inválidos.');
      if (!getMode(req.mode)?.enabled) return err('INVALID_MODE', 'Modalidade indisponível.');
      const current = rooms.get(session.roomId);
      if (current && current.hasPlayer(session.playerId)) {
        if (!current.finished) return err('ALREADY_IN_GAME', 'Você já está em uma partida.');
        current.leave(session.playerId);
      }
      const queued = matchmaker.leave(session.playerId);
      session.queuedMode = null;
      if (queued) broadcastQueue(queued);
      leaveTable(session);
      const room = rooms.createWithBots(req.mode, session, req.level);
      deps.log(`Partida ${room.id} contra robôs (${req.mode}, ${req.level}): ${session.nickname}`);
      io.to(playerChannel(session.playerId)).emit(EV.matchFound, { roomId: room.id, mode: req.mode });
      room.start();
      deps.markDirty();
      return { ok: true, data: { roomId: room.id } };
    });

    /* ---------------------------- Mesas privadas ---------------------------- */

    const profileOf = (s: Session) => ({ playerId: s.playerId, nickname: s.nickname!, avatar: s.avatar! });

    on(EV.tableCreate, 'queue', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      if (!session.nickname || !session.avatar) return err('NO_PROFILE', 'Escolha um apelido primeiro.');
      const mode = parseMode(payload);
      if (!mode || !getMode(mode)?.enabled) return err('INVALID_MODE', 'Modalidade indisponível.');
      if (inActiveGame(session)) return err('ALREADY_IN_GAME', 'Você já está em uma partida.');
      const queued = matchmaker.leave(session.playerId);
      session.queuedMode = null;
      if (queued) broadcastQueue(queued);
      leaveTable(session);
      const table = tables.create(profileOf(session), mode);
      session.tableId = table.id;
      deps.log(`Mesa privada ${table.id} criada (${mode}) por ${session.nickname}`);
      pushTable(table);
      return { ok: true, data: tables.view(table, session.playerId, isConnected) };
    });

    on(EV.tablePeek, 'state', (payload) => {
      const id = parseTableId(payload);
      const table = tables.get(id);
      if (!table) return err('TABLE_NOT_FOUND', 'Mesa não encontrada. O link pode ter expirado.');
      return { ok: true, data: tables.peek(table) };
    });

    on(EV.tableJoin, 'queue', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      if (!session.nickname || !session.avatar) return err('NO_PROFILE', 'Escolha um apelido primeiro.');
      const req = parseTableJoin(payload);
      if (!req) return err('INVALID_PAYLOAD', 'A senha tem 6 números.');
      let limiter = joinLimiters.get(ip);
      if (!limiter) joinLimiters.set(ip, (limiter = new RateLimiter(deps.rateLimitMultiplier)));
      if (!limiter.take('join')) return err('RATE_LIMITED', 'Muitas tentativas. Espere um pouco e tente de novo.');
      const table = tables.get(req.tableId);
      if (!table) return err('TABLE_NOT_FOUND', 'Mesa não encontrada. O link pode ter expirado.');
      const alreadyHere = tables.seatOf(table, session.playerId) >= 0;
      if (!alreadyHere && inActiveGame(session)) return err('ALREADY_IN_GAME', 'Você já está em uma partida.');
      const res = tables.join(table, profileOf(session), req.code);
      if (!res.ok) {
        if (res.code === 'WRONG_CODE' || res.code === 'TABLE_LOCKED') pushTable(table); // avisa o anfitrião do bloqueio
        return res;
      }
      const queued = matchmaker.leave(session.playerId);
      session.queuedMode = null;
      if (queued) broadcastQueue(queued);
      if (session.tableId && session.tableId !== table.id) leaveTable(session);
      session.tableId = table.id;
      pushTable(table);
      return { ok: true, data: tables.view(table, session.playerId, isConnected) };
    });

    on(EV.tableLeave, 'table', (_payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      leaveTable(session);
      return { ok: true };
    });

    /** Executa uma ação de lobby e, se der certo, atualiza todos da mesa. */
    const tableAction = (session: Session | undefined, fn: (t: PrivateTable, s: Session) => Ack): Ack => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const t = memberTable(session);
      if (!t) return err('TABLE_NOT_FOUND', 'Você não está em uma mesa.');
      const res = fn(t, session);
      if (res.ok) pushTable(t);
      return res;
    };

    on(EV.tableSeat, 'table', (payload, session) =>
      tableAction(session, (t, s) => {
        const seat = parseSeat(payload);
        if (seat === null) return err('INVALID_PAYLOAD', 'Lugar inválido.');
        return tables.moveSeat(t, s.playerId, seat);
      }),
    );

    on(EV.tableBot, 'table', (payload, session) =>
      tableAction(session, (t, s) => {
        const req = parseTableBot(payload);
        if (!req) return err('INVALID_LEVEL', 'Nível de robô inválido.');
        return tables.setBot(t, s.playerId, req.seat, req.level);
      }),
    );

    on(EV.tableKick, 'table', (payload, session) =>
      tableAction(session, (t, s) => {
        const seat = parseSeat(payload);
        if (seat === null) return err('INVALID_PAYLOAD', 'Lugar inválido.');
        const res = tables.kick(t, s.playerId, seat);
        if (!res.ok) return res;
        const kicked = sessions.getByPlayer(res.playerId);
        if (kicked?.tableId === t.id) kicked.tableId = null;
        notifyClosed(res.playerId, { tableId: t.id, reason: 'kicked' });
        return { ok: true };
      }),
    );

    on(EV.tableShuffle, 'table', (_payload, session) => tableAction(session, (t, s) => tables.shuffleSeats(t, s.playerId)));
    on(EV.tableNewCode, 'table', (_payload, session) => tableAction(session, (t, s) => tables.newCode(t, s.playerId)));

    on(EV.tableStart, 'queue', (_payload, session) =>
      tableAction(session, (t, s) => {
        const ready = (playerId: string) => {
          const p = sessions.getByPlayer(playerId);
          return !!p?.socketId && p.tableId === t.id && !inActiveGame(p);
        };
        const check = tables.checkStart(t, s.playerId, ready);
        if (!check.ok) return check;
        const seats = check.members.map((m) =>
          m.bot ? { playerId: m.playerId, nickname: m.nickname, avatar: m.avatar, connected: true, bot: m.bot } : GameRoom.seatFor(sessions.getByPlayer(m.playerId)!),
        );
        for (const m of check.members) {
          if (m.bot) continue;
          const queued = matchmaker.leave(m.playerId);
          if (queued) broadcastQueue(queued);
        }
        const room = rooms.createSeated(t.mode, seats);
        tables.markPlaying(t, room.id);
        deps.log(`Mesa privada ${t.id}: partida ${room.id} começou`);
        for (const m of check.members) if (!m.bot) io.to(playerChannel(m.playerId)).emit(EV.matchFound, { roomId: room.id, mode: t.mode });
        room.start();
        return { ok: true };
      }),
    );

    on(EV.queueLeave, 'queue', (_payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const mode = matchmaker.leave(session.playerId);
      session.queuedMode = null;
      if (mode) broadcastQueue(mode);
      return { ok: true };
    });

    const roomOf = (session: Session) => {
      const room = rooms.get(session.roomId);
      return room && room.hasPlayer(session.playerId) ? room : undefined;
    };

    on(EV.action, 'action', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const env = parseAction(payload);
      if (!env) return err('INVALID_PAYLOAD', 'Ação inválida.');
      const room = roomOf(session);
      if (!room) return err('NOT_IN_GAME', 'Você não está em uma partida.');
      if (!sessions.registerAction(session, env.actionId)) return { ok: true, duplicate: true };
      return fromResult(room.handleAction(session.playerId, env.action));
    });

    on(EV.signal, 'comms', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const signalId = parseSignal(payload);
      if (!signalId) return err('INVALID_PAYLOAD', 'Sinal inválido.');
      const room = roomOf(session);
      if (!room) return err('NOT_IN_GAME', 'Você não está em uma partida.');
      return fromResult(room.handleSignal(session.playerId, signalId));
    });

    on(EV.chat, 'comms', (payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const chat = parseChat(payload);
      if (!chat) return err('INVALID_PAYLOAD', 'Mensagem inválida.');
      const room = roomOf(session);
      if (!room) return err('NOT_IN_GAME', 'Você não está em uma partida.');
      return fromResult(room.handleChat(session.playerId, chat.scope, chat.messageId));
    });

    on(EV.leave, 'queue', (_payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const room = roomOf(session);
      if (room) room.leave(session.playerId);
      session.roomId = null;
      deps.markDirty();
      return { ok: true };
    });

    on(EV.requestState, 'state', (_payload, session) => {
      if (!requireSession(session)) return err('NO_SESSION', 'Sessão não iniciada.');
      const room = roomOf(session);
      if (!room) return err('NOT_IN_GAME', 'Você não está em uma partida.');
      room.sendState(session.playerId);
      return { ok: true };
    });

    socket.on('disconnect', () => {
      const n = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (n <= 0) connectionsPerIp.delete(ip);
      else connectionsPerIp.set(ip, n);

      const session = sessions.unbind(socket.id);
      if (!session || session.socketId) return; // já reassociada a outro socket
      const mode = matchmaker.leave(session.playerId);
      session.queuedMode = null;
      if (mode) broadcastQueue(mode);
      rooms.get(session.roomId)?.setConnected(session.playerId, false);
      const table = memberTable(session);
      if (table) pushTable(table);
      deps.markDirty();
    });
  });

  return {
    stop: () => {
      clearInterval(statsTimer);
      clearInterval(pruneTimer);
    },
  };
}
