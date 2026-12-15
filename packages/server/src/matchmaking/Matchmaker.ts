/**
 * Filas de matchmaking por modalidade (FIFO). Quando há jogadores suficientes,
 * os primeiros da fila formam uma partida; as duplas são sorteadas em `drawSeats`.
 * As modalidades ficam isoladas: cada uma tem sua própria fila e quantidade de jogadores.
 */
import { getMode, type GameModeId } from '@truco/shared';
import { shuffle, type Rng } from '../engine/rng';

export class Matchmaker {
  private queues = new Map<GameModeId, string[]>();

  private queue(mode: GameModeId): string[] {
    let q = this.queues.get(mode);
    if (!q) {
      q = [];
      this.queues.set(mode, q);
    }
    return q;
  }

  /** Entra na fila (idempotente). Retorna a posição (1-based). */
  join(playerId: string, mode: GameModeId): number {
    this.leave(playerId);
    const q = this.queue(mode);
    q.push(playerId);
    return q.length;
  }

  /** Sai de qualquer fila. Retorna a modalidade de onde saiu. */
  leave(playerId: string): GameModeId | null {
    for (const [mode, q] of this.queues) {
      const i = q.indexOf(playerId);
      if (i >= 0) {
        q.splice(i, 1);
        return mode;
      }
    }
    return null;
  }

  /** Se houver jogadores suficientes, remove-os da fila e os retorna. */
  take(mode: GameModeId): string[] | null {
    const info = getMode(mode);
    const q = this.queue(mode);
    if (!info || q.length < info.players) return null;
    return q.splice(0, info.players);
  }

  waiting(mode: GameModeId): string[] {
    return [...this.queue(mode)];
  }

  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [mode, q] of this.queues) out[mode] = q.length;
    return out;
  }
}

/**
 * Sorteio de lugares/duplas: embaralha os jogadores e os senta nos assentos 0..n-1.
 * Duplas = assentos pares (0 e 2) contra ímpares (1 e 3), ou seja, parceiros sentam frente a frente.
 * Com Fisher–Yates, cada uma das 3 combinações de duplas possíveis tem probabilidade 1/3.
 */
export function drawSeats<T>(players: readonly T[], rng: Rng): T[] {
  return shuffle(players, rng);
}
