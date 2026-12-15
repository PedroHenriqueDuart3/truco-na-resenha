import { io as connect, type Socket } from 'socket.io-client';
import { EV, type Ack, type ChatMessage, type HelloResponse, type PlayerView, type PrivateTableView, type QueueStatus, type Signal, type TableClosed } from '@truco/shared';
import { createGameServer, type GameServer } from '../src/app';
import type { ServerConfig, Timings } from '../src/config';
import type { SnapshotStore } from '../src/persistence/SnapshotStore';
import { NullSnapshotStore } from '../src/persistence/SnapshotStore';

export const FAST: Timings = {
  trickEndMs: 5,
  handEndMs: 5,
  turnMs: 3_000,
  disconnectedTurnMs: 40,
  reconnectGraceMs: 3_000,
  finishedRoomTtlMs: 3_000,
  botThinkMs: 5,
};

export async function startServer(opts: { timings?: Partial<Timings>; store?: SnapshotStore; rateLimitMultiplier?: number; maxConnectionsPerIp?: number } = {}): Promise<{ server: GameServer; url: string }> {
  const config: ServerConfig = {
    port: 0,
    host: '127.0.0.1',
    corsOrigin: '*',
    clientDist: null,
    snapshotFile: null,
    redisUrl: null,
    maxConnectionsPerIp: opts.maxConnectionsPerIp ?? 1000,
    clientIp: { ipHeader: null, trustProxy: 0 },
    rateLimitMultiplier: opts.rateLimitMultiplier ?? 1,
    timings: { ...FAST, ...opts.timings },
  };
  const server = await createGameServer({ config, store: opts.store ?? new NullSnapshotStore(), quiet: true });
  const port = await server.start();
  return { server, url: `http://127.0.0.1:${port}` };
}

let counter = 0;

/** Cliente de teste: um "jogador" real conectado por WebSocket. */
export class TestClient {
  socket!: Socket;
  token: string | undefined;
  playerId = '';
  view: PlayerView | null = null;
  views: PlayerView[] = [];
  signals: Signal[] = [];
  chats: ChatMessage[] = [];
  queue: QueueStatus | null = null;
  matchFound: { roomId: string } | null = null;
  closed = false;
  table: PrivateTableView | null = null;
  tableClosed: TableClosed[] = [];

  constructor(
    readonly url: string,
    readonly name: string,
  ) {}

  async connect(token?: string): Promise<HelloResponse> {
    this.socket = connect(this.url, { transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.on(EV.state, (v: PlayerView) => {
      if (!this.view || v.version >= this.view.version || v.roomId !== this.view.roomId) this.view = v;
      this.views.push(v);
    });
    this.socket.on(EV.signal, (s: Signal) => this.signals.push(s));
    this.socket.on(EV.chat, (m: ChatMessage) => this.chats.push(m));
    this.socket.on(EV.queueStatus, (q: QueueStatus) => (this.queue = q));
    this.socket.on(EV.matchFound, (m: { roomId: string }) => (this.matchFound = m));
    this.socket.on(EV.gameClosed, () => (this.closed = true));
    this.socket.on(EV.tableState, (t: PrivateTableView) => (this.table = t));
    this.socket.on(EV.tableClosed, (c: TableClosed) => {
      this.tableClosed.push(c);
      this.table = null;
    });
    await new Promise<void>((resolve, reject) => {
      this.socket.once('connect', () => resolve());
      this.socket.once('connect_error', reject);
    });
    const res = await this.emit<HelloResponse>(EV.hello, { token: token ?? this.token, resume: 'tab' });
    if (!res.ok) throw new Error(res.message);
    this.token = res.data!.token;
    this.playerId = res.data!.playerId;
    return res.data!;
  }

  emit<T = unknown>(event: string, payload?: unknown): Promise<Ack<T>> {
    return this.socket.timeout(3000).emitWithAck(event, payload) as Promise<Ack<T>>;
  }

  async enter(avatar = '🤠', mode = 'paulista-2v2'): Promise<void> {
    const p = await this.emit(EV.setProfile, { nickname: this.name, avatar });
    if (!p.ok) throw new Error(p.message);
    const q = await this.emit(EV.queueJoin, { mode });
    if (!q.ok) throw new Error(q.message);
  }

  async profile(avatar = '🤠'): Promise<void> {
    const p = await this.emit(EV.setProfile, { nickname: this.name, avatar });
    if (!p.ok) throw new Error(p.message);
  }

  act(action: unknown, actionId = `a${++counter}-${Math.random().toString(36).slice(2)}`) {
    return this.emit(EV.action, { actionId, action });
  }

  disconnect() {
    this.socket.disconnect();
  }
}

export async function waitFor<T>(fn: () => T | undefined | null | false, timeout = 5000, label = 'condição'): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error(`Timeout esperando ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cria 4 clientes, entra na fila e espera a partida começar. */
export async function fourPlayers(url: string): Promise<TestClient[]> {
  const names = ['Pedro', 'João', 'Maria', 'Lucas'];
  const clients = names.map((n) => new TestClient(url, n));
  for (const c of clients) {
    await c.connect();
    await c.enter();
  }
  await waitFor(() => clients.every((c) => c.view), 5000, 'partida começar');
  return clients;
}

/** Retorna o cliente sentado em determinado assento. */
export function bySeat(clients: TestClient[], seat: number): TestClient {
  return clients.find((c) => c.view!.mySeat === seat)!;
}
