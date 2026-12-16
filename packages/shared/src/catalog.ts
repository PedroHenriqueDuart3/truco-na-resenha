/**
 * Catálogos fechados de avatares, sinais e falas.
 * O servidor só aceita IDs presentes aqui — nunca texto livre.
 */

export const AVATARS = ['🤠', '😎', '🃏', '🤡', '🐸', '🦊', '👑', '🔥', '🐔', '🦜', '🐶', '🧉'] as const;
export type Avatar = (typeof AVATARS)[number];

export function isAvatar(value: unknown): value is Avatar {
  return typeof value === 'string' && (AVATARS as readonly string[]).includes(value);
}

export type SignalId = 'piscar' | 'sobrancelha' | 'careta' | 'lingua' | 'sorriso' | 'duvida' | 'aceno';

/** Sinal privado entre parceiros (ver docs/REGRAS.md › Sinais). O desenho de cada um fica no cliente. */
export interface SignalDef {
  id: SignalId;
  /** Nome do gesto. */
  gesture: string;
  /** Significado combinado. */
  meaning: string;
  /** Nome da animação CSS usada no avatar do parceiro. */
  animation: 'wink' | 'brow' | 'grimace' | 'tongue' | 'smile' | 'doubt' | 'wave';
}

export const SIGNALS: readonly SignalDef[] = [
  { id: 'piscar', gesture: 'Piscar', meaning: 'Tenho manilha', animation: 'wink' },
  { id: 'sobrancelha', gesture: 'Levantar a sobrancelha', meaning: 'Tenho carta forte', animation: 'brow' },
  { id: 'careta', gesture: 'Careta', meaning: 'Estou com cartas fracas', animation: 'grimace' },
  { id: 'lingua', gesture: 'Mostrar a língua', meaning: 'Minha mão é interessante', animation: 'tongue' },
  { id: 'sorriso', gesture: 'Sorrir', meaning: 'Estou confiante', animation: 'smile' },
  { id: 'duvida', gesture: 'Cara de dúvida', meaning: 'Preciso de ajuda', animation: 'doubt' },
  { id: 'aceno', gesture: 'Acenar', meaning: 'Pronto para aumentar', animation: 'wave' },
];

export function getSignal(id: unknown): SignalDef | undefined {
  return SIGNALS.find((s) => s.id === id);
}

export interface QuickMessageDef {
  id: string;
  text: string;
  /** 'hype' recebe destaque visual maior. */
  tone?: 'hype' | 'fun' | 'nice';
}

export const PUBLIC_MESSAGES: readonly QuickMessageDef[] = [
  { id: 'truco', text: 'TRUCO!', tone: 'hype' },
  { id: 'seis', text: 'SEIS!', tone: 'hype' },
  { id: 'nove', text: 'NOVE!', tone: 'hype' },
  { id: 'doze', text: 'DOZE!', tone: 'hype' },
  { id: 'aceita', text: 'Aceita!' },
  { id: 'corre', text: 'Corre!' },
  { id: 'vamoquevamo', text: 'Vamo que vamo!', tone: 'hype' },
  { id: 'eminha', text: 'É minha!' },
  { id: 'confiante', text: 'Tô confiante!' },
  { id: 'maohorrivel', text: 'Que mão horrível KKKK', tone: 'fun' },
  { id: 'boajogada', text: 'Boa jogada!', tone: 'nice' },
  { id: 'beloblefe', text: 'Belo blefe!', tone: 'nice' },
  { id: 'naoacredito', text: 'Não acredito nisso!', tone: 'fun' },
  { id: 'kkkk', text: 'KKKKKK', tone: 'fun' },
  { id: 'proxima', text: 'Partiu próxima!' },
  { id: 'boapartida', text: 'Boa partida!', tone: 'nice' },
  { id: 'foiquase', text: 'Foi quase!' },
  { id: 'essadoeu', text: 'Essa doeu!', tone: 'fun' },
  { id: 'parceirobrabo', text: 'Meu parceiro é brabo!', tone: 'nice' },
  { id: 'confia', text: 'Confia!' },
  { id: 'calma', text: 'Calma, emocionado!', tone: 'fun' },
  { id: 'vamo', text: 'VAMO!', tone: 'hype' },
];

export const TEAM_MESSAGES: readonly QuickMessageDef[] = [
  { id: 'confiaemmim', text: 'Confia em mim.' },
  { id: 'vaicomcalma', text: 'Vai com calma.' },
  { id: 'podeaumentar', text: 'Pode aumentar.' },
  { id: 'naoaumenta', text: 'Não aumenta.' },
  { id: 'toforte', text: 'Tô forte.' },
  { id: 'tofraco', text: 'Tô fraco.' },
  { id: 'segura', text: 'Segura essa!' },
  { id: 'boa', text: 'Boa!' },
];

export function getQuickMessage(scope: 'public' | 'team', id: unknown): QuickMessageDef | undefined {
  const list = scope === 'public' ? PUBLIC_MESSAGES : TEAM_MESSAGES;
  return list.find((m) => m.id === id);
}

/** "Dupla Azul" no 2x2, "Trio Azul" no 3x3. */
export function teamLabel(team: 0 | 1, players: number): string {
  if (team === 0) return players > 4 ? 'Trio Azul' : 'Dupla Azul';
  return players > 4 ? 'Trio Vermelho' : 'Dupla Vermelha';
}
