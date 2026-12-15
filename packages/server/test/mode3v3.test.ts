import { afterEach, describe, expect, it } from 'vitest';
import { EV, type PrivateTableView } from '@truco/shared';
import { HandSimulator } from '../src/bots/simulate';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import { teamOf } from '../src/engine/types';
import { projectView, type SeatPlayer } from '../src/rooms/projection';
import type { GameServer } from '../src/app';
import { sleep, startServer, TestClient, waitFor } from './support';

const SIX = [0, 1, 2, 3, 4, 5];
const players: SeatPlayer[] = SIX.map((i) => ({ playerId: `p${i}`, nickname: `P${i}`, avatar: '🤠', connected: true }));
const ctx = { roomId: 'r', mode: 'paulista-3v3' as const, players, deadline: null, now: 0 };

/** Uma ação simples e legal para o assento da vez. */
function step(m: TrucoMatch) {
  if (m.state.phase === 'trickEnd' || m.state.phase === 'handEnd') return void m.advance();
  const [seat] = m.awaitingSeats();
  const legal = m.legalActions(seat);
  if (legal.maoDeOnze) return void m.apply(seat, { type: 'maoDeOnze', decision: 'play' });
  const r = m.state.round;
  expect(m.apply(seat, { type: 'play', cardId: r.kind === 'maoDeFerro' ? 'x0' : r.hands[seat][0].id }).ok).toBe(true);
}

