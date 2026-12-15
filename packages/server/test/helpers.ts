import { makeCard, parseCardId, type Card, type Rank, type Suit } from '@truco/shared';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import type { Seat } from '../src/engine/types';

/** Atalho para criar cartas: c('7c') = 7 de copas. */
export function c(id: string): Card {
  const card = parseCardId(id);
  if (!card) throw new Error(`Carta inválida: ${id}`);
  return card;
}

export const card = (rank: Rank, suit: Suit) => makeCard(rank, suit);

/**
 * Cria uma partida e substitui a mão distribuída por cartas fixas,
 * para testar cenários específicos de forma determinística.
 */
export function rigged(opts: {
  hands: string[][];
  vira: string;
  dealer?: Seat;
  score?: [number, number];
  seed?: number;
}): TrucoMatch {
  const dealer = opts.dealer ?? 3;
  const m = TrucoMatch.create(seededRng(opts.seed ?? 1), { firstDealer: dealer });
  if (opts.score) {
    // Recria a mão com o placar desejado para disparar mão de onze / ferro.
    m.state.score = [...opts.score] as [number, number];
    (m as unknown as { dealRound(d: number, n: number): void }).dealRound(dealer, 1);
  }
  const r = m.state.round;
  r.hands = opts.hands.map((h) => h.map(c));
  r.vira = c(opts.vira);
  return m;
}

/** Joga uma carta, falhando o teste se a ação for rejeitada. */
export function play(m: TrucoMatch, seat: Seat, cardId: string, covered = false) {
  const res = m.apply(seat, { type: 'play', cardId, covered });
  if (!res.ok) throw new Error(`play ${seat} ${cardId}: ${res.message}`);
}

/** Joga uma vaza inteira na ordem do turno; cards[i] é a carta do i-ésimo a jogar. */
export function playTrick(m: TrucoMatch, cards: string[]) {
  for (const id of cards) play(m, m.state.round.turn, id);
}
