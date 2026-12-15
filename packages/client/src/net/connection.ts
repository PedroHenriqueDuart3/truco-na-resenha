/**
 * Conexão WebSocket (Socket.IO) com o servidor: sessão temporária, reconexão
 * automática e tradução dos eventos do servidor para o estado do cliente.
 */
import { io, type Socket } from 'socket.io-client';
import {
  EV,
  getQuickMessage,
  getSignal,
  type Ack,
  type ChatMessage,
  type GameEvent,
  type HelloResponse,
  type MatchFound,
  type PlayerView,
  type QueueStatus,
  type PrivateTableView,
  type ServerStats,
  type Signal,
  type TableClosed,
  type TablePeek,
} from '@truco/shared';
import { playSound, setSoundEnabled } from '../audio/sound';
import { vibrate } from '../lib/haptics';
import { useGame } from '../store/useGame';

const TAB_KEY = 'truco.tab.token';
const DEVICE_KEY = 'truco.device.token';

const url = (import.meta.env.VITE_SERVER_URL as string | undefined) || undefined;

export const socket: Socket = io(url ?? '/', {
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelay: 400,
  reconnectionDelayMax: 4000,
  timeout: 8000,
});

export async function emitAck<T = unknown>(event: string, payload?: unknown, timeout = 6000): Promise<Ack<T>> {
  if (!socket.connected) return { ok: false, code: 'INTERNAL', message: 'Sem conexão com o servidor.' };
  try {
    return (await socket.timeout(timeout).emitWithAck(event, payload)) as Ack<T>;
  } catch {
    return { ok: false, code: 'INTERNAL', message: 'O servidor não respondeu. Tente de novo.' };
  }
}

function storedToken(): { token?: string; resume?: 'tab' | 'stored' } {
  try {
    const tab = sessionStorage.getItem(TAB_KEY);
    if (tab) return { token: tab, resume: 'tab' };
    const device = localStorage.getItem(DEVICE_KEY);
    if (device) return { token: device, resume: 'stored' };
  } catch {
    /* modo privado sem storage */
  }
  return {};
}

function saveToken(token: string) {
  try {
    sessionStorage.setItem(TAB_KEY, token);
    localStorage.setItem(DEVICE_KEY, token);
  } catch {
    /* ignora */
  }
}

let lastSeq = 0;
let resultTimer: ReturnType<typeof setTimeout> | null = null;

async function hello() {
  const res = await emitAck<HelloResponse>(EV.hello, storedToken());
  const store = useGame.getState();
  if (!res.ok || !res.data) {
    store.toast(res.ok ? 'Falha ao iniciar sessão.' : res.message, 'error');
    return;
  }
  const data = res.data;
  saveToken(data.token);
  store.set({ playerId: data.playerId, conn: 'online' });

  // Servidor não conhece nosso perfil (ex.: reinício sem snapshot): reenvia o salvo.
  const { profile } = store;
  if (!data.profile && profile.nickname) await emitAck(EV.setProfile, profile);

  // Convite pelo link: busca as informações públicas da mesa (sem a senha).
  const invite = useGame.getState().invite;
  if (invite && !data.roomId && data.tableId !== invite.tableId) {
    const peek = await emitAck<TablePeek>(EV.tablePeek, { tableId: invite.tableId });
    useGame.getState().set({ invite: { ...invite, peek: peek.ok ? peek.data! : null, error: peek.ok ? null : peek.message } });
  }
  if (!data.tableId && useGame.getState().table) useGame.getState().set({ table: null, ...(useGame.getState().screen === 'lobby' ? { screen: 'home' as const } : {}) });

  const screen = useGame.getState().screen;
  if (data.roomId) {
    if (screen !== 'game' && screen !== 'result') useGame.getState().set({ screen: 'game' });
  } else if (screen === 'game') {
    useGame.getState().set({ screen: 'home', view: null });
    store.toast('A partida não está mais disponível.', 'info');
  } else if (screen === 'queue') {
    // Estava na fila quando a conexão caiu: volta para a fila.
    const r = await emitAck(EV.queueJoin, { mode: useGame.getState().mode });
    if (!r.ok) useGame.getState().set({ screen: 'home' });
  }
}

