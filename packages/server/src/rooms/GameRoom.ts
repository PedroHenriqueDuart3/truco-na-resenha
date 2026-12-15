/**
 * GameRoom: uma mesa em andamento.
 *
 * Responsabilidades:
 *  - aplicar ações validadas na engine (TrucoMatch) e difundir a visão de cada jogador;
 *  - controlar prazos (vez de jogar, resposta ao truco) e as pausas de exibição;
 *  - rotear sinais privados (somente para o parceiro) e falas predefinidas;
 *  - tratar desconexão, reconexão e abandono.
 *
 * Todo o processamento é síncrono no event loop do Node: duas ações "simultâneas"
 * são naturalmente serializadas e a segunda é validada contra o estado já atualizado.
 */
import {
  EV,
  getQuickMessage,
  getSignal,
  type ChatMessage,
  type GameModeId,
  type PlayerAction,
  type Signal,
} from '@truco/shared';
import type { Timings } from '../config';
import { TrucoMatch } from '../engine/TrucoMatch';
import { cryptoRng } from '../engine/rng';
import { teamOf, type ActionResult, type Seat } from '../engine/types';
import type { RoomSnapshot } from '../persistence/SnapshotStore';
import { projectView, type SeatPlayer } from './projection';

export interface RoomTransport {
  toPlayer(playerId: string, event: string, payload: unknown): void;
}

export interface RoomHooks {
  /** Chamado quando a partida termina. */
  onFinished?(room: GameRoom): void;
  /** Chamado quando a sala deve ser descartada. */
  onDispose?(room: GameRoom): void;
  /** Chamado a cada mudança de estado relevante (para snapshots). */
  onChange?(room: GameRoom): void;
}

export class GameRoom {
  readonly seats: SeatPlayer[];
  /** Jogadores que já saíram da sala (tela de resultado fechada ou abandono). */
  private departed = new Set<string>();
  private phaseTimer: NodeJS.Timeout | null = null;
  private actionTimer: NodeJS.Timeout | null = null;
  private disposeTimer: NodeJS.Timeout | null = null;
  private graceTimers = new Map<Seat, NodeJS.Timeout>();
  private awaitingKey = '';
  private deadline: number | null = null;
  private disposed = false;
  private finishedNotified = false;

  constructor(
    readonly id: string,
    readonly mode: GameModeId,
    seats: SeatPlayer[],
    readonly match: TrucoMatch,
    private readonly transport: RoomTransport,
    private readonly timings: Timings,
    private readonly hooks: RoomHooks = {},
    readonly createdAt = Date.now(),
  ) {
    this.seats = seats.map((s) => ({ ...s }));
  }

  static fromSnapshot(snap: RoomSnapshot, transport: RoomTransport, timings: Timings, hooks: RoomHooks): GameRoom {
    const seats = snap.seats.map((s) => ({ ...s, connected: false }));
    const room = new GameRoom(snap.id, snap.mode, seats, new TrucoMatch(snap.match, cryptoRng), transport, timings, hooks, snap.createdAt);
    return room;
  }

  /* ---------------------------------------------------------------- */

  start(): void {
    // Jogadores já desconectados (ex.: restauração após reinício) recebem a janela de reconexão.
    this.seats.forEach((p, seat) => {
      if (!p.connected) this.startGrace(seat);
    });
    this.afterChange();
  }

  seatOf(playerId: string): Seat {
    return this.seats.findIndex((s) => s.playerId === playerId);
  }

  hasPlayer(playerId: string): boolean {
    return this.seatOf(playerId) >= 0 && !this.departed.has(playerId);
  }

  get finished(): boolean {
    return this.match.state.phase === 'finished';
  }

