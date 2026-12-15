import { afterEach, describe, expect, it } from 'vitest';
import { EV, type PlayerView } from '@truco/shared';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import { projectView } from '../src/rooms/projection';
import type { GameServer } from '../src/app';
import { startServer, TestClient, waitFor } from './support';

/** Joga uma partida 1x1 inteira escolhendo sempre a primeira carta. */
function playOut(m: TrucoMatch) {
  for (let guard = 0; guard < 2000 && m.state.phase !== 'finished'; guard++) {
    const phase = m.state.phase;
    if (phase === 'trickEnd' || phase === 'handEnd') {
      m.advance();
      continue;
    }
    const [seat] = m.awaitingSeats();
    const legal = m.legalActions(seat);
    if (legal.maoDeOnze) m.apply(seat, { type: 'maoDeOnze', decision: 'play' });
    else if (legal.respond) m.apply(seat, { type: 'respond', response: 'accept' });
    else {
      const r = m.state.round;
      const id = r.kind === 'maoDeFerro' ? 'x0' : r.hands[seat][0].id;
      expect(m.apply(seat, { type: 'play', cardId: id }).ok).toBe(true);
    }
  }
}

describe('Modo 1x1 — motor', () => {
  it('distribui 3 cartas para cada um dos 2 jogadores e alterna a vez', () => {
    const m = TrucoMatch.create(seededRng(3), { playerCount: 2, firstDealer: 0 });
    const r = m.state.round;
    expect(r.hands).toHaveLength(2);
    expect(r.hands.every((h) => h.length === 3)).toBe(true);
    expect(r.mao).toBe(1);
    m.apply(1, { type: 'play', cardId: r.hands[1][0].id });
    expect(m.state.round.turn).toBe(0);
    m.apply(0, { type: 'play', cardId: r.hands[0][0].id });
    expect(m.state.phase).toBe('trickEnd');
    expect(m.state.round.tricks[0].plays).toHaveLength(2);
  });

  it('partidas completas terminam em 12 pontos com placar válido', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = TrucoMatch.create(seededRng(seed), { playerCount: 2 });
      playOut(m);
      expect(m.state.phase).toBe('finished');
      expect(Math.max(...m.state.score)).toBe(12);
    }
  });

  it('mão de onze: só o jogador com 11 decide e não há cartas de parceiro na visão', () => {
    const m = TrucoMatch.create(seededRng(9), { playerCount: 2, firstDealer: 0 });
    m.state.score = [11, 4];
    (m as unknown as { dealRound(d: number, n: number): void }).dealRound(0, 2);
    expect(m.state.phase).toBe('maoDeOnzeDecision');
    expect(m.awaitingSeats()).toEqual([0]);
    const v = projectView(m, 0, { roomId: 'r', mode: 'paulista-1v1', players: [], deadline: null, now: 0 });
    expect(v.partnerHands).toBeNull();
    expect(v.legal.maoDeOnze).toBe(true);
  });

  it('o adversário nunca recebe as cartas do outro', () => {
    const m = TrucoMatch.create(seededRng(5), { playerCount: 2 });
    const mine = m.state.round.hands[0].map((c) => c.id);
    const v = projectView(m, 1, { roomId: 'r', mode: 'paulista-1v1', players: [], deadline: null, now: 0 });
    const json = JSON.stringify({ ...v, events: [] });
    for (const id of mine) expect(json).not.toContain(`"${id}"`);
  });
});

let servers: GameServer[] = [];
let clients: TestClient[] = [];
afterEach(async () => {
  for (const c of clients) c.socket?.disconnect();
  for (const s of servers) await s.stop({ persist: false });
  servers = [];
  clients = [];
});

describe('Modo 1x1 — multiplayer', () => {
  it('2 jogadores na fila 1x1 formam uma mesa; a fila 2x2 fica separada', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const lone = new TestClient(url, 'Solitario');
    await lone.connect();
    await lone.enter('🤠', 'paulista-2v2');
    clients = [new TestClient(url, 'Ana'), new TestClient(url, 'Beto'), lone];
    await clients[0].connect();
    await clients[0].enter('🦊', 'paulista-1v1');
    await clients[1].connect();
    await clients[1].enter('🐸', 'paulista-1v1');
    await waitFor(() => clients[0].view && clients[1].view, 4000, 'mesa 1x1');
    const [a, b] = clients;
    expect(a.view!.roomId).toBe(b.view!.roomId);
    expect(a.view!.mode).toBe('paulista-1v1');
    expect(a.view!.players).toHaveLength(2);
    expect(a.view!.myTeam).not.toBe(b.view!.myTeam);
    expect(lone.view).toBeNull();
    expect(lone.queue?.waiting).toBe(1);
  });

  it('sinais e falas de dupla são recusados; falas públicas funcionam; a mão anda', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    clients = [new TestClient(url, 'Ana'), new TestClient(url, 'Beto')];
    for (const c of clients) {
      await c.connect();
      await c.enter('🦊', 'paulista-1v1');
    }
    await waitFor(() => clients.every((c) => c.view), 4000, 'mesa 1x1');
    const [a, b] = clients;
    expect((await a.emit(EV.signal, { signalId: 'piscar' })).ok).toBe(false);
    expect((await a.emit(EV.chat, { scope: 'team', messageId: 'boa' })).ok).toBe(false);
    const pub = await a.emit(EV.chat, { scope: 'public', messageId: 'boajogada' });
    expect(pub.ok).toBe(true);
    await waitFor(() => b.chats.length > 0, 2000, 'fala pública');

    // Joga uma vaza: o primeiro da vez joga, depois o outro.
    const first = clients.find((c) => c.view!.turn === c.view!.mySeat)!;
    const second = first === a ? b : a;
    const v0: PlayerView = first.view!;
    expect((await first.act({ type: 'play', cardId: v0.myHand[0].id })).ok).toBe(true);
    await waitFor(() => second.view!.turn === second.view!.mySeat, 2000, 'vez do segundo');
    expect((await second.act({ type: 'play', cardId: second.view!.myHand[0].id })).ok).toBe(true);
    await waitFor(() => a.view!.tricks.length === 1, 2000, 'vaza concluída');
  });
});
