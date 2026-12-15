/**
 * Validação estrita dos payloads recebidos. Nada que venha do cliente é confiável:
 * tudo é verificado quanto a tipo, tamanho e valores permitidos.
 */
import { getMode, isBotLevel, isTableCodeFormat, isTableIdFormat, MAX_SEATS, type ActionEnvelope, type BotLevelId, type BotsStartRequest, type GameModeId, type HelloRequest, type PlayerAction } from '@truco/shared';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isShortString = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

export function parseHello(v: unknown): HelloRequest | null {
  if (v === undefined || v === null) return {};
  if (!isObj(v)) return null;
  const out: HelloRequest = {};
  if (v.token !== undefined) {
    if (!isShortString(v.token, 64) || !/^[A-Za-z0-9_-]+$/.test(v.token)) return null;
    out.token = v.token;
  }
  if (v.resume !== undefined) {
    if (v.resume !== 'tab' && v.resume !== 'stored') return null;
    out.resume = v.resume;
  }
  return out;
}

export function parseProfile(v: unknown): { nickname: unknown; avatar: unknown } | null {
  if (!isObj(v)) return null;
  return { nickname: v.nickname, avatar: v.avatar };
}

export function parseMode(v: unknown): GameModeId | null {
  const id = isObj(v) ? v.mode : v;
  const mode = getMode(id);
  return mode ? mode.id : null;
}

export function parseAction(v: unknown): ActionEnvelope | null {
  if (!isObj(v) || !isShortString(v.actionId, 64) || !isObj(v.action)) return null;
  const a = v.action;
  let action: PlayerAction | null = null;
  switch (a.type) {
    case 'play':
      if (isShortString(a.cardId, 3) && (a.covered === undefined || typeof a.covered === 'boolean')) {
        action = { type: 'play', cardId: a.cardId, covered: a.covered === true };
      }
      break;
    case 'truco':
      action = { type: 'truco' };
      break;
    case 'respond':
      if (a.response === 'accept' || a.response === 'run' || a.response === 'raise') action = { type: 'respond', response: a.response };
      break;
    case 'maoDeOnze':
      if (a.decision === 'play' || a.decision === 'run') action = { type: 'maoDeOnze', decision: a.decision };
      break;
  }
  return action ? { actionId: v.actionId, action } : null;
}

export function parseSignal(v: unknown): string | null {
  if (!isObj(v) || !isShortString(v.signalId, 32)) return null;
  return v.signalId;
}

export function parseChat(v: unknown): { scope: 'public' | 'team'; messageId: string } | null {
  if (!isObj(v) || !isShortString(v.messageId, 32)) return null;
  if (v.scope !== 'public' && v.scope !== 'team') return null;
  return { scope: v.scope, messageId: v.messageId };
}

export function parseBotsStart(v: unknown): BotsStartRequest | null {
  if (!isObj(v)) return null;
  const mode = getMode(v.mode);
  if (!mode || !isBotLevel(v.level)) return null;
  return { mode: mode.id, level: v.level };
}

export function parseTableId(v: unknown): string | null {
  const id = isObj(v) ? v.tableId : null;
  return isTableIdFormat(id) ? id : null;
}

export function parseTableJoin(v: unknown): { tableId: string; code: string } | null {
  if (!isObj(v) || !isTableIdFormat(v.tableId) || !isTableCodeFormat(v.code)) return null;
  return { tableId: v.tableId, code: v.code };
}

export function parseSeat(v: unknown): number | null {
  const seat = isObj(v) ? v.seat : null;
  return typeof seat === 'number' && Number.isInteger(seat) && seat >= 0 && seat < MAX_SEATS ? seat : null;
}

export function parseTableBot(v: unknown): { seat: number; level: BotLevelId | null } | null {
  const seat = parseSeat(v);
  if (seat === null || !isObj(v)) return null;
  if (v.level === null) return { seat, level: null };
  return isBotLevel(v.level) ? { seat, level: v.level } : null;
}
