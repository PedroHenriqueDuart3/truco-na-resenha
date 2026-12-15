import { afterEach, describe, expect, it } from 'vitest';
import { EV, type PrivateTableView, type TablePeek } from '@truco/shared';
import { seededRng } from '../src/engine/rng';
import { generateTableCode, isWeakCode } from '../src/tables/tableCode';
import { LOCK_MS, MAX_FAILED_ATTEMPTS, PrivateTableManager } from '../src/tables/PrivateTableManager';
import type { GameServer } from '../src/app';
import { startServer, TestClient, waitFor } from './support';

describe('Senha da mesa', () => {
  it.each(['000000', '111111', '999999', '123456', '654321', '234567', '890123', '135791', '121212', '112211', '100100', '123123', '123321', '105557', '912345', '076543'])(
    '%s é considerada fraca',
    (code) => expect(isWeakCode(code)).toBe(true),
  );

  it.each(['482913', '730158', '159260', '604827', '917305'])('%s é aceita', (code) => expect(isWeakCode(code)).toBe(false));

  it('gera senhas de 6 dígitos, nunca fracas, bem distribuídas', () => {
    const rng = seededRng(42);
    const codes = Array.from({ length: 5000 }, () => generateTableCode(rng));
    expect(codes.every((c) => /^\d{6}$/.test(c) && !isWeakCode(c))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(4950);
    // Cada dígito aparece perto de 10% das vezes (sem viés).
    const counts = new Array(10).fill(0);
    for (const c of codes) for (const ch of c) counts[Number(ch)]++;
    for (const n of counts) expect(n / (codes.length * 6)).toBeGreaterThan(0.085);
    for (const n of counts) expect(n / (codes.length * 6)).toBeLessThan(0.115);
  });
});

describe('PrivateTableManager', () => {
  const host = { playerId: 'h', nickname: 'Host', avatar: '🤠' as const };
  const ana = { playerId: 'a', nickname: 'Ana', avatar: '🦊' as const };
  const beto = { playerId: 'b', nickname: 'Beto', avatar: '🐸' as const };
  const caio = { playerId: 'c', nickname: 'Caio', avatar: '👑' as const };
  const dani = { playerId: 'd', nickname: 'Dani', avatar: '🔥' as const };

  it('entra com a senha certa; senha errada é recusada e muitas erradas bloqueiam até gerar nova senha', () => {
    let now = 1_000;
    const tm = new PrivateTableManager(seededRng(1), () => now);
    const t = tm.create(host, 'paulista-2v2');
    const wrong = t.code === '482913' ? '730158' : '482913';
    expect(tm.join(t, ana, wrong)).toMatchObject({ ok: false, code: 'WRONG_CODE' });
    for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) tm.join(t, ana, wrong);
    expect(tm.join(t, ana, t.code)).toMatchObject({ ok: false, code: 'TABLE_LOCKED' });
    now += LOCK_MS + 1;
    expect(tm.join(t, ana, t.code)).toMatchObject({ ok: true, seat: 1 });
    // Quem já está na mesa volta sem senha.
    expect(tm.join(t, ana, '000000')).toMatchObject({ ok: true, seat: 1 });
    // Nova senha: a antiga deixa de valer.
    const old = t.code;
    expect(tm.newCode(t, 'h').ok).toBe(true);
    expect(t.code).not.toBe(old);
    expect(tm.join(t, beto, old)).toMatchObject({ ok: false, code: 'WRONG_CODE' });
  });

  it('mesa cheia, troca de lugar, robôs, remoção e permissões do anfitrião', () => {
    const tm = new PrivateTableManager(seededRng(2));
    const t = tm.create(host, 'paulista-2v2');
    tm.join(t, ana, t.code);
    tm.join(t, beto, t.code);
    expect(tm.setBot(t, 'a', 3, 'ouro')).toMatchObject({ ok: false, code: 'NOT_HOST' });
    expect(tm.setBot(t, 'h', 3, 'mestre').ok).toBe(true);
    expect(t.seats[3]?.bot).toBe('mestre');
    expect(tm.setBot(t, 'h', 3, 'elite').ok).toBe(true);
    expect(t.seats[3]?.bot).toBe('elite');
    expect(tm.setBot(t, 'h', 1, 'ouro')).toMatchObject({ ok: false, code: 'SEAT_TAKEN' });
    expect(tm.join(t, caio, t.code)).toMatchObject({ ok: false, code: 'TABLE_FULL' });
    expect(tm.checkStart(t, 'h', () => true).ok).toBe(true);
    expect(tm.checkStart(t, 'a', () => true)).toMatchObject({ ok: false, code: 'NOT_HOST' });
    expect(tm.checkStart(t, 'h', (id) => id !== 'b')).toMatchObject({ ok: false, code: 'TABLE_NOT_READY' });

    expect(tm.setBot(t, 'h', 3, null).ok).toBe(true);
    expect(tm.moveSeat(t, 'a', 3).ok).toBe(true);
    expect(t.seats[1]).toBeNull();
    expect(tm.moveSeat(t, 'b', 3)).toMatchObject({ ok: false, code: 'SEAT_TAKEN' });
    expect(tm.kick(t, 'a', 2)).toMatchObject({ ok: false, code: 'NOT_HOST' });
    expect(tm.kick(t, 'h', 2)).toMatchObject({ ok: true, playerId: 'b' });
    expect(tm.checkStart(t, 'h', () => true)).toMatchObject({ ok: false, code: 'TABLE_NOT_READY' });

    tm.join(t, caio, t.code);
    tm.join(t, dani, t.code);
    expect(tm.shuffleSeats(t, 'h').ok).toBe(true);
    expect(t.seats.filter(Boolean)).toHaveLength(4);
  });

  it('anfitrião que sai passa a mesa adiante; sem pessoas a mesa fecha', () => {
    const tm = new PrivateTableManager(seededRng(3));
    const t = tm.create(host, 'paulista-1v1');
    tm.join(t, ana, t.code);
    expect(tm.leave(t, 'h').closed).toBe(false);
    expect(t.hostId).toBe('a');
    expect(tm.leave(t, 'a').closed).toBe(true);
    expect(tm.get(t.id)).toBeUndefined();
  });

  it('a espiada pública não revela a senha', () => {
    const tm = new PrivateTableManager(seededRng(4));
    const t = tm.create(host, 'paulista-2v2');
    expect(JSON.stringify(tm.peek(t))).not.toContain(t.code);
  });

  it('snapshot/restauração preserva a mesa e volta ao lobby se a partida sumiu', () => {
    const tm = new PrivateTableManager(seededRng(5));
    const t = tm.create(host, 'paulista-2v2');
    tm.markPlaying(t, 'sala-x');
    const copy = new PrivateTableManager(seededRng(6));
    copy.restore(tm.snapshot(), () => false);
    const r = copy.get(t.id)!;
    expect(r.code).toBe(t.code);
    expect(r.status).toBe('lobby');
    expect(r.roomId).toBeNull();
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

async function people(url: string, names: string[]) {
  const list = names.map((n) => new TestClient(url, n));
  for (const c of list) {
    await c.connect();
    await c.profile();
  }
  clients.push(...list);
  return list;
}

describe('Mesa privada via WebSocket', () => {
  it('convite por link + senha, robô no lugar vago, partida começa só para quem está na mesa', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const [host, ana, beto, intruso] = await people(url, ['Host', 'Ana', 'Beto', 'Intruso']);

    const created = await host.emit<PrivateTableView>(EV.tableCreate, { mode: 'paulista-2v2' });
    expect(created.ok).toBe(true);
    const table = created.ok ? created.data! : null!;
    expect(table.code).toMatch(/^\d{6}$/);
    expect(table.id.length).toBeGreaterThanOrEqual(10);

    // Quem só tem o link vê o básico, nunca a senha.
    const peek = await intruso.emit<TablePeek>(EV.tablePeek, { tableId: table.id });
    expect(peek.ok && peek.data!.hostNickname).toBe('Host');
    expect(JSON.stringify(peek)).not.toContain(table.code);

    const wrong = table.code === '482913' ? '730158' : '482913';
    expect(await intruso.emit(EV.tableJoin, { tableId: table.id, code: wrong })).toMatchObject({ ok: false, code: 'WRONG_CODE' });
    expect(await intruso.emit(EV.tableJoin, { tableId: table.id, code: '12' })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' });
    expect(intruso.table).toBeNull();

    expect((await ana.emit(EV.tableJoin, { tableId: table.id, code: table.code })).ok).toBe(true);
    expect((await beto.emit(EV.tableJoin, { tableId: table.id, code: table.code })).ok).toBe(true);
    await waitFor(() => host.table?.seats.filter((s) => s.kind === 'human').length === 3, 2000, 'lobby com 3');

    // Só o anfitrião mexe em robôs e começa.
    expect(await ana.emit(EV.tableBot, { seat: 3, level: 'ouro' })).toMatchObject({ ok: false, code: 'NOT_HOST' });
    expect(await host.emit(EV.tableStart)).toMatchObject({ ok: false, code: 'TABLE_NOT_READY' });
    expect((await host.emit(EV.tableBot, { seat: 3, level: 'diamante' })).ok).toBe(true);
    await waitFor(() => ana.table?.seats[3].kind === 'bot', 2000, 'robô no lobby');
    expect(await ana.emit(EV.tableStart)).toMatchObject({ ok: false, code: 'NOT_HOST' });

    expect((await host.emit(EV.tableStart)).ok).toBe(true);
    await waitFor(() => host.view && ana.view && beto.view, 3000, 'partida começar');
    expect(new Set([host.view!.roomId, ana.view!.roomId, beto.view!.roomId]).size).toBe(1);
    expect(intruso.view).toBeNull();
    // Lugares escolhidos no lobby são respeitados.
    expect(host.view!.mySeat).toBe(0);
    expect(ana.view!.mySeat).toBe(1);
    expect(beto.view!.mySeat).toBe(2);
    expect(host.view!.players[3].bot).toBe('diamante');
    await waitFor(() => host.table?.status === 'playing', 2000, 'mesa em jogo');
    expect(await intruso.emit(EV.tableJoin, { tableId: table.id, code: table.code })).toMatchObject({ ok: false, code: 'TABLE_BUSY' });

    // Alguém sai no meio: W.O., e a mesa volta para o lobby com todos.
    await beto.emit(EV.leave);
    await waitFor(() => host.view?.matchResult, 3000, 'fim por abandono');
    await waitFor(() => host.table?.status === 'lobby', 3000, 'mesa voltar ao lobby');
    expect(host.table!.seats.filter((s) => s.kind !== 'empty')).toHaveLength(4);
  });

  it('anfitrião remove alguém e gera nova senha', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const [host, ana] = await people(url, ['Host', 'Ana']);
    const created = await host.emit<PrivateTableView>(EV.tableCreate, { mode: 'paulista-1v1' });
    const table = created.ok ? created.data! : null!;
    await ana.emit(EV.tableJoin, { tableId: table.id, code: table.code });
    expect((await host.emit(EV.tableKick, { seat: 1 })).ok).toBe(true);
    await waitFor(() => ana.tableClosed.length > 0, 2000, 'aviso de remoção');
    expect(ana.tableClosed[0]).toMatchObject({ tableId: table.id, reason: 'kicked' });

    expect((await host.emit(EV.tableNewCode)).ok).toBe(true);
    await waitFor(() => host.table && host.table.code !== table.code, 2000, 'nova senha');
    expect(await ana.emit(EV.tableJoin, { tableId: table.id, code: table.code })).toMatchObject({ ok: false, code: 'WRONG_CODE' });
    expect((await ana.emit(EV.tableJoin, { tableId: table.id, code: host.table!.code })).ok).toBe(true);
  });

  it('limita tentativas de senha por IP', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const [host, chute] = await people(url, ['Host', 'Chute']);
    const created = await host.emit<PrivateTableView>(EV.tableCreate, { mode: 'paulista-2v2' });
    const table = created.ok ? created.data! : null!;
    const codes: string[] = [];
    for (let n = 100000; codes.length < 8; n += 7919) if (String(n) !== table.code) codes.push(String(n));
    const results = [];
    for (const code of codes) results.push(await chute.emit(EV.tableJoin, { tableId: table.id, code }));
    expect(results.some((r) => !r.ok && r.code === 'RATE_LIMITED')).toBe(true);
  });

  it('quem reconecta volta para o lobby da mesa', async () => {
    const { server, url } = await startServer();
    servers.push(server);
    const [host] = await people(url, ['Host']);
    await host.emit(EV.tableCreate, { mode: 'paulista-2v2' });
    await waitFor(() => host.table, 2000, 'lobby');
    const id = host.table!.id;
    host.disconnect();
    host.table = null;
    const hello = await host.connect();
    expect(hello.tableId).toBe(id);
    await waitFor(() => host.table?.id === id, 2000, 'lobby após reconectar');
  });
});
