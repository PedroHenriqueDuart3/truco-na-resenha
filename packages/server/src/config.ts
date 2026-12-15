/**
 * Configuração por variáveis de ambiente (arquivo .env opcional na raiz do servidor).
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ClientIpOptions } from './security/clientIp';

for (const candidate of ['.env', '../../.env']) {
  const path = resolve(process.cwd(), candidate);
  if (existsSync(path)) {
    try {
      process.loadEnvFile(path);
    } catch {
      /* ignora .env inválido */
    }
    break;
  }
}

const num = (name: string, fallback: number) => {
  const raw = process.env[name];
  const n = raw === undefined || raw === '' ? NaN : Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

export interface Timings {
  /** Exibição da vaza concluída antes de recolher as cartas. */
  trickEndMs: number;
  /** Exibição do resultado da mão antes de distribuir a próxima. */
  handEndMs: number;
  /** Tempo para agir (jogar, responder truco, decidir mão de onze). */
  turnMs: number;
  /** Tempo para agir quando o jogador está desconectado. */
  disconnectedTurnMs: number;
  /** Janela para reconectar antes de configurar abandono (W.O.). */
  reconnectGraceMs: number;
  /** Tempo que a sala encerrada permanece disponível (tela de resultado). */
  finishedRoomTtlMs: number;
  /** Tempo médio que um robô "pensa" antes de agir. */
  botThinkMs: number;
}

export interface ServerConfig {
  port: number;
  host: string;
  corsOrigin: string | string[];
  clientDist: string | null;
  snapshotFile: string | null;
  redisUrl: string | null;
  maxConnectionsPerIp: number;
  /** Como descobrir o IP real do cliente atrás de um proxy. */
  clientIp: ClientIpOptions;
  /** Multiplicador dos limites de taxa (1 = padrão). */
  rateLimitMultiplier: number;
  timings: Timings;
}

export function loadConfig(): ServerConfig {
  const origin = process.env.CLIENT_ORIGIN?.trim();
  const clientDist = process.env.CLIENT_DIST ?? resolve(process.cwd(), '../client/dist');
  return {
    port: num('PORT', 3001),
    host: process.env.HOST || '0.0.0.0',
    corsOrigin: origin ? origin.split(',').map((s) => s.trim()) : '*',
    clientDist: existsSync(clientDist) ? clientDist : null,
    snapshotFile: process.env.SNAPSHOT_FILE === 'off' ? null : resolve(process.cwd(), process.env.SNAPSHOT_FILE || 'data/snapshot.json'),
    redisUrl: process.env.REDIS_URL?.trim() || null,
    maxConnectionsPerIp: num('MAX_CONNECTIONS_PER_IP', 16),
    clientIp: {
      ipHeader: process.env.CLIENT_IP_HEADER?.trim().toLowerCase() || null,
      trustProxy: Math.max(0, Math.trunc(num('TRUST_PROXY', 0))),
    },
    rateLimitMultiplier: num('RATE_LIMIT_MULTIPLIER', 1),
    timings: {
      trickEndMs: num('TRICK_END_MS', 1700),
      handEndMs: num('HAND_END_MS', 3200),
      turnMs: num('TURN_TIMEOUT_MS', 30_000),
      disconnectedTurnMs: num('DISCONNECTED_TURN_MS', 8_000),
      reconnectGraceMs: num('RECONNECT_GRACE_MS', 90_000),
      finishedRoomTtlMs: num('FINISHED_ROOM_TTL_MS', 120_000),
      botThinkMs: num('BOT_THINK_MS', 1_100),
    },
  };
}
