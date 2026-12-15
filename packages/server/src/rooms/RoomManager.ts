import { randomBytes } from 'node:crypto';
import type { GameModeId } from '@truco/shared';
import type { Timings } from '../config';
import { TrucoMatch } from '../engine/TrucoMatch';
import type { Rng } from '../engine/rng';
import { drawSeats } from '../matchmaking/Matchmaker';
import type { RoomSnapshot } from '../persistence/SnapshotStore';
import type { Session, SessionManager } from '../sessions/SessionManager';
import { GameRoom, type RoomTransport } from './GameRoom';

export class RoomManager {
  private rooms = new Map<string, GameRoom>();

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

  /** Cria uma partida: sorteia os lugares (e portanto as duplas) e quem começa. */
  create(mode: GameModeId, players: Session[]): GameRoom {
    const id = randomBytes(6).toString('base64url');
    const seated = drawSeats(players, this.rng);
    const match = TrucoMatch.create(this.rng, { playerCount: seated.length });
    const room = new GameRoom(
      id,
      mode,
      seated.map((s) => ({ playerId: s.playerId, nickname: s.nickname!, avatar: s.avatar!, connected: s.socketId !== null })),
      match,
      this.transport,
      this.timings,
      this.hooks(),
    );
    for (const s of seated) {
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
    for (const r of this.rooms.values()) if (!r.finished) n += r.seats.length;
    return n;
  }

  /** Para todos os timers sem avisar os jogadores (desligamento para reinício). */
  haltAll(): void {
    for (const r of this.rooms.values()) r.halt();
  }

  private hooks() {
    return {
      onChange: () => this.onChange(),
      onDispose: (room: GameRoom) => {
        this.rooms.delete(room.id);
        for (const seat of room.seats) {
          const s = this.sessions.getByPlayer(seat.playerId);
          if (s && s.roomId === room.id) s.roomId = null;
        }
        this.onChange();
      },
    };
  }
}
