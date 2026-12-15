import { randomBytes } from 'node:crypto';
import { BOT_PERSONAS, getMode, type BotLevelId, type GameModeId } from '@truco/shared';
import type { Timings } from '../config';
import { TrucoMatch } from '../engine/TrucoMatch';
import type { Rng } from '../engine/rng';
import { shuffle } from '../engine/rng';
import { drawSeats } from '../matchmaking/Matchmaker';
import type { RoomSnapshot } from '../persistence/SnapshotStore';
import type { Session, SessionManager } from '../sessions/SessionManager';
import { GameRoom, type RoomTransport } from './GameRoom';
import type { SeatPlayer } from './projection';

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  /** Avisado quando uma partida termina (mesas privadas voltam para o lobby). */
  onFinished: ((room: GameRoom) => void) | null = null;

  constructor(
    private readonly sessions: SessionManager,
    private readonly transport: RoomTransport,
    private readonly timings: Timings,
    private readonly rng: Rng,
    private readonly onChange: () => void,
  ) {}

  get(id: string | null | undefined): GameRoom | undefined {
    return id ? this.rooms.get(id) : undefined;
  }

  /** Cria uma partida da fila pública. */
  create(mode: GameModeId, players: Session[]): GameRoom {
    return this.createDrawn(mode, players.map((s) => GameRoom.seatFor(s)));
  }

  /** Sorteia os lugares e cria a partida. É o único caminho: ninguém escolhe time, em nenhum modo. */
  createDrawn(mode: GameModeId, players: SeatPlayer[]): GameRoom {
    return this.createSeated(mode, drawSeats(players, this.rng));
  }

  /**
   * Partida contra robôs: uma pessoa e robôs do mesmo nível no resto da mesa.
   * Os robôs são identificados na mesa.
   */
  createWithBots(mode: GameModeId, human: Session, level: BotLevelId): GameRoom {
    const players = getMode(mode)?.players ?? 4;
    const personas = this.botPersonas(players - 1);
    const seats: SeatPlayer[] = [GameRoom.seatFor(human)];
    for (let i = 1; i < players; i++) seats.push(RoomManager.botSeat(personas[i - 1], level));
    return this.createDrawn(mode, seats);
  }

  /** Sorteia nomes de robôs sem repetir. */
  botPersonas(count: number) {
    return shuffle(BOT_PERSONAS, this.rng).slice(0, count);
  }

  static botSeat(persona: { name: string; avatar: SeatPlayer['avatar'] }, level: BotLevelId): SeatPlayer {
    return { playerId: `bot-${randomBytes(6).toString('base64url')}`, nickname: persona.name, avatar: persona.avatar, connected: true, bot: level };
  }

  private createSeated(mode: GameModeId, seats: SeatPlayer[]): GameRoom {
    const id = randomBytes(6).toString('base64url');
    const match = TrucoMatch.create(this.rng, { playerCount: seats.length });
    const room = new GameRoom(id, mode, seats, match, this.transport, this.timings, this.hooks());
    for (const seat of seats) {
      if (seat.bot) continue;
      const s = this.sessions.getByPlayer(seat.playerId);
      if (!s) continue;
      s.roomId = id;
      s.queuedMode = null;
      s.recentActionIds = [];
    }
    this.rooms.set(id, room);
    return room;
  }

  restore(snapshots: RoomSnapshot[]): number {
    let n = 0;
    for (const snap of snapshots) {
      if (snap.match.phase === 'finished') continue;
      const room = GameRoom.fromSnapshot(snap, this.transport, this.timings, this.hooks());
      this.rooms.set(room.id, room);
      room.start();
      n++;
    }
    return n;
  }

  snapshot(): RoomSnapshot[] {
    return [...this.rooms.values()].filter((r) => !r.finished).map((r) => r.snapshot());
  }

  playingCount(): number {
    let n = 0;
    for (const r of this.rooms.values()) if (!r.finished) n += r.seats.filter((s) => !s.bot).length;
    return n;
  }

  /** Para todos os timers sem avisar os jogadores (desligamento para reinício). */
  haltAll(): void {
    for (const r of this.rooms.values()) r.halt();
  }

  private hooks() {
    return {
      onChange: () => this.onChange(),
      onFinished: (room: GameRoom) => this.onFinished?.(room),
      onDispose: (room: GameRoom) => {
        this.rooms.delete(room.id);
        for (const seat of room.seats) {
          if (seat.bot) continue;
          const s = this.sessions.getByPlayer(seat.playerId);
          if (s && s.roomId === room.id) s.roomId = null;
        }
        this.onChange();
      },
    };
  }
}