function handleEvents(view: PlayerView, firstView: boolean) {
  const fresh = view.events.filter((e) => e.seq > lastSeq);
  lastSeq = Math.max(lastSeq, ...view.events.map((e) => e.seq));
  if (firstView) {
    // Ao entrar/reconectar, só toca a distribuição se a mão acabou de começar.
    if (fresh.some((e) => e.type === 'handStart') && view.table.length === 0 && view.tricks.length === 0) dealSounds();
    return;
  }
  for (const e of fresh) onGameEvent(e, view);
}

function dealSounds() {
  for (let i = 0; i < 6; i++) playSound('deal', i * 70);
}

function onGameEvent(e: GameEvent, view: PlayerView) {
  const store = useGame.getState();
  const vib = store.settings.vibration;
  switch (e.type) {
    case 'handStart':
      dealSounds();
      if (e.kind === 'maoDeFerro') store.toast('MÃO DE FERRO! Todos jogam às cegas.', 'info', 3500);
      break;
    case 'cardPlayed':
      playSound('play');
      break;
    case 'betCalled': {
      playSound('truco');
      if (vib) vibrate([60, 40, 90]);
      const names: Record<number, string> = { 3: 'TRUCO!', 6: 'SEIS!', 9: 'NOVE!', 12: 'DOZE!' };
      store.addBubble({ seat: e.seat, kind: 'system', text: names[e.value] ?? 'TRUCO!', tone: 'hype' }, 2200);
      break;
    }
    case 'betAccepted':
      playSound('accept');
      store.addBubble({ seat: e.seat, kind: 'system', text: 'Aceito!' }, 1800);
      break;
    case 'betRun':
      playSound('run');
      store.addBubble({ seat: e.seat, kind: 'system', text: 'Corri!' }, 1800);
      break;
    case 'onzeDecision':
      store.addBubble({ seat: e.seat, kind: 'system', text: e.decision === 'play' ? 'Vamos jogar!' : 'Corremos!' }, 1800);
      break;
    case 'trickEnd':
      playSound('trick', 120);
      break;
    case 'handEnd':
      break;
    case 'matchEnd': {
      const won = e.winnerTeam === view.myTeam;
      playSound(won ? 'win' : 'lose', 300);
      if (vib) vibrate(won ? [80, 60, 80, 60, 200] : [200]);
      break;
    }
    case 'autoPlay':
      if (e.seat === view.mySeat) store.toast('O tempo acabou — jogamos por você.', 'info');
      break;
  }
}

let ignoredRoom: string | null = null;
/** Após sair de uma mesa, ignora estados atrasados dela. */
export function ignoreRoom(roomId: string | null) {
  ignoredRoom = roomId;
}

function onState(view: PlayerView) {
  const store = useGame.getState();
  if (view.roomId === ignoredRoom) return;
  const prev = store.view;
  if (prev && prev.roomId === view.roomId && view.version < prev.version) return; // fora de ordem
  const firstView = !prev || prev.roomId !== view.roomId;
  if (firstView) lastSeq = 0;
  handleEvents(view, firstView);

  // Aviso de "sua vez".
  const myTurnNow = view.awaiting.includes(view.mySeat) && view.phase !== 'trickEnd';
  const myTurnBefore = prev ? prev.awaiting.includes(prev.mySeat) : false;
  if (myTurnNow && !myTurnBefore && !firstView) {
    playSound('turn', 250);
    if (store.settings.vibration) vibrate(35);
  }

  const patch: Partial<ReturnType<typeof useGame.getState>> = {
    view,
    clockOffset: view.serverTime - Date.now(),
    queue: null,
  };
  // Partida começou (ou reconexão): vai para a mesa a partir do início ou do lobby da mesa privada.
  if (store.screen === 'home' || store.screen === 'lobby') patch.screen = 'game';
  store.set(patch);
  if (store.screen === 'queue') {
    // Deixa a animação de "Partida encontrada!" aparecer antes de ir para a mesa.
    const since = Date.now() - (store.matchFoundAt ?? 0);
    setTimeout(() => {
      if (useGame.getState().screen === 'queue' && useGame.getState().view) useGame.getState().set({ screen: 'game' });
    }, Math.max(0, 1400 - since));
  }

  if (view.matchResult && useGame.getState().screen === 'game' && !resultTimer) {
    resultTimer = setTimeout(() => {
      resultTimer = null;
      if (useGame.getState().screen === 'game' && useGame.getState().view?.matchResult) useGame.getState().set({ screen: 'result' });
    }, view.matchResult.reason === 'abandon' ? 800 : 2600);
  }
}

