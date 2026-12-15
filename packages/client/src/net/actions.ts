/**
 * Intenções do jogador enviadas ao servidor. Toda resposta negativa vira um aviso
 * amigável; o estado só muda quando o servidor envia a nova visão.
 */
import { EV, tablePath, type Avatar, type BotLevelId, type PlayerAction, type PrivateTableView } from '@truco/shared';
import { playSound } from '../audio/sound';
import { useGame } from '../store/useGame';
import { clearResultTimer, emitAck, ignoreRoom } from './connection';

const newActionId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function fail(message: string) {
  useGame.getState().toast(message, 'error');
}

export async function saveProfile(nickname: string, avatar: Avatar): Promise<boolean> {
  const p = await emitAck<{ nickname: string; avatar: Avatar }>(EV.setProfile, { nickname, avatar });
  if (!p.ok) {
    fail(p.message);
    return false;
  }
  useGame.getState().saveProfile(p.data ?? { nickname, avatar });
  return true;
}

export async function saveProfileAndQueue(nickname: string, avatar: Avatar): Promise<boolean> {
  if (!(await saveProfile(nickname, avatar))) return false;
  return joinQueue();
}

/** Partida contra robôs do nível escolhido: começa na hora, sem fila. */
export async function startBots(level: BotLevelId): Promise<boolean> {
  const store = useGame.getState();
  clearResultTimer();
  if (store.view) ignoreRoom(store.view.roomId);
  store.set({ screen: 'queue', queue: null, view: null, botLevel: level, matchFoundAt: Date.now() });
  const res = await emitAck(EV.botsStart, { mode: useGame.getState().mode, level });
  if (!res.ok) {
    fail(res.message);
    useGame.getState().set({ screen: 'home', matchFoundAt: null, botLevel: null });
    return false;
  }
  return true;
}

export async function joinQueue(): Promise<boolean> {
  const store = useGame.getState();
  clearResultTimer();
  if (store.view) ignoreRoom(store.view.roomId);
  store.set({ screen: 'queue', queue: null, matchFoundAt: null, view: null, botLevel: null });
  const q = await emitAck(EV.queueJoin, { mode: store.mode });
  if (!q.ok) {
    fail(q.message);
    useGame.getState().set({ screen: 'home' });
    return false;
  }
  return true;
}

export async function leaveQueue() {
  await emitAck(EV.queueLeave);
  useGame.getState().set({ screen: 'home', queue: null });
}

export async function sendAction(action: PlayerAction): Promise<boolean> {
  const res = await emitAck(EV.action, { actionId: newActionId(), action });
  if (!res.ok) {
    fail(res.message);
    return false;
  }
  return true;
}

export async function sendSignal(signalId: string) {
  const res = await emitAck(EV.signal, { signalId });
  if (!res.ok) fail(res.message);
  else {
    playSound('click');
    useGame.getState().toast('Sinal enviado ao parceiro 🤫', 'success', 1600);
  }
}

export async function sendChat(scope: 'public' | 'team', messageId: string) {
  const res = await emitAck(EV.chat, { scope, messageId });
  if (!res.ok) fail(res.message);
}

export async function leaveGame() {
  ignoreRoom(useGame.getState().view?.roomId ?? null);
  await emitAck(EV.leave);
  clearResultTimer();
  // Numa mesa privada, sair da partida devolve ao lobby da mesa.
  const table = useGame.getState().table;
  useGame.getState().set({ screen: table ? 'lobby' : 'home', view: null });
}

/* ------------------------------------------------------------------ */
/* Mesas privadas                                                       */
/* ------------------------------------------------------------------ */

/** Mantém a barra de endereço com o link da mesa (recarregar a página volta para ela). */
export function syncUrl(tableId: string | null) {
  const path = tableId ? tablePath(tableId) : '/';
  if (typeof history !== 'undefined' && location.pathname !== path) history.replaceState(null, '', path);
}

function enterLobby(table: PrivateTableView) {
  useGame.getState().set({ table, invite: null, screen: 'lobby', queue: null });
  syncUrl(table.id);
}

export async function createTable(): Promise<boolean> {
  const res = await emitAck<PrivateTableView>(EV.tableCreate, { mode: useGame.getState().mode });
  if (!res.ok) {
    fail(res.message);
    return false;
  }
  playSound('accept');
  enterLobby(res.data!);
  return true;
}

export async function joinTable(code: string): Promise<boolean> {
  const invite = useGame.getState().invite;
  if (!invite) return false;
  const res = await emitAck<PrivateTableView>(EV.tableJoin, { tableId: invite.tableId, code });
  if (!res.ok) {
    fail(res.message);
    return false;
  }
  playSound('accept');
  enterLobby(res.data!);
  return true;
}

export function dismissInvite() {
  useGame.getState().set({ invite: null });
  syncUrl(null);
}

export async function leaveTable() {
  const store = useGame.getState();
  if (store.view) ignoreRoom(store.view.roomId);
  clearResultTimer();
  await emitAck(EV.tableLeave);
  useGame.getState().set({ table: null, screen: 'home', view: null });
  syncUrl(null);
}

/** Da tela de resultado de volta ao lobby da mesa. */
export async function backToTable() {
  ignoreRoom(useGame.getState().view?.roomId ?? null);
  clearResultTimer();
  await emitAck(EV.leave);
  useGame.getState().set({ screen: 'lobby', view: null });
}

async function tableEmit(event: string, payload?: unknown): Promise<boolean> {
  const res = await emitAck(event, payload);
  if (!res.ok) fail(res.message);
  return res.ok;
}

export const tableSeat = (seat: number) => tableEmit(EV.tableSeat, { seat });
export const tableBot = (seat: number, level: BotLevelId | null) => tableEmit(EV.tableBot, { seat, level });
export const tableKick = (seat: number) => tableEmit(EV.tableKick, { seat });
export const tableShuffle = () => tableEmit(EV.tableShuffle);
export const tableNewCode = () => tableEmit(EV.tableNewCode);
export const tableStart = () => tableEmit(EV.tableStart);

export async function playAgain() {
  const view = useGame.getState().view;
  const bots = view?.players.filter((p) => p.bot) ?? [];
  // Partida contra robôs: revanche com o mesmo nível e modalidade.
  if (view && bots.length > 0 && bots.length === view.players.length - 1) {
    useGame.getState().set({ mode: view.mode });
    await startBots(bots[0].bot!);
    return;
  }
  ignoreRoom(view?.roomId ?? null);
  await emitAck(EV.leave);
  await joinQueue();
}
