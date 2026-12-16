/**
 * Estado global do cliente. Note que o estado do JOGO (view) é apenas um espelho
 * da visão enviada pelo servidor; o cliente nunca o altera por conta própria.
 */
import { create } from 'zustand';
import { tableIdFromPath, type Avatar, type BotLevelId, type GameModeId, type PlayerView, type PrivateTableView, type QueueStatus, type ServerStats, type SignalId, type TablePeek } from '@truco/shared';

export type Screen = 'home' | 'queue' | 'lobby' | 'game' | 'result';

/** Convite recebido pelo link /mesa/<id> (a senha é digitada pela pessoa). */
export interface Invite {
  tableId: string;
  peek: TablePeek | null;
  error: string | null;
}
export type ConnState = 'connecting' | 'online' | 'offline';

export interface Bubble {
  id: number;
  seat: number;
  kind: 'public' | 'team' | 'signal' | 'system';
  text: string;
  signalId?: SignalId;
  animation?: string;
  tone?: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

export interface Settings {
  sound: boolean;
  vibration: boolean;
  hints: boolean;
}

interface GameStore {
  conn: ConnState;
  playerId: string | null;
  profile: { nickname: string; avatar: Avatar };
  mode: GameModeId;
  /** Nível dos robôs da partida atual/última (modo contra robôs). */
  botLevel: BotLevelId | null;
  screen: Screen;
  /** Mesa privada em que estou (lobby). */
  table: PrivateTableView | null;
  invite: Invite | null;
  helpOpen: boolean;
  queue: QueueStatus | null;
  matchFoundAt: number | null;
  view: PlayerView | null;
  clockOffset: number;
  bubbles: Bubble[];
  toasts: Toast[];
  settings: Settings;
  stats: ServerStats | null;
  set: (partial: Partial<GameStore>) => void;
  addBubble: (b: Omit<Bubble, 'id'>, ttl?: number) => void;
  toast: (text: string, tone?: Toast['tone'], ttl?: number) => void;
  updateSettings: (s: Partial<Settings>) => void;
  saveProfile: (p: { nickname: string; avatar: Avatar }) => void;
}

const PROFILE_KEY = 'truco.profile';
const SETTINGS_KEY = 'truco.settings';

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

let seq = 0;

export const useGame = create<GameStore>((set, get) => ({
  conn: 'connecting',
  playerId: null,
  profile: load(PROFILE_KEY, { nickname: '', avatar: '🤠' as Avatar }),
  mode: 'paulista-2v2',
  botLevel: null,
  screen: 'home',
  table: null,
  invite: (() => {
    const id = typeof location !== 'undefined' ? tableIdFromPath(location.pathname) : null;
    return id ? { tableId: id, peek: null, error: null } : null;
  })(),
  helpOpen: false,
  queue: null,
  matchFoundAt: null,
  view: null,
  clockOffset: 0,
  bubbles: [],
  toasts: [],
  settings: load<Settings>(SETTINGS_KEY, { sound: true, vibration: true, hints: true }),
  stats: null,
  set: (partial) => set(partial),
  addBubble: (b, ttl = 3200) => {
    const id = ++seq;
    // Uma bolha por assento por vez.
    set({ bubbles: [...get().bubbles.filter((x) => x.seat !== b.seat), { ...b, id }] });
    setTimeout(() => set({ bubbles: get().bubbles.filter((x) => x.id !== id) }), ttl);
  },
  toast: (text, tone = 'info', ttl = 3000) => {
    const id = ++seq;
    set({ toasts: [...get().toasts.slice(-2), { id, text, tone }] });
    setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== id) }), ttl);
  },
  updateSettings: (s) => {
    const settings = { ...get().settings, ...s };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },
  saveProfile: (p) => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
    set({ profile: p });
  },
}));

/** Horário do servidor estimado no cliente (para os cronômetros de turno). */
export function serverNow(): number {
  return Date.now() + useGame.getState().clockOffset;
}
