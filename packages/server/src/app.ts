/**
 * Montagem do servidor: Fastify (HTTP + arquivos estáticos do cliente) + Socket.IO.
 * Exposto como fábrica para ser usado tanto em produção (index.ts) quanto nos testes.
 */
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import { EV } from '@truco/shared';
import type { ServerConfig } from './config';
import { cryptoRng, type Rng } from './engine/rng';
import { attachGateway, playerChannel } from './gateway/socketGateway';
import { Matchmaker } from './matchmaking/Matchmaker';
import { FileSnapshotStore, NullSnapshotStore, RedisSnapshotStore, type SnapshotStore } from './persistence/SnapshotStore';
import { RoomManager } from './rooms/RoomManager';
import { SessionManager } from './sessions/SessionManager';
import { PrivateTableManager } from './tables/PrivateTableManager';

export interface GameServerOptions {
  config: ServerConfig;
  rng?: Rng;
  store?: SnapshotStore;
  quiet?: boolean;
}

export async function createGameServer({ config, rng = cryptoRng, store, quiet }: GameServerOptions) {
  const log = (msg: string) => {
    if (!quiet) console.log(`[truco] ${msg}`);
  };
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024 });

  const snapshotStore: SnapshotStore =
    store ?? (config.redisUrl ? new RedisSnapshotStore(config.redisUrl) : config.snapshotFile ? new FileSnapshotStore(config.snapshotFile) : new NullSnapshotStore());

  const io = new Server(app.server, {
    cors: { origin: config.corsOrigin },
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 10_000,
    pingTimeout: 8_000,
    connectionStateRecovery: undefined,
  });

  const sessions = new SessionManager();
  const matchmaker = new Matchmaker();
  let dirty = false;
  const markDirty = () => {
    dirty = true;
  };
  const transport = {
    toPlayer: (playerId: string, event: string, payload: unknown) => {
      io.to(playerChannel(playerId)).emit(event, payload);
    },
  };
  const rooms = new RoomManager(sessions, transport, config.timings, rng, markDirty);
  const tables = new PrivateTableManager(rng);

  // Restaura partidas de um reinício anterior.
  const snapshot = await snapshotStore.load();
  if (snapshot) {
    sessions.restore(snapshot.sessions);
    const n = rooms.restore(snapshot.rooms);
    tables.restore(snapshot.tables, (id) => !!rooms.get(id));
    log(`Estado restaurado: ${snapshot.sessions.length} sessões, ${n} partidas, ${tables.count()} mesas privadas.`);
  }

  const gateway = attachGateway({ io, sessions, matchmaker, rooms, tables, maxConnectionsPerIp: config.maxConnectionsPerIp, clientIp: config.clientIp, rateLimitMultiplier: config.rateLimitMultiplier, markDirty, log });

  const saveSnapshot = async () => {
    dirty = false;
    await snapshotStore.save({ version: 1, savedAt: Date.now(), sessions: sessions.snapshot(), rooms: rooms.snapshot(), tables: tables.snapshot() });
  };
  const persistTimer = setInterval(() => {
    if (dirty) saveSnapshot().catch((e) => log(`Falha ao salvar snapshot: ${e}`));
  }, 2_000);
  const pruneTimer = setInterval(() => sessions.prune(), 10 * 60_000);

  app.get('/health', async () => ({ ok: true, online: sessions.connectedCount(), playing: rooms.playingCount() }));

  if (config.clientDist) {
    await app.register(fastifyStatic, { root: config.clientDist, prefix: '/', wildcard: false });
    // SPA: qualquer rota desconhecida (GET) devolve o index.html.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/socket.io')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not found' });
    });
  }

  let started = false;
  return {
    app,
    io,
    sessions,
    matchmaker,
    rooms,
    tables,
    async start(): Promise<number> {
      await app.listen({ port: config.port, host: config.host });
      started = true;
      const addr = app.server.address();
      const port = typeof addr === 'object' && addr ? addr.port : config.port;
      log(`Servidor ouvindo em http://${config.host}:${port}${config.clientDist ? ' (servindo o cliente)' : ''}`);
      return port;
    },
    /** Encerramento gracioso: salva o estado para retomar as partidas após o reinício. */
    async stop(options: { persist?: boolean } = {}): Promise<void> {
      clearInterval(persistTimer);
      clearInterval(pruneTimer);
      gateway.stop();
      if (options.persist !== false) await saveSnapshot().catch((e) => log(`Falha ao salvar snapshot: ${e}`));
      rooms.haltAll();
      io.emit(EV.error, { ok: false, code: 'INTERNAL', message: 'Servidor reiniciando…' });
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (started) await app.close().catch(() => undefined);
      await snapshotStore.close();
    },
  };
}

export type GameServer = Awaited<ReturnType<typeof createGameServer>>;
