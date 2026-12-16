import { afterEach, describe, expect, it } from 'vitest';
import { BOT_LEVEL_IDS, GAME_MODES, EV, type BotLevelId, type PlayerView } from '@truco/shared';
import { BotPlayer } from '../src/bots/BotPlayer';
import { HandSimulator } from '../src/bots/simulate';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import { projectView, type SeatPlayer } from '../src/rooms/projection';
import type { GameServer } from '../src/app';
import { rigged } from './helpers';
import { startServer, TestClient, waitFor } from './support';

const seededRand = (seed: number) => {
  const r = seededRng(seed);
  return () => r.int(1_000_000_000) / 1_000_000_000;
};

function seatsFor(levels: (BotLevelId | null)[]): SeatPlayer[] {
  return levels.map((l, i) => ({ playerId: `p${i}`, nickname: `P${i}`, avatar: '🤠', connected: true, bot: l }));
}

function viewOf(m: TrucoMatch, seat: number, players: SeatPlayer[]): PlayerView {
  return projectView(m, seat, { roomId: 'r', mode: GAME_MODES.find((m) => m.players === players.length)!.id, players, deadline: null, now: 0 });
}

/** Partida inteira só entre robôs, validando que toda ação escolhida é legal. */
function playBots(levels: BotLevelId[], seed: number): TrucoMatch {
  const m = TrucoMatch.create(seededRng(seed), { playerCount: levels.length });
  const rand = seededRand(seed * 7 + 1);
  const bots = levels.map((l, i) => new BotPlayer(i, l, rand));
  const players = seatsFor(levels);
  for (let guard = 0; guard < 5000 && m.state.phase !== 'finished'; guard++) {
    bots.forEach((b, i) => b.observe(viewOf(m, i, players)));
    if (m.state.phase === 'trickEnd' || m.state.phase === 'handEnd') {
      m.advance();
      continue;
    }
    const [seat] = m.awaitingSeats();
    const action = bots[seat].decide(viewOf(m, seat, players));
    expect(action, `robô ${levels[seat]} sem ação na fase ${m.state.phase}`).not.toBeNull();
    const res = m.apply(seat, action!);
    if (!res.ok) throw new Error(`${levels[seat]} fez ação ilegal ${JSON.stringify(action)}: ${res.message}`);
  }
  return m;
}

// Vira 5♦ → manilha 6: 6♣ (zap) > 6♥ > 6♠ > 6♦.
const NEUTRAL = [
  ['4e', '5e', '4c'],
  ['Ke', 'Qe', '5c'],
  ['Ac', 'Jc', '7c'],
  ['Kp', 'Qp', '5p'],
];

describe('Sinal do robô para o parceiro', () => {
  // Vira 5♦: as manilhas são os 6.
  const signalWith = (hand: string[]) => {
    const others = [['3e', '2e', '4e'], ['Ac', 'Jc', '7c'], ['Kp', 'Qp', '5p']];
    const m = rigged({ hands: [hand, ...others], vira: '5o', dealer: 3 });
    const view = viewOf(m, 0, seatsFor(['mestre', null, null, null]));
    return new BotPlayer(0, 'mestre', seededRand(5)).handSignal(view)?.id;
  };

  it.each([
    ['zap', '6p', 'piscar'],
    ['copas', '6c', 'sobrancelha'],
    ['espadas', '6e', 'bochecha'],
    ['pica-fumo', '6o', 'lingua'],
  ])('%s usa o gesto combinado', (_nome, card, signal) => {
    expect(signalWith(['4c', card, '5c'])).toBe(signal);
  });

  it('com duas manilhas avisa a maior; sem manilha não usa gesto de manilha', () => {
    expect(signalWith(['6o', '4c', '6c'])).toBe('sobrancelha');
    expect(['careta', 'sorriso', undefined]).toContain(signalWith(['4c', '5c', '4p']));
  });
});

