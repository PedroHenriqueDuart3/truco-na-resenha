import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EV, type PlayerView } from '@truco/shared';
import { FileSnapshotStore } from '../src/persistence/SnapshotStore';
import { bySeat, fourPlayers, sleep, startServer, TestClient, waitFor } from './support';
import type { GameServer } from '../src/app';

let servers: GameServer[] = [];
let clients: TestClient[] = [];

afterEach(async () => {
  for (const c of clients) c.socket?.disconnect();
  for (const s of servers) await s.stop({ persist: false });
  servers = [];
  clients = [];
});

async function setup(timings = {}, rateLimitMultiplier = 1) {
  const { server, url } = await startServer({ timings, rateLimitMultiplier });
  servers.push(server);
  return url;
}

/** Remove da visão as áreas onde cartas de outros podem aparecer legitimamente. */
function privateCardIds(v: PlayerView): string {
  const { table, lastTrick, events, partnerHands, matchResult, ...rest } = v;
  void table; void lastTrick; void events; void partnerHands; void matchResult;
  return JSON.stringify(rest);
}

describe('Matchmaking via WebSocket', () => {
  it('4 jogadores na fila → partida criada com duplas sorteadas e cartas distribuídas', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const roomIds = new Set(clients.map((c) => c.view!.roomId));
    expect(roomIds.size).toBe(1);
    const seats = clients.map((c) => c.view!.mySeat).sort();
    expect(seats).toEqual([0, 1, 2, 3]);
    for (const c of clients) {
      const v = c.view!;
      expect(v.players).toHaveLength(4);
      expect(v.myHand).toHaveLength(3);
      expect(v.players.filter((p) => p.team === v.myTeam)).toHaveLength(2);
      expect(v.score).toEqual([0, 0]);
      // cartas de todos são diferentes
    }
    const all = clients.flatMap((c) => c.view!.myHand.map((h) => h.id));
    expect(new Set(all).size).toBe(12);
  });

  it('com 3 jogadores não inicia; mostra a fila e permite cancelar', async () => {
    const url = await setup();
    clients = ['A1', 'B2', 'C3'].map((n) => new TestClient(url, n));
    for (const c of clients) {
      await c.connect();
      await c.enter();
    }
    await waitFor(() => clients[0].queue?.waiting === 3, 2000, 'fila com 3');
    expect(clients[0].queue).toMatchObject({ waiting: 3, needed: 4 });
    expect(clients.every((c) => !c.matchFound)).toBe(true);
    await clients[2].emit(EV.queueLeave);
    await waitFor(() => clients[0].queue?.waiting === 2, 2000, 'fila com 2');
  });

  it('exige apelido válido e perfil antes de entrar na fila', async () => {
    const url = await setup();
    const c = new TestClient(url, 'x');
    clients = [c];
    await c.connect();
    expect(await c.emit(EV.queueJoin, { mode: 'paulista-2v2' })).toMatchObject({ ok: false, code: 'NO_PROFILE' });
    expect(await c.emit(EV.setProfile, { nickname: 'p0rra', avatar: '🤠' })).toMatchObject({ ok: false, code: 'INVALID_NICKNAME' });
    expect(await c.emit(EV.setProfile, { nickname: 'Pedro', avatar: '💩' })).toMatchObject({ ok: false, code: 'INVALID_AVATAR' });
    expect(await c.emit(EV.setProfile, { nickname: 'Pedro', avatar: '🦊' })).toMatchObject({ ok: true });
    expect(await c.emit(EV.queueJoin, { mode: 'paulista-4v4' })).toMatchObject({ ok: false, code: 'INVALID_MODE' });
  });
});

