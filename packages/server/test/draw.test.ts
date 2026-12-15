import { afterEach, describe, expect, it } from 'vitest';
import { EV, GAME_MODES, type PrivateTableView } from '@truco/shared';
import type { GameServer } from '../src/app';
import { teamOf } from '../src/engine/types';
import type { SeatPlayer } from '../src/rooms/projection';
import { sleep, startServer, TestClient, waitFor } from './support';

let server: GameServer;
let clients: TestClient[] = [];
afterEach(async () => {
  for (const c of clients) c.socket?.disconnect();
  clients = [];
  await server.stop({ persist: false });
});

const player = (i: number): SeatPlayer => ({ playerId: `p${i}`, nickname: `P${i}`, avatar: '🤠', connected: true, bot: null });

describe('Sorteio dos times', () => {
  it.each(GAME_MODES.filter((m) => m.players > 2).map((m) => [m.id, m.players] as const))('%s: todas as divisões saem com a mesma frequência', async (mode, n) => {
    ({ server } = await startServer());
    const players = Array.from({ length: n }, (_, i) => player(i));
    const seen = new Map<string, number>();
    const draws = 3000;
    for (let i = 0; i < draws; i++) {
      const room = server.rooms.createDrawn(mode, players);
      const mine = teamOf(room.seatOf('p0'));
      const team = room.seats.filter((_, seat) => teamOf(seat) === mine).map((s) => s.playerId).sort().join(',');
      expect(team.split(',')).toHaveLength(n / 2);
      seen.set(team, (seen.get(team) ?? 0) + 1);
    }
    // 2x2: 3 parcerias possíveis para p0. 3x3: 10 trios possíveis.
    const splits = n === 4 ? 3 : 10;
    expect(seen.size).toBe(splits);
    for (const count of seen.values()) {
      expect(count / draws).toBeGreaterThan((1 / splits) * 0.75);
      expect(count / draws).toBeLessThan((1 / splits) * 1.25);
    }
  });

  it('não existe comando para escolher lugar ou sortear de novo, nem no lobby nem na partida', async () => {
    let url: string;
    ({ server, url } = await startServer());
    const [host, ana] = [new TestClient(url, 'Host'), new TestClient(url, 'Ana')];
    clients = [host, ana];
    for (const c of clients) {
      await c.connect();
      await c.profile();
    }
    const created = await host.emit<PrivateTableView>(EV.tableCreate, { mode: 'paulista-2v2' });
    const table = created.ok ? created.data! : null!;
    await ana.emit(EV.tableJoin, { tableId: table.id, code: table.code });
    await waitFor(() => host.table?.seats.filter((s) => s.kind === 'human').length === 2, 2000, 'lobby com 2');
    // O lobby não fala em time: ninguém sabe com quem vai cair.
    expect(JSON.stringify(host.table)).not.toContain('"team"');

    const tamper = async () => {
      for (const c of clients) {
        c.socket.emit('table:seat', { seat: 3 });
        c.socket.emit('table:shuffle');
      }
      await sleep(60);
    };
    const before = host.table!.seats.map((s) => s.playerId);
    await tamper();
    expect(host.table!.seats.map((s) => s.playerId)).toEqual(before);

    for (const seat of [2, 3]) await host.emit(EV.tableBot, { seat, level: 'bronze' });
    expect((await host.emit(EV.tableStart)).ok).toBe(true);
    await waitFor(() => host.view && ana.view, 3000, 'partida');
    const seated = host.view!.players.map((p) => p.playerId);
    await tamper();
    expect(host.view!.players.map((p) => p.playerId)).toEqual(seated);
  });
});
