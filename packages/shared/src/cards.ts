/**
 * Baralho do Truco Paulista (40 cartas, sem 8, 9, 10 e coringas)
 * e hierarquia de força com manilha variável (definida pela "vira").
 */

/** Naipes em ordem CRESCENTE de força das manilhas: ouros < espadas < copas < paus (zap). */
export const SUITS = ['ouros', 'espadas', 'copas', 'paus'] as const;
export type Suit = (typeof SUITS)[number];

/** Valores em ordem CRESCENTE de força das cartas comuns: 4 é a mais fraca, 3 a mais forte. */
export const RANKS = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'] as const;
export type Rank = (typeof RANKS)[number];

/** Identificador compacto de carta, ex.: "7c" (7 de copas), "Ap" (Ás de paus). */
export type CardId = string;

export interface Card {
  id: CardId;
  rank: Rank;
  suit: Suit;
}

/** Um baralho é apenas uma lista ordenada de cartas. */
export type Deck = Card[];

const SUIT_CODE: Record<Suit, string> = { ouros: 'o', espadas: 'e', copas: 'c', paus: 'p' };
const CODE_SUIT: Record<string, Suit> = { o: 'ouros', e: 'espadas', c: 'copas', p: 'paus' };

export const SUIT_SYMBOL: Record<Suit, string> = { ouros: '♦', espadas: '♠', copas: '♥', paus: '♣' };
export const SUIT_NAME: Record<Suit, string> = { ouros: 'Ouros', espadas: 'Espadas', copas: 'Copas', paus: 'Paus' };
export const SUIT_COLOR: Record<Suit, 'red' | 'black'> = { ouros: 'red', espadas: 'black', copas: 'red', paus: 'black' };

export const RANK_NAME: Record<Rank, string> = {
  '4': 'Quatro', '5': 'Cinco', '6': 'Seis', '7': 'Sete', Q: 'Dama', J: 'Valete', K: 'Rei', A: 'Ás', '2': 'Dois', '3': 'Três',
};

/** Apelidos tradicionais das manilhas por naipe. */
export const MANILHA_NICKNAME: Record<Suit, string> = {
  paus: 'Zap', copas: 'Copas', espadas: 'Espadilha', ouros: 'Pica-fumo',
};

export function makeCard(rank: Rank, suit: Suit): Card {
  return { id: `${rank}${SUIT_CODE[suit]}`, rank, suit };
}

export function parseCardId(id: unknown): Card | null {
  if (typeof id !== 'string' || id.length !== 2) return null;
  const rank = id[0] as Rank;
  const suit = CODE_SUIT[id[1]];
  if (!suit || !(RANKS as readonly string[]).includes(rank)) return null;
  return makeCard(rank, suit);
}

/** Cria o baralho de 40 cartas, ordenado (não embaralhado). */
export function createDeck(): Deck {
  const deck: Deck = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push(makeCard(rank, suit));
  return deck;
}

/** A manilha é o valor imediatamente acima da vira (após o 3, volta ao 4). */
export function manilhaRankFor(vira: Card | Rank): Rank {
  const rank = typeof vira === 'string' ? vira : vira.rank;
  return RANKS[(RANKS.indexOf(rank) + 1) % RANKS.length];
}

export function isManilha(card: Card, vira: Card): boolean {
  return card.rank === manilhaRankFor(vira);
}

/**
 * Força absoluta de uma carta dada a vira:
 *  - cartas comuns: 0 (4) .. 9 (3). Cartas comuns de mesmo valor empatam (naipe não importa).
 *  - manilhas: 10 (ouros) .. 13 (paus/zap). Manilhas nunca empatam.
 */
export function cardPower(card: Card, vira: Card): number {
  if (isManilha(card, vira)) return 10 + SUITS.indexOf(card.suit);
  return RANKS.indexOf(card.rank);
}

/** Força de uma carta jogada "coberta" (virada para baixo): perde para qualquer carta. */
export const COVERED_POWER = -1;

/** >0 se a vence b, <0 se b vence a, 0 se empatam. */
export function compareCards(a: Card, b: Card, vira: Card): number {
  return cardPower(a, vira) - cardPower(b, vira);
}

export function cardLabel(card: Card): string {
  return `${RANK_NAME[card.rank]} de ${SUIT_NAME[card.suit].toLowerCase()}`;
}
