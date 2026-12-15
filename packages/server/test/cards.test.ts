import { describe, expect, it } from 'vitest';
import { cardPower, compareCards, createDeck, isManilha, manilhaRankFor, RANKS, SUITS, validateNickname } from '@truco/shared';
import { cryptoRng, seededRng, shuffle } from '../src/engine/rng';
import { c } from './helpers';

describe('Baralho', () => {
  it('tem 40 cartas únicas, sem 8, 9, 10 e coringas', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(40);
    expect(new Set(deck.map((d) => d.id)).size).toBe(40);
    for (const card of deck) expect(['8', '9', '10', 'JK']).not.toContain(card.rank);
    for (const suit of SUITS) expect(deck.filter((d) => d.suit === suit)).toHaveLength(10);
  });
});

describe('Embaralhamento', () => {
  it('produz uma permutação do baralho', () => {
    const deck = createDeck();
    const s = shuffle(deck, cryptoRng);
    expect(s).toHaveLength(40);
    expect(new Set(s.map((d) => d.id))).toEqual(new Set(deck.map((d) => d.id)));
    expect(deck[0].id).toBe('4o'); // não altera o original
  });

  it('é determinístico com semente e muda com sementes diferentes', () => {
    const a = shuffle(createDeck(), seededRng(42)).map((d) => d.id);
    const b = shuffle(createDeck(), seededRng(42)).map((d) => d.id);
    const d = shuffle(createDeck(), seededRng(43)).map((x) => x.id);
    expect(a).toEqual(b);
    expect(a).not.toEqual(d);
  });

  it('é aproximadamente uniforme (posição da primeira carta)', () => {
    const counts = new Array(40).fill(0);
    const N = 40_000;
    for (let i = 0; i < N; i++) {
      const s = shuffle(createDeck(), cryptoRng);
      counts[s.findIndex((x) => x.id === '4o')]++;
    }
    const expected = N / 40;
    for (const n of counts) expect(Math.abs(n - expected) / expected).toBeLessThan(0.2);
  });
});

describe('Manilhas', () => {
  it('a manilha é o valor seguinte à vira, com ciclo do 3 para o 4', () => {
    expect(manilhaRankFor('4')).toBe('5');
    expect(manilhaRankFor('5')).toBe('6');
    expect(manilhaRankFor('7')).toBe('Q');
    expect(manilhaRankFor('Q')).toBe('J');
    expect(manilhaRankFor('J')).toBe('K');
    expect(manilhaRankFor('K')).toBe('A');
    expect(manilhaRankFor('A')).toBe('2');
    expect(manilhaRankFor('2')).toBe('3');
    expect(manilhaRankFor('3')).toBe('4');
  });

  it('vira 5 → manilhas são os 6, na ordem paus > copas > espadas > ouros', () => {
    const vira = c('5o');
    for (const id of ['6p', '6c', '6e', '6o']) expect(isManilha(c(id), vira)).toBe(true);
    expect(isManilha(c('7p'), vira)).toBe(false);
    expect(cardPower(c('6p'), vira)).toBeGreaterThan(cardPower(c('6c'), vira));
    expect(cardPower(c('6c'), vira)).toBeGreaterThan(cardPower(c('6e'), vira));
    expect(cardPower(c('6e'), vira)).toBeGreaterThan(cardPower(c('6o'), vira));
  });

  it('a manilha mais fraca (ouros) vence o 3', () => {
    const vira = c('5o');
    expect(compareCards(c('6o'), c('3p'), vira)).toBeGreaterThan(0);
  });
});

describe('Hierarquia das cartas comuns', () => {
  it('3 > 2 > A > K > J > Q > 7 > 6 > 5 > 4', () => {
    // vira 3 → manilha 4; avaliamos as demais em ordem
    const vira = c('3o');
    const order = ['3', '2', 'A', 'K', 'J', 'Q', '7', '6', '5'];
    for (let i = 0; i < order.length - 1; i++) {
      expect(compareCards(c(`${order[i]}e`), c(`${order[i + 1]}e`), vira)).toBeGreaterThan(0);
    }
    // com vira K (manilha A), o 4 é a carta comum mais fraca
    const vira2 = c('Ko');
    const commons = RANKS.filter((r) => r !== 'A');
    for (const r of commons) if (r !== '4') expect(compareCards(c('4p'), c(`${r}e`), vira2)).toBeLessThan(0);
  });

  it('cartas comuns de mesmo valor empatam, independentemente do naipe', () => {
    const vira = c('7o');
    expect(compareCards(c('3p'), c('3o'), vira)).toBe(0);
    expect(compareCards(c('Ke'), c('Kc'), vira)).toBe(0);
  });
});

describe('Apelidos', () => {
  it('aceita apelidos comuns e com acentos', () => {
    for (const n of ['Pedro', 'João', 'Ma_ria', 'Lucas 10', 'Rolando', 'Computador', 'Às']) {
      expect(validateNickname(n).ok).toBe(true);
    }
  });
  it('rejeita apelidos curtos, longos, com símbolos ou ofensivos', () => {
    for (const n of ['a', 'x'.repeat(17), '<script>', '1234', 'porra', 'P0RR4', 'filho da puta', 'puta']) {
      expect(validateNickname(n).ok).toBe(false);
    }
  });
  it('normaliza espaços', () => {
    const r = validateNickname('  Zé   Bonitinho ');
    expect(r).toEqual({ ok: true, value: 'Zé Bonitinho' });
  });
});