let started = false;

export function startConnection() {
  if (started) return;
  started = true;
  setSoundEnabled(useGame.getState().settings.sound);

  socket.on('connect', () => {
    useGame.getState().set({ conn: 'online' });
    void hello();
  });
  socket.on('disconnect', () => useGame.getState().set({ conn: 'offline' }));
  socket.io.on('reconnect_attempt', () => useGame.getState().set({ conn: 'connecting' }));

  socket.on(EV.state, onState);
  socket.on(EV.queueStatus, (q: QueueStatus) => useGame.getState().set({ queue: q }));
  socket.on(EV.matchFound, (_m: MatchFound) => {
    playSound('accept');
    if (useGame.getState().settings.vibration) vibrate([40, 30, 40]);
    useGame.getState().set({ matchFoundAt: Date.now() });
  });
  socket.on(EV.stats, (s: ServerStats) => useGame.getState().set({ stats: s }));
  socket.on(EV.signal, (s: Signal) => {
    const def = getSignal(s.signalId);
    if (!def) return;
    playSound('signal');
    if (useGame.getState().settings.vibration) vibrate(25);
    useGame.getState().addBubble({ seat: s.fromSeat, kind: 'signal', text: def.meaning, emoji: def.emoji, animation: def.animation }, 3400);
  });
  socket.on(EV.chat, (m: ChatMessage) => {
    const def = getQuickMessage(m.scope, m.messageId);
    if (!def) return;
    playSound('pop');
    useGame.getState().addBubble({ seat: m.fromSeat, kind: m.scope, text: def.text, tone: def.tone });
  });
  socket.on(EV.gameClosed, () => {
    const s = useGame.getState();
    if (s.screen === 'game') {
      s.set({ screen: s.table ? 'lobby' : 'home', view: null });
      s.toast('A partida foi encerrada.', 'info');
    } else if (s.screen !== 'result') s.set({ view: null });
  });
  socket.on(EV.tableState, (t: PrivateTableView) => {
    const s = useGame.getState();
    const patch: Partial<ReturnType<typeof useGame.getState>> = { table: t };
    if (s.invite?.tableId === t.id) patch.invite = null;
    // Fora de partida, quem está numa mesa fica no lobby dela.
    if (s.screen === 'home' || s.screen === 'queue') patch.screen = 'lobby';
    s.set(patch);
    if ((patch.screen ?? s.screen) === 'lobby' && location.pathname !== `/mesa/${t.id}`) history.replaceState(null, '', `/mesa/${t.id}`);
  });
  socket.on(EV.tableClosed, (c: TableClosed) => {
    const s = useGame.getState();
    if (s.table?.id !== c.tableId) return;
    s.set({ table: null, ...(s.screen === 'lobby' ? { screen: 'home' as const } : {}) });
    if (location.pathname.startsWith('/mesa/')) history.replaceState(null, '', '/');
    s.toast(c.reason === 'kicked' ? 'O anfitrião removeu você da mesa.' : 'A mesa privada foi encerrada.', 'info', 4500);
  });
  socket.on(EV.replaced, () => {
    useGame.getState().toast('Sua sessão foi aberta em outra aba.', 'error', 6000);
  });
  socket.on(EV.error, (e: Ack) => {
    if (!e.ok) useGame.getState().toast(e.message, 'error');
  });

  socket.connect();
}

export function clearResultTimer() {
  if (resultTimer) clearTimeout(resultTimer);
  resultTimer = null;
}