  handleAction(playerId: string, action: PlayerAction): ActionResult {
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, code: 'NOT_IN_GAME', message: 'Você não está nesta mesa.' };
    const res = this.match.apply(seat, action);
    if (res.ok) this.afterChange();
    return res;
  }

  /** Sinal privado: entregue SOMENTE ao parceiro. Adversários não recebem nada. */
  handleSignal(playerId: string, signalId: string): ActionResult {
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, code: 'NOT_IN_GAME', message: 'Você não está nesta mesa.' };
    if (!getSignal(signalId)) return { ok: false, code: 'INVALID_PAYLOAD', message: 'Sinal desconhecido.' };
    if (this.finished) return { ok: false, code: 'GAME_OVER', message: 'A partida já terminou.' };
    if (this.partnersOf(seat).length === 0) return { ok: false, code: 'NOT_ALLOWED', message: 'Não há parceiro nesta modalidade.' };
    const signal: Signal = { fromSeat: seat, signalId, at: Date.now() };
    for (const partner of this.partnersOf(seat)) this.transport.toPlayer(this.seats[partner].playerId, EV.signal, signal);
    return { ok: true };
  }

  /** Falas predefinidas: públicas (mesa toda) ou da dupla (só parceiros). */
  handleChat(playerId: string, scope: 'public' | 'team', messageId: string): ActionResult {
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, code: 'NOT_IN_GAME', message: 'Você não está nesta mesa.' };
    if (!getQuickMessage(scope, messageId)) return { ok: false, code: 'INVALID_PAYLOAD', message: 'Mensagem desconhecida.' };
    if (scope === 'team' && this.partnersOf(seat).length === 0) return { ok: false, code: 'NOT_ALLOWED', message: 'Não há dupla nesta modalidade.' };
    const msg: ChatMessage = { fromSeat: seat, messageId, scope, at: Date.now() };
    const targets = scope === 'public' ? this.seats.map((_, i) => i) : [seat, ...this.partnersOf(seat)];
    for (const t of targets) this.transport.toPlayer(this.seats[t].playerId, EV.chat, msg);
    return { ok: true };
  }

  partnersOf(seat: Seat): Seat[] {
    const team = teamOf(seat);
    return this.seats.map((_, i) => i).filter((i) => i !== seat && teamOf(i) === team);
  }

  setConnected(playerId: string, connected: boolean): void {
    const seat = this.seatOf(playerId);
    if (seat < 0 || this.seats[seat].connected === connected) {
      if (connected && seat >= 0) this.sendState(playerId);
      return;
    }
    this.seats[seat].connected = connected;
    if (connected) this.clearGrace(seat);
    else if (!this.finished) this.startGrace(seat);
    // Força recálculo do prazo (desconectado = prazo curto).
    this.awaitingKey = '';
    this.afterChange();
    if (this.finished && this.seats.every((s, i) => !s.connected || this.departed.has(this.seats[i].playerId))) {
      this.scheduleDispose(5_000);
    }
  }

  /**
   * Jogador sai da mesa. Com a partida em andamento, isso é abandono (W.O. da dupla).
   * Com a partida encerrada, apenas libera o lugar.
   */
  leave(playerId: string): void {
    const seat = this.seatOf(playerId);
    if (seat < 0) return;
    if (!this.finished) {
      this.match.forfeit(seat);
      this.afterChange();
    }
    this.departed.add(playerId);
    if (this.seats.every((s) => this.departed.has(s.playerId) || !s.connected)) this.scheduleDispose(1_000);
  }

  sendState(playerId: string): void {
    const seat = this.seatOf(playerId);
    if (seat < 0 || this.disposed) return;
    this.transport.toPlayer(playerId, EV.state, this.viewFor(seat));
  }

  viewFor(seat: Seat) {
    return projectView(this.match, seat, {
      roomId: this.id,
      mode: this.mode,
      players: this.seats,
      deadline: this.deadline,
      now: Date.now(),
    });
  }

  snapshot(): RoomSnapshot {
    return {
      id: this.id,
      mode: this.mode,
      createdAt: this.createdAt,
      seats: this.seats.map((s) => ({ ...s })),
      match: structuredClone(this.match.state),
    };
  }

  /** Para todos os timers sem notificar ninguém (o estado continua no snapshot). */
  halt(): void {
    this.disposed = true;
    this.clearTimers();
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
    if (this.disposeTimer) clearTimeout(this.disposeTimer);
  }

  dispose(): void {
    if (this.disposed) return;
    this.halt();
    for (const s of this.seats) {
      if (!this.departed.has(s.playerId)) this.transport.toPlayer(s.playerId, EV.gameClosed, { roomId: this.id });
    }
    this.hooks.onDispose?.(this);
  }

  /* ---------------------------------------------------------------- */
  /* Internos                                                          */
  /* ---------------------------------------------------------------- */

  private broadcast(): void {
    this.seats.forEach((p, seat) => {
      if (!this.departed.has(p.playerId)) this.transport.toPlayer(p.playerId, EV.state, this.viewFor(seat));
    });
  }

  private afterChange(): void {
    if (this.disposed) return;
    this.schedule();
    this.broadcast();
    this.hooks.onChange?.(this);
  }

  private clearTimers(): void {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    if (this.actionTimer) clearTimeout(this.actionTimer);
    this.phaseTimer = this.actionTimer = null;
  }

  private schedule(): void {
    const s = this.match.state;
    const r = s.round;

    if (s.phase === 'finished') {
      this.clearTimers();
      this.deadline = null;
      for (const t of this.graceTimers.values()) clearTimeout(t);
      this.graceTimers.clear();
      if (!this.finishedNotified) {
        this.finishedNotified = true;
        this.hooks.onFinished?.(this);
        this.scheduleDispose(this.timings.finishedRoomTtlMs);
      }
      return;
    }

    if (s.phase === 'trickEnd' || s.phase === 'handEnd') {
      if (this.actionTimer) clearTimeout(this.actionTimer);
      this.actionTimer = null;
      this.deadline = null;
      this.awaitingKey = '';
      if (!this.phaseTimer) {
        const delay = s.phase === 'trickEnd' ? this.timings.trickEndMs : this.timings.handEndMs;
        this.phaseTimer = setTimeout(() => {
          this.phaseTimer = null;
          if (this.match.advance()) this.afterChange();
        }, delay);
      }
      return;
    }

    // Fases que aguardam ação de jogador(es).
    const awaiting = this.match.awaitingSeats();
    const key = [s.phase, r.number, r.tricks.length, r.current.plays.length, r.bet?.value ?? 0, r.bet?.requesterSeat ?? -1, r.turn].join(':');
    if (key === this.awaitingKey) return;
    this.awaitingKey = key;
    if (this.actionTimer) clearTimeout(this.actionTimer);
    const anyConnected = awaiting.some((seat) => this.seats[seat].connected);
    const ms = anyConnected ? this.timings.turnMs : this.timings.disconnectedTurnMs;
    this.deadline = Date.now() + ms;
    this.actionTimer = setTimeout(() => {
      this.actionTimer = null;
      const seats = this.match.awaitingSeats();
      // Prioriza agir por um jogador desconectado; senão, o primeiro aguardado.
      const actor = seats.find((x) => !this.seats[x].connected) ?? seats[0];
      if (actor !== undefined && this.match.autoAct(actor)) {
        this.awaitingKey = '';
        this.afterChange();
      }
    }, ms);
  }

  private startGrace(seat: Seat): void {
    this.clearGrace(seat);
    this.graceTimers.set(
      seat,
      setTimeout(() => {
        this.graceTimers.delete(seat);
        if (!this.seats[seat].connected && !this.finished) {
          // Regra de abandono: não voltou dentro da janela → a dupla perde por W.O.
          this.match.forfeit(seat);
          this.afterChange();
        }
      }, this.timings.reconnectGraceMs),
    );
  }

  private clearGrace(seat: Seat): void {
    const t = this.graceTimers.get(seat);
    if (t) clearTimeout(t);
    this.graceTimers.delete(seat);
  }

  private scheduleDispose(ms: number): void {
    if (this.disposeTimer) clearTimeout(this.disposeTimer);
    this.disposeTimer = setTimeout(() => this.dispose(), ms);
  }
}