describe('Modo 3x3 — motor', () => {
  it('distribui 18 cartas diferentes, intercala os times e fecha a vaza com 6 cartas', () => {
    const m = TrucoMatch.create(seededRng(3), { playerCount: 6, firstDealer: 5 });
    const r = m.state.round;
    expect(new Set([...r.hands.flat().map((c) => c.id), r.vira.id]).size).toBe(19);
    expect(r.hands.every((h) => h.length === 3)).toBe(true);
    expect(SIX.map(teamOf)).toEqual([0, 1, 0, 1, 0, 1]);
    for (const seat of SIX) {
      expect(m.state.round.turn).toBe(seat);
      expect(m.state.phase).toBe('playing');
      step(m);
    }
    expect(m.state.phase).toBe('trickEnd');
    expect(m.state.round.tricks[0].plays).toHaveLength(6);
  });

  it('partidas completas terminam em 12 pontos', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = TrucoMatch.create(seededRng(seed), { playerCount: 6 });
      for (let g = 0; g < 5000 && m.state.phase !== 'finished'; g++) step(m);
      expect(m.state.phase).toBe('finished');
      expect(Math.max(...m.state.score)).toBe(12);
    }
  });

  it('qualquer um dos três adversários responde ao truco; quem pediu, não', () => {
    const m = TrucoMatch.create(seededRng(4), { playerCount: 6, firstDealer: 5 });
    expect(m.apply(0, { type: 'truco' }).ok).toBe(true);
    expect(m.awaitingSeats()).toEqual([1, 3, 5]);
    for (const seat of [0, 2, 4]) expect(m.apply(seat, { type: 'respond', response: 'accept' }).ok).toBe(false);
    expect(m.apply(5, { type: 'respond', response: 'accept' }).ok).toBe(true);
    expect(m.state.round.value).toBe(3);
    expect(m.state.round.turn).toBe(0);
  });

  it('mão de onze: o trio com 11 vê as cartas dos dois parceiros; os adversários, nenhuma', () => {
    const m = TrucoMatch.create(seededRng(9), { playerCount: 6, firstDealer: 5 });
    m.state.score = [11, 4];
    (m as unknown as { dealRound(d: number, n: number): void }).dealRound(5, 2);
    expect(m.awaitingSeats()).toEqual([0, 2, 4]);
    const { hands } = m.state.round;
    const view = projectView(m, 2, ctx);
    expect(view.partnerHands?.map((p) => [p.seat, p.cards.map((c) => c.id)])).toEqual([0, 4].map((s) => [s, hands[s].map((c) => c.id)]));
    for (const enemy of [1, 3, 5]) expect(projectView(m, enemy, ctx).partnerHands).toBeNull();
    // O robô usa as cartas dos parceiros na conta, sem quebrar.
    const p = new HandSimulator(view, new Set()).winRate(100, Math.random);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(1);
    m.apply(2, { type: 'maoDeOnze', decision: 'play' });
    expect(projectView(m, 2, ctx).partnerHands).toBeNull();
  });

  it('ninguém recebe cartas de outro jogador, nem dos parceiros', () => {
    const m = TrucoMatch.create(seededRng(5), { playerCount: 6 });
    for (const seat of SIX) {
      const json = JSON.stringify({ ...projectView(m, seat, ctx), events: [] });
      for (const other of SIX) if (other !== seat) for (const c of m.state.round.hands[other]) expect(json).not.toContain(`"${c.id}"`);
    }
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

describe('Modo 3x3 — multiplayer', () => {
  it('6 pessoas na fila formam dois trios; sinais e falas de time chegam só aos parceiros', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    clients = SIX.map((i) => new TestClient(url, `Jogador${i}`));
    for (const c of clients.slice(0, 5)) {
      await c.connect();
      await c.enter('🤠', 'paulista-3v3');
    }
    await waitFor(() => clients[0].queue?.waiting === 5, 2000, '5 na fila');
    expect(clients.slice(0, 5).every((c) => c.view === null)).toBe(true);
    await clients[5].connect();
    await clients[5].enter('🤠', 'paulista-3v3');
    await waitFor(() => clients.every((c) => c.view), 4000, 'mesa 3x3');
    expect(new Set(clients.map((c) => c.view!.roomId)).size).toBe(1);
    expect(clients.filter((c) => c.view!.myTeam === 0)).toHaveLength(3);

    const me = clients[0];
    const partners = clients.filter((c) => c !== me && c.view!.myTeam === me.view!.myTeam);
    const enemies = clients.filter((c) => c.view!.myTeam !== me.view!.myTeam);
    expect(partners).toHaveLength(2);
    expect((await me.emit(EV.signal, { signalId: 'piscar' })).ok).toBe(true);
    expect((await me.emit(EV.chat, { scope: 'team', messageId: 'boa' })).ok).toBe(true);
    await waitFor(() => partners.every((c) => c.signals.length === 1 && c.chats.length === 1), 2000, 'sinal e fala nos dois parceiros');
    await sleep(50);
    for (const c of enemies) {
      expect(c.signals).toHaveLength(0);
      expect(c.chats).toHaveLength(0);
    }

    // Uma vaza completa: seis cartas.
    for (let i = 0; i < 6; i++) {
      const c = await waitFor(() => clients.find((x) => x.view!.phase === 'playing' && x.view!.turn === x.view!.mySeat && x.view!.table.length === i), 2000, `vez ${i}`);
      expect((await c.act({ type: 'play', cardId: c.view!.myHand[0].id })).ok).toBe(true);
    }
    await waitFor(() => me.view!.tricks.length === 1, 2000, 'vaza concluída');
  });

  it('mesa privada 3x3: completa com robôs nas seis vagas e começa', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const [host, ana] = [new TestClient(url, 'Host'), new TestClient(url, 'Ana')];
    clients = [host, ana];
    for (const c of clients) {
      await c.connect();
      await c.profile();
    }
    const created = await host.emit<PrivateTableView>(EV.tableCreate, { mode: 'paulista-3v3' });
    const table = created.ok ? created.data! : null!;
    expect(table.seats).toHaveLength(6);
    expect((await ana.emit(EV.tableJoin, { tableId: table.id, code: table.code })).ok).toBe(true);
    for (const seat of [2, 3, 4, 5]) expect((await host.emit(EV.tableBot, { seat, level: 'ouro' })).ok).toBe(true);
    expect(await host.emit(EV.tableBot, { seat: 6, level: 'ouro' })).toMatchObject({ ok: false });
    expect((await host.emit(EV.tableStart)).ok).toBe(true);
    await waitFor(() => host.view && ana.view, 3000, 'partida 3x3');
    expect(host.view!.players.filter((p) => p.bot)).toHaveLength(4);
    expect(host.view!.players.filter((p) => p.team === 0)).toHaveLength(3);
  });
});