describe('Simulação da mão', () => {
  it('três manilhas valem quase vitória certa; três cartas fracas, quase derrota', () => {
    const strong = rigged({ hands: [['6p', '6c', '6e'], ...NEUTRAL.slice(1)], vira: '5o', dealer: 3 });
    const weak = rigged({ hands: [['4e', '5e', '4c'], ['3p', '2p', '6p'], ['Ac', 'Jc', '7c'], ['3c', '2c', '6c']], vira: '5o', dealer: 3 });
    const players = seatsFor([null, 'bronze', null, 'bronze']);
    const rand = seededRand(1);
    expect(new HandSimulator(viewOf(strong, 0, players), new Set()).winRate(300, rand)).toBeGreaterThan(0.85);
    expect(new HandSimulator(viewOf(weak, 0, players), new Set()).winRate(300, rand)).toBeLessThan(0.4);
  });

  it('a simulação não usa cartas que o robô não pode ver', () => {
    const m = rigged({ hands: NEUTRAL, vira: '5o', dealer: 3 });
    const view = viewOf(m, 0, seatsFor([null, 'bronze', null, 'bronze']));
    // A visão do robô só tem a própria mão: as dos outros nunca aparecem.
    const json = JSON.stringify({ ...view, events: [] });
    for (const id of ['Ke', 'Ac', 'Kp']) expect(json).not.toContain(`"${id}"`);
  });
});

