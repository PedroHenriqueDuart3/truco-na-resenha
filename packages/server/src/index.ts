import { networkInterfaces } from 'node:os';
import { loadConfig } from './config';
import { createGameServer } from './app';

const config = loadConfig();
const server = await createGameServer({ config });
const port = await server.start();

const lan = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === 'IPv4' && !n.internal)
  .map((n) => n!.address);
if (lan.length) console.log(`[truco] Na rede local: ${lan.map((ip) => `http://${ip}:${port}`).join('  ')}`);

let stopping = false;
const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  console.log(`[truco] ${signal} recebido — salvando estado e encerrando…`);
  const force = setTimeout(() => process.exit(1), 8_000);
  await server.stop();
  clearTimeout(force);
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
