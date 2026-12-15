/**
 * Persistência opcional do estado (sessões + salas em andamento), para que um
 * reinício do servidor não destrua as partidas. Os clientes se reconectam
 * automaticamente com o token da sessão e retomam de onde pararam.
 *
 *  - FileSnapshotStore: JSON em disco (padrão; zero configuração).
 *  - RedisSnapshotStore: usa REDIS_URL (indicado para containers/produção).
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { GameModeId } from '@truco/shared';
import type { MatchState } from '../engine/types';
import type { SeatPlayer } from '../rooms/projection';
import type { PersistedSession } from '../sessions/SessionManager';
import type { TableSnapshot } from '../tables/PrivateTableManager';

export interface RoomSnapshot {
  id: string;
  mode: GameModeId;
  createdAt: number;
  seats: SeatPlayer[];
  match: MatchState;
}

export interface Snapshot {
  version: 1;
  savedAt: number;
  sessions: PersistedSession[];
  rooms: RoomSnapshot[];
  /** Mesas privadas (opcional: snapshots antigos não têm). */
  tables?: TableSnapshot[];
}

export interface SnapshotStore {
  load(): Promise<Snapshot | null>;
  save(snapshot: Snapshot): Promise<void>;
  close(): Promise<void>;
}

/** Snapshots mais velhos que isso são descartados (partidas abandonadas). */
export const SNAPSHOT_MAX_AGE_MS = 30 * 60 * 1000;

function valid(s: unknown): s is Snapshot {
  const x = s as Snapshot;
  return !!x && x.version === 1 && Array.isArray(x.sessions) && Array.isArray(x.rooms) && Date.now() - x.savedAt < SNAPSHOT_MAX_AGE_MS;
}

export class NullSnapshotStore implements SnapshotStore {
  async load() { return null; }
  async save() {}
  async close() {}
}

export class FileSnapshotStore implements SnapshotStore {
  constructor(private readonly file: string) {}

  async load(): Promise<Snapshot | null> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      return valid(data) ? data : null;
    } catch {
      return null;
    }
  }

  async save(snapshot: Snapshot): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot));
    await rename(tmp, this.file).catch(async () => {
      await rm(this.file, { force: true });
      await rename(tmp, this.file);
    });
  }

  async close() {}
}

export class RedisSnapshotStore implements SnapshotStore {
  private static KEY = 'truco:snapshot';
  private client: import('ioredis').Redis | null = null;

  constructor(private readonly url: string) {}

  private async redis() {
    if (!this.client) {
      const { Redis } = await import('ioredis');
      this.client = new Redis(this.url, { maxRetriesPerRequest: 2, lazyConnect: false });
    }
    return this.client;
  }

  async load(): Promise<Snapshot | null> {
    try {
      const raw = await (await this.redis()).get(RedisSnapshotStore.KEY);
      const data = raw ? JSON.parse(raw) : null;
      return valid(data) ? data : null;
    } catch {
      return null;
    }
  }

  async save(snapshot: Snapshot): Promise<void> {
    await (await this.redis()).set(RedisSnapshotStore.KEY, JSON.stringify(snapshot), 'PX', SNAPSHOT_MAX_AGE_MS);
  }

  async close(): Promise<void> {
    await this.client?.quit().catch(() => undefined);
  }
}