describe('Partida completa com 4 clientes', () => {
  it('joga uma partida inteira sem intervenção manual, com truco, e ninguém vê cartas alheias', async () => {
    // Os robôs de teste jogam muito mais rápido que humanos: afrouxa o rate limit só aqui.
    const url = await setup({}, 100);
    clients = await fourPlayers(url);
    let rnd = 12345;
    const random = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
    const acted = new Map<TestClient, number>();
    const handsBySeat = new Map<string, Set<string>>(); // `${hand}:${seat}` → ids

    const deadline = Date.now() + 25_000;
    while (!clients.every((c) => c.view?.matchResult) && Date.now() < deadline) {
      for (const c of clients) {
        const v = c.view;
        if (!v || acted.get(c) === v.version) continue;
        const key = `${v.handNumber}:${v.mySeat}`;
        if (!handsBySeat.has(key) && v.handKind !== 'maoDeFerro') handsBySeat.set(key, new Set(v.myHand.map((h) => h.id)));
        const L = v.legal;
        let action: unknown = null;
        // Decisões de dupla (resposta ao truco, mão de onze): responde só o primeiro da dupla.
        const teamDecider = v.awaiting[0] === v.mySeat;
        if (L.maoDeOnze && teamDecider) action = { type: 'maoDeOnze', decision: random() < 0.7 ? 'play' : 'run' };
        else if (L.respond && teamDecider) {
          const r = random();
          action = { type: 'respond', response: r < 0.55 ? 'accept' : r < 0.8 || L.raiseTo === null ? 'run' : 'raise' };
        } else if (L.truco && random() < 0.15) action = { type: 'truco' };
        else if (L.play) action = { type: 'play', cardId: v.myHand[0].id };
        if (action) {
          acted.set(c, v.version);
          const res = await c.act(action);
          expect(res.ok, JSON.stringify(res)).toBe(true);
        }
      }
      await sleep(1);
    }

    const results = clients.map((c) => c.view!.matchResult!);
    expect(results.every(Boolean)).toBe(true);
    const r = results[0];
    expect(Math.max(...r.finalScore)).toBe(12);
    expect(r.finalScore[r.winnerTeam]).toBe(12);
    expect(r.reason).toBe('points');
    for (const other of results) expect(other).toEqual(r);

    // Privacidade: nenhuma visão contém cartas da mão de outro jogador na mesma mão.
    for (const c of clients) {
      for (const v of c.views) {
        const json = privateCardIds(v);
        for (let seat = 0; seat < 4; seat++) {
          if (seat === v.mySeat) continue;
          const ids = handsBySeat.get(`${v.handNumber}:${seat}`);
          if (!ids) continue;
          for (const id of ids) if (id !== v.vira.id) expect(json).not.toContain(`"${id}"`);
        }
      }
    }
  });
});

describe('Sinais e falas', () => {
  it('sinais chegam SOMENTE ao parceiro', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const s0 = bySeat(clients, 0);
    const s2 = bySeat(clients, 2);
    const [s1, s3] = [bySeat(clients, 1), bySeat(clients, 3)];
    expect(await s0.emit(EV.signal, { signalId: 'piscar' })).toMatchObject({ ok: true });
    await waitFor(() => s2.signals.length === 1, 2000, 'sinal no parceiro');
    await sleep(100);
    expect(s2.signals[0]).toMatchObject({ fromSeat: 0, signalId: 'piscar' });
    expect(s1.signals).toHaveLength(0);
    expect(s3.signals).toHaveLength(0);
    expect(s0.signals).toHaveLength(0);
    // o estado público da mesa não menciona o sinal
    expect(JSON.stringify(s1.views)).not.toContain('piscar');
  });

  it('rejeita sinais desconhecidos e texto livre', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    expect(await clients[0].emit(EV.signal, { signalId: 'tenho zap e 3 de paus' })).toMatchObject({ ok: false });
    expect(await clients[0].emit(EV.chat, { scope: 'public', messageId: 'olá mundo' })).toMatchObject({ ok: false });
    expect(await clients[0].emit(EV.signal, { signalId: { evil: true } })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });
  });

  it('falas públicas vão para todos; falas da dupla só para a dupla', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const s1 = bySeat(clients, 1);
    await s1.emit(EV.chat, { scope: 'public', messageId: 'kkkk' });
    await waitFor(() => clients.every((c) => c.chats.length === 1), 2000, 'fala pública');
    await s1.emit(EV.chat, { scope: 'team', messageId: 'toforte' });
    await waitFor(() => bySeat(clients, 3).chats.length === 2, 2000, 'fala da dupla');
    await sleep(100);
    expect(bySeat(clients, 0).chats).toHaveLength(1);
    expect(bySeat(clients, 2).chats).toHaveLength(1);
    expect(s1.chats).toHaveLength(2);
  });

  it('aplica rate limit contra spam', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const results = await Promise.all(Array.from({ length: 8 }, () => clients[0].emit(EV.chat, { scope: 'public', messageId: 'vamo' })));
    expect(results.filter((r) => !r.ok && r.code === 'RATE_LIMITED').length).toBeGreaterThan(0);
  });
});