describe('Decisões dos robôs', () => {
  it('com mão fortíssima o robô desafiante pede truco; com mão péssima, corre do truco', () => {
    const players = seatsFor(['desafiante', 'desafiante', 'desafiante', 'desafiante']);
    const strong = rigged({ hands: [['6p', '6c', '6e'], ...NEUTRAL.slice(1)], vira: '5o', dealer: 3 });
    const bot = new BotPlayer(0, 'desafiante', seededRand(2));
    expect(bot.decide(viewOf(strong, 0, players))).toEqual({ type: 'truco' });

    const weak = rigged({ hands: [['3p', '2p', '6p'], ['4e', '5e', '4c'], ['3c', '2c', '6c'], ['Kp', 'Qp', '5p']], vira: '5o', dealer: 3 });
    weak.apply(0, { type: 'truco' });
    const responder = new BotPlayer(1, 'desafiante', seededRand(3));
    expect(responder.decide(viewOf(weak, 1, players))).toEqual({ type: 'respond', response: 'run' });
  });

  it('ganha a vaza com a menor carta suficiente e não desperdiça manilha à toa', () => {
    const m = rigged({ hands: [['4e', '5e', '4c'], ['5c', 'Qe', 'Ke'], ['7c', 'Jc', 'Ac'], ['Kp', '6p', '3p']], vira: '5o', dealer: 3 });
    const players = seatsFor(['desafiante', 'desafiante', 'desafiante', 'desafiante']);
    m.apply(0, { type: 'play', cardId: '4e' });
    m.apply(1, { type: 'play', cardId: '5c' });
    m.apply(2, { type: 'play', cardId: '7c' });
    // Último a jogar, perdendo para o 7: o K já ganha. Gastar o 3 ou o zap seria desperdício.
    const view = viewOf(m, 3, players);
    view.legal.truco = null; // aqui interessa só a escolha da carta
    const action = new BotPlayer(3, 'desafiante', seededRand(4)).decide(view);
    expect(action).toMatchObject({ type: 'play', cardId: 'Kp' });
  });

  it.each(BOT_LEVEL_IDS)('nível %s: partidas completas só com ações legais (2x2, 3x3 e 1x1)', (level) => {
    for (let seed = 1; seed <= 4; seed++) {
      expect(playBots([level, level, level, level], seed).state.phase).toBe('finished');
      expect(playBots([level, level, level, level, level, level], seed + 200).state.phase).toBe('finished');
      expect(playBots([level, level], seed + 100).state.phase).toBe('finished');
    }
  });

  it('níveis altos vencem níveis baixos com folga', () => {
    let wins = 0;
    const games = 40;
    for (let seed = 1; seed <= games; seed++) {
      // Alterna os lugares para não favorecer ninguém.
      const strongTeam = seed % 2;
      const levels: BotLevelId[] = [0, 1, 2, 3].map((s) => (s % 2 === strongTeam ? 'desafiante' : 'bronze'));
      const m = playBots(levels, 1000 + seed);
      if (m.state.winner === strongTeam) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(Math.ceil(games * 0.6));
  }, 60_000);
});

let servers: GameServer[] = [];
let clients: TestClient[] = [];
afterEach(async () => {
  for (const c of clients) c.socket?.disconnect();
  for (const s of servers) await s.stop({ persist: false });
  servers = [];
  clients = [];
});

/** Joga pelo humano: primeira carta, aceita pedidos e joga a mão de onze. */
async function humanMove(c: TestClient) {
  const v = c.view!;
  if (!v.awaiting.includes(v.mySeat) || v.phase === 'finished') return;
  if (v.legal.maoDeOnze) await c.act({ type: 'maoDeOnze', decision: 'play' });
  else if (v.legal.respond) await c.act({ type: 'respond', response: 'accept' });
  else if (v.legal.play) await c.act({ type: 'play', cardId: v.myHand[0].id });
}

describe('Partida contra robôs via WebSocket', () => {
  it.each([
    ['paulista-2v2', 4],
    ['paulista-3v3', 6],
    ['paulista-1v1', 2],
  ] as const)('%s: começa na hora, robôs identificados e partida vai até o fim', async (mode, size) => {
    const { server, url } = await startServer({ rateLimitMultiplier: 100 });
    servers.push(server);
    const c = new TestClient(url, 'Pedro');
    clients = [c];
    await c.connect();
    expect((await c.emit(EV.setProfile, { nickname: 'Pedro', avatar: '🦊' })).ok).toBe(true);
    const res = await c.emit(EV.botsStart, { mode, level: 'platina' });
    expect(res.ok).toBe(true);
    await waitFor(() => c.view, 3000, 'mesa com robôs');
    const v = c.view!;
    expect(v.players).toHaveLength(size);
    expect(v.players[v.mySeat].bot).toBeNull();
    expect(v.players.filter((p) => p.seat !== v.mySeat).every((p) => p.bot === 'platina')).toBe(true);
    expect(new Set(v.players.map((p) => p.nickname)).size).toBe(size);

    const start = Date.now();
    while (!c.view!.matchResult && Date.now() - start < 25_000) {
      await humanMove(c);
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(c.view!.matchResult).not.toBeNull();
    // Sinais só chegam de parceiros (no 1x1 não há parceiro).
    for (const s of c.signals) {
      expect(s.fromSeat).not.toBe(v.mySeat);
      expect(v.players[s.fromSeat].team).toBe(v.myTeam);
    }
    if (size === 2) expect(c.signals).toHaveLength(0);
  }, 30_000);

  it('rejeita nível inválido e exige perfil', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const c = new TestClient(url, 'Ana');
    clients = [c];
    await c.connect();
    expect((await c.emit(EV.botsStart, { mode: 'paulista-2v2', level: 'ouro' })).ok).toBe(false);
    await c.emit(EV.setProfile, { nickname: 'Ana', avatar: '🦊' });
    const bad = await c.emit(EV.botsStart, { mode: 'paulista-2v2', level: 'lendario' });
    expect(bad.ok).toBe(false);
  });

  it('robôs nunca entram na fila pública', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const c = new TestClient(url, 'Solo');
    clients = [c];
    await c.connect();
    await c.enter();
    await new Promise((r) => setTimeout(r, 150));
    expect(c.view).toBeNull();
    expect(c.queue?.waiting).toBe(1);
  });
});
