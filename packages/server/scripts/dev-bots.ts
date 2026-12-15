/**
 * FERRAMENTA DE DESENVOLVIMENTO — não faz parte do servidor nem do matchmaking.
 *
 * Conecta N clientes de teste por WebSocket (como se fossem navegadores) para
 * completar uma mesa quando você quer testar sozinho. Eles jogam a carta mais
 * à esquerda, às vezes pedem truco e respondem pedidos aleatoriamente.
 *
 * Uso:  npm run bots -- 3              (3 robôs em http://localhost:3001)
 *       npm run bots -- 3 http://192.168.0.10:3001
 *       npm run bots -- 5 http://localhost:3001 paulista-3v3
 */
import { io } from 'socket.io-client';
import { EV, type Ack, type HelloResponse, type PlayerView } from '@truco/shared';

const count = Math.max(1, Math.min(5, Number(process.argv[2] ?? 3)));
const url = process.argv[3] ?? 'http://localhost:3001';
const mode = process.argv[4] ?? 'paulista-2v2';
const NAMES = ['Robô Tião', 'Robô Zefa', 'Robô Nico', 'Robô Juca', 'Robô Bia'];
const AVATARS = ['🐔', '🦜', '🐶', '🦊', '🐸'];

function bot(i: number) {
  const socket = io(url, { transports: ['websocket'] });
  const name = NAMES[i];
  let acted = -1;
  let busy = false;
  const ask = <T>(ev: string, payload?: unknown) => socket.timeout(4000).emitWithAck(ev, payload) as Promise<Ack<T>>;

  let token: string | undefined;
  socket.on('connect', async () => {
    // Reaproveita o token: após uma queda/reinício, volta para a mesma partida.
    const hello = await ask<HelloResponse>(EV.hello, token ? { token, resume: 'tab' } : {});
    if (!hello.ok || !hello.data) return;
    token = hello.data.token;
    console.log(`[${name}] conectado (${hello.data.resumed ? 'sessão retomada' : 'nova sessão'})`);
    if (hello.data.roomId) return;
    await ask(EV.setProfile, { nickname: name, avatar: AVATARS[i] });
    await ask(EV.queueJoin, { mode });
    console.log(`[${name}] na fila`);
  });

  let latest: PlayerView | null = null;
  const onState = (v: PlayerView) => {
    latest = v;
    if (v.matchResult) {
      if (acted !== -2) {
        acted = -2;
        console.log(`[${name}] fim de partida — placar ${v.matchResult.finalScore.join(' x ')}. Voltando para a fila em 5s.`);
        setTimeout(async () => {
          await ask(EV.leave);
          await ask(EV.queueJoin, { mode });
        }, 5000);
      }
      return;
    }
    if (busy || acted === v.version || !v.awaiting.includes(v.mySeat)) return;
    acted = v.version;
    busy = true;
    const delay = 700 + Math.random() * 1100;
    setTimeout(async () => {
      const L = v.legal;
      const first = v.awaiting[0] === v.mySeat;
      let action: unknown = null;
      if (L.maoDeOnze && first) action = { type: 'maoDeOnze', decision: Math.random() < 0.7 ? 'play' : 'run' };
      else if (L.respond && first) {
        const r = Math.random();
        action = { type: 'respond', response: r < 0.6 ? 'accept' : r < 0.85 || !L.raiseTo ? 'run' : 'raise' };
      } else if (L.truco && Math.random() < 0.12) action = { type: 'truco' };
      else if (L.play) action = { type: 'play', cardId: v.myHand[0].id };
      if (action) {
        const res = await ask(EV.action, { actionId: `${name}-${Date.now()}-${Math.random()}`, action });
        if (!res.ok) console.log(`[${name}] ação recusada: ${res.message}`);
      }
      busy = false;
      // Reavalia o estado mais recente (pode ter chegado enquanto agíamos).
      if (latest && latest.version !== v.version) onState(latest);
    }, delay);
  };
  socket.on(EV.state, onState);

  socket.on('disconnect', () => console.log(`[${name}] desconectado`));
}

console.log(`Iniciando ${count} robô(s) de teste em ${url}…`);
for (let i = 0; i < count; i++) bot(i);