describe('Integridade das ações', () => {
  it('rejeita ação fora de turno, carta alheia e payload inválido', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const v = clients[0].view!;
    const turnClient = bySeat(clients, v.turn!);
    const other = clients.find((c) => c !== turnClient)!;
    expect(await other.act({ type: 'play', cardId: other.view!.myHand[0].id })).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
    expect(await turnClient.act({ type: 'play', cardId: other.view!.myHand[0].id })).toMatchObject({ ok: false, code: 'CARD_NOT_IN_HAND' });
    expect(await turnClient.act({ type: 'cheat', points: 12 })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });
    expect(await turnClient.emit(EV.action, { action: { type: 'truco' } })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });
  });

  it('ação duplicada (mesmo actionId) é processada uma única vez', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const t = bySeat(clients, clients[0].view!.turn!);
    const cardId = t.view!.myHand[0].id;
    const [a, b] = await Promise.all([t.act({ type: 'play', cardId }, 'same-id'), t.act({ type: 'play', cardId }, 'same-id')]);
    expect(a.ok && b.ok).toBe(true);
    expect([a, b].some((r) => r.ok && r.duplicate)).toBe(true);
    await waitFor(() => t.view!.myHand.length === 2, 2000, 'carta jogada');
    expect(t.view!.table).toHaveLength(1);
  });

  it('ações simultâneas são serializadas: só são aceitas jogadas na ordem correta de turno', async () => {
    const url = await setup({ trickEndMs: 2000 });
    clients = await fourPlayers(url);
    const mao = clients[0].view!.turn!;
    // Todos tentam jogar ao mesmo tempo, em ordem "errada" (do último ao primeiro do turno).
    const order = [3, 2, 1, 0].map((k) => bySeat(clients, (mao + k) % 4));
    const res = await Promise.all(order.map((c) => c.act({ type: 'play', cardId: c.view!.myHand[0].id })));
    const accepted = res.filter((r) => r.ok).length;
    expect(res.filter((r) => !r.ok).every((r) => !r.ok && r.code === 'NOT_YOUR_TURN')).toBe(true);
    await waitFor(() => clients[0].view!.table.length === accepted, 2000, 'mesa atualizada');
    // As cartas aceitas estão exatamente na ordem de turno a partir do "mão".
    expect(clients[0].view!.table.map((p) => p.seat)).toEqual([0, 1, 2, 3].slice(0, accepted).map((k) => (mao + k) % 4));
  });

  it('dois parceiros respondendo o truco ao mesmo tempo: só uma resposta vale', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const t = bySeat(clients, clients[0].view!.turn!);
    expect(await t.act({ type: 'truco' })).toMatchObject({ ok: true });
    const responders = clients.filter((c) => c.view!.myTeam !== t.view!.myTeam);
    await waitFor(() => responders.every((c) => c.view!.legal.respond), 2000, 'pedido de truco');
    const res = await Promise.all([responders[0].act({ type: 'respond', response: 'accept' }), responders[1].act({ type: 'respond', response: 'run' })]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    await waitFor(() => t.view!.handValue === 3 && !t.view!.bet, 2000, 'truco aceito');
    expect(t.view!.score).toEqual([0, 0]);
  });
});

