/**
 * Robôs (oponentes e parceiros controlados pelo servidor).
 *
 * Regras de transparência: um robô é SEMPRE identificado como robô na mesa
 * (selo 🤖 + nível). Robôs nunca entram na fila pública: só jogam quando alguém
 * escolhe o modo "contra robôs" ou quando o anfitrião de uma mesa privada os adiciona.
 */
import type { Avatar } from './catalog';

export interface BotLevelDef {
  id: BotLevelId;
  name: string;
  emoji: string;
  /** 1 (mais fraco) … 7 (mais forte). */
  tier: number;
  description: string;
}

export const BOT_LEVEL_IDS = ['bronze', 'ouro', 'platina', 'diamante', 'mestre', 'elite', 'desafiante'] as const;
export type BotLevelId = (typeof BOT_LEVEL_IDS)[number];

export const BOT_LEVELS: readonly BotLevelDef[] = [
  { id: 'bronze', name: 'Bronze', emoji: '🥉', tier: 1, description: 'Joga no improviso e erra bastante. Ótimo para aprender.' },
  { id: 'ouro', name: 'Ouro', emoji: '🥇', tier: 2, description: 'Conhece o básico, mas pede truco no escuro.' },
  { id: 'platina', name: 'Platina', emoji: '💿', tier: 3, description: 'Economiza cartas e já calcula as chances.' },
  { id: 'diamante', name: 'Diamante', emoji: '💎', tier: 4, description: 'Joga com o parceiro e escolhe bem cada carta.' },
  { id: 'mestre', name: 'Mestre', emoji: '🎓', tier: 5, description: 'Conta as cartas que já saíram e blefa na hora certa.' },
  { id: 'elite', name: 'Elite', emoji: '⚔️', tier: 6, description: 'Raramente erra e pune cada vacilo.' },
  { id: 'desafiante', name: 'Desafiante', emoji: '👹', tier: 7, description: 'O mais forte: simula milhares de jogadas antes de decidir.' },
];

export function getBotLevel(id: unknown): BotLevelDef | undefined {
  return BOT_LEVELS.find((l) => l.id === id);
}

export function isBotLevel(id: unknown): id is BotLevelId {
  return getBotLevel(id) !== undefined;
}

/** Nomes e avatares dos robôs (sorteados sem repetir na mesma mesa). */
export const BOT_PERSONAS: readonly { name: string; avatar: Avatar }[] = [
  { name: 'Tião', avatar: '🤠' },
  { name: 'Dona Cida', avatar: '👑' },
  { name: 'Zefa', avatar: '🦜' },
  { name: 'Nico', avatar: '🐶' },
  { name: 'Seu Juca', avatar: '🧉' },
  { name: 'Bia', avatar: '🦊' },
  { name: 'Toninho', avatar: '🐔' },
  { name: 'Lurdinha', avatar: '🐸' },
  { name: 'Marcão', avatar: '🔥' },
  { name: 'Quinzinho', avatar: '🃏' },
];