describe('Reconexão e abandono', () => {
  it('jogador reconecta com o token e recupera mão, placar e turno', async () => {
    const url = await setup({ reconnectGraceMs: 5000, turnMs: 5000, disconnectedTurnMs: 5000 });
    clients = await fourPlayers(url);
    const c = clients[1];
    const before = c.view!;
    const token = c.token!;
    c.disconnect();
    const observer = clients.find((x) => x !== c)!;
    await waitFor(() => observer.view!.players[before.mySeat].connected === false, 2000, 'desconexão visível');

    const back = new TestClient(url, c.name);
    clients.push(back);
    const hello = await back.connect(token);
    expect(hello.resumed).toBe(true);
    expect(hello.roomId).toBe(before.roomId);
    await waitFor(() => back.view, 2000, 'estado após reconectar');
    expect(back.view!.myHand.map((h) => h.id)).toEqual(before.myHand.map((h) => h.id));
    expect(back.view!.mySeat).toBe(before.mySeat);
    expect(back.view!.score).toEqual(before.score);
    await waitFor(() => observer.view!.players[before.mySeat].connected === true, 2000, 'reconexão visível');
  });

  it('nova conexão com o mesmo token derruba a antiga (sem jogador duplicado)', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const c = clients[0];
    const dup = new TestClient(url, c.name);
    clients.push(dup);
    let replaced = false;
    c.socket.on(EV.replaced, () => (replaced = true));
    await dup.connect(c.token);
    await waitFor(() => replaced && c.socket.disconnected, 2000, 'socket antigo derrubado');
    await waitFor(() => dup.view, 2000, 'estado no novo socket');
    expect(dup.view!.players.filter((p) => p.playerId === c.playerId)).toHaveLength(1);
  });

  it('desconectado na sua vez: o servidor joga automaticamente para a partida não travar', async () => {
    const url = await setup({ disconnectedTurnMs: 50, reconnectGraceMs: 5000 });
    clients = await fourPlayers(url);
    const t = bySeat(clients, clients[0].view!.turn!);
    const seat = t.view!.mySeat;
    t.disconnect();
    const obs = clients.find((x) => x !== t)!;
    await waitFor(() => obs.view!.events.some((e) => e.type === 'autoPlay' && e.seat === seat), 3000, 'jogada automática');
  });

  it('quem não volta dentro da janela de reconexão perde por abandono (W.O.)', async () => {
    const url = await setup({ reconnectGraceMs: 150 });
    clients = await fourPlayers(url);
    const quitter = clients[2];
    const seat = quitter.view!.mySeat;
    quitter.disconnect();
    const obs = clients.find((x) => x !== quitter)!;
    await waitFor(() => obs.view!.matchResult, 3000, 'fim por abandono');
    expect(obs.view!.matchResult).toMatchObject({ reason: 'abandon', abandonedSeat: seat, winnerTeam: (seat + 1) % 2 });
  });

  it('sair da partida em andamento encerra com W.O. da dupla de quem saiu', async () => {
    const url = await setup();
    clients = await fourPlayers(url);
    const quitter = clients[0];
    const seat = quitter.view!.mySeat;
    expect(await quitter.emit(EV.leave)).toMatchObject({ ok: true });
    const obs = clients[1];
    await waitFor(() => obs.view!.matchResult, 2000, 'fim por saída');
    expect(obs.view!.matchResult!.winnerTeam).toBe((seat + 1) % 2);
  });

  it('servidor reinicia: partida é restaurada do snapshot e jogadores retomam', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'truco-'));
    const store = new FileSnapshotStore(join(dir, 'snap.json'));
    const timings = { reconnectGraceMs: 10_000, turnMs: 10_000, disconnectedTurnMs: 10_000 };
    const first = await startServer({ timings, store });
    clients = await fourPlayers(first.url);
    const before = clients.map((c) => ({ token: c.token!, view: c.view! }));
    await first.server.stop({ persist: true });

    const second = await startServer({ timings, store: new FileSnapshotStore(join(dir, 'snap.json')) });
    servers.push(second.server);
    const resumed = before.map((b, i) => new TestClient(second.url, `R${i}`));
    clients.push(...resumed);
    for (let i = 0; i < 4; i++) {
      const hello = await resumed[i].connect(before[i].token);
      expect(hello.resumed).toBe(true);
      expect(hello.roomId).toBe(before[i].view.roomId);
    }
    await waitFor(() => resumed.every((c) => c.view), 3000, 'estado restaurado');
    for (let i = 0; i < 4; i++) {
      expect(resumed[i].view!.myHand.map((h) => h.id)).toEqual(before[i].view.myHand.map((h) => h.id));
      expect(resumed[i].view!.mySeat).toBe(before[i].view.mySeat);
    }
  });
});
