import { describe, expect, it } from 'vitest';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import { projectView } from '../src/rooms/projection';
import { play, playTrick, rigged } from './helpers';

// Mãos padrão: vira 5♦ → manilha 6. Dupla 0 = assentos 0 e 2; dupla 1 = 1 e 3.
const HANDS = [
  ['3o', '2o', '4o'], // 0
  ['Ke', 'Qe', '5e'], // 1
  ['Ac', 'Jc', '7c'], // 2
  ['Kp', 'Qp', '5p'], // 3
];

function finishTrick(m: TrucoMatch) {
  expect(m.state.phase).toBe('trickEnd');
  m.advance();
}

describe('Distribuição', () => {
  it('cada jogador recebe 3 cartas distintas e a vira é separada', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const m = TrucoMatch.create(seededRng(seed));
      const r = m.state.round;
      const ids = [...r.hands.flat().map((x) => x.id), r.vira.id];
      expect(r.hands.every((h) => h.length === 3)).toBe(true);
      expect(new Set(ids).size).toBe(13);
    }
  });

  it('o "mão" é o jogador à direita do pé (dealer + 1) e começa jogando', () => {
    const m = TrucoMatch.create(seededRng(7), { firstDealer: 2 });
    expect(m.state.round.dealer).toBe(2);
    expect(m.state.round.mao).toBe(3);
    expect(m.state.round.turn).toBe(3);
  });

  it('o pé gira a cada mão', () => {
    const m = rigged({ hands: HANDS, vira: '5o', dealer: 3 });
    m.apply(0, { type: 'truco' });
    m.apply(1, { type: 'respond', response: 'run' });
    expect(m.state.phase).toBe('handEnd');
    m.advance();
    expect(m.state.round.dealer).toBe(0);
    expect(m.state.round.mao).toBe(1);
    expect(m.state.round.number).toBe(2);
  });
});

describe('Validação de turnos e cartas', () => {
  it('rejeita jogada fora de turno', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    const res = m.apply(1, { type: 'play', cardId: 'Ke' });
    expect(res).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
  });
  it('rejeita carta que não pertence ao jogador', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    expect(m.apply(0, { type: 'play', cardId: 'Ke' })).toMatchObject({ ok: false, code: 'CARD_NOT_IN_HAND' });
    expect(m.apply(0, { type: 'play', cardId: 'zz' })).toMatchObject({ ok: false, code: 'CARD_NOT_IN_HAND' });
  });
  it('rejeita jogar a mesma carta duas vezes', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    play(m, 0, '3o');
    play(m, 1, 'Ke');
    play(m, 2, 'Ac');
    play(m, 3, 'Kp');
    m.advance();
    expect(m.apply(0, { type: 'play', cardId: '3o' })).toMatchObject({ ok: false, code: 'CARD_NOT_IN_HAND' });
  });
  it('turno segue a ordem anti-horária (assento + 1)', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    play(m, 0, '4o');
    expect(m.state.round.turn).toBe(1);
    play(m, 1, '5e');
    expect(m.state.round.turn).toBe(2);
  });
});

describe('Vazas e pontuação da mão', () => {
  it('quem vence a vaza começa a próxima; duas vazas vencem a mão (1 ponto)', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    playTrick(m, ['4o', 'Ke', '7c', '5p']); // vence assento 1 (K)
    expect(m.state.round.tricks[0].winnerSeat).toBe(1);
    finishTrick(m);
    expect(m.state.round.turn).toBe(1);
    playTrick(m, ['Qe', 'Ac', 'Qp', '3o']); // ordem 1,2,3,0 → 3o vence (assento 0)
    finishTrick(m);
    expect(m.state.round.turn).toBe(0);
    playTrick(m, ['2o', '5e', 'Jc', 'Kp']); // 2o vence → dupla 0 com 2 vazas
    expect(m.state.round.decided).toEqual({ winnerTeam: 0, reason: 'tricks' });
    finishTrick(m);
    expect(m.state.phase).toBe('handEnd');
    expect(m.state.score).toEqual([1, 0]);
  });

  it('empate na 1ª: vence quem ganhar a 2ª', () => {
    const m = rigged({
      hands: [['3o', '4o', '5o'], ['3e', 'Ke', '4e'], ['7c', 'Qc', 'Jc'], ['Kp', 'Qp', '4p']],
      vira: '2c', // manilha 3! ajusta
    });
    // vira 2c → manilha 3; usamos vira A (manilha 2) para não haver manilhas
    m.state.round.vira = { id: 'Ac', rank: 'A', suit: 'copas' };
    playTrick(m, ['3o', '3e', '7c', 'Kp']); // 3 x 3 de duplas diferentes → empate
    expect(m.state.round.tricks[0].winnerTeam).toBeNull();
    finishTrick(m);
    expect(m.state.round.turn).toBe(0); // regra padrão: recomeça quem iniciou a vaza empatada
    playTrick(m, ['4o', 'Ke', 'Qc', 'Qp']); // K vence → dupla 1
    finishTrick(m);
    expect(m.state.round.result).toMatchObject({ winnerTeam: 1, points: 1 });
  });

  it('três empates → ninguém pontua', () => {
    const m = rigged({
      hands: [['3o', '2o', 'Ao'], ['3e', '2e', 'Ae'], ['4c', '4c', '4c'], ['4p', '4p', '4p']],
      vira: '7o', // manilha Q — ninguém tem
    });
    // assentos 2 e 3 com cartas iguais (só para o teste); jogam a primeira de cada vez
    for (const [a, b] of [['3o', '3e'], ['2o', '2e'], ['Ao', 'Ae']]) {
      play(m, 0, a);
      play(m, 1, b);
      play(m, 2, '4c');
      play(m, 3, '4p');
      finishTrick(m);
    }
    expect(m.state.round.result).toMatchObject({ winnerTeam: null, points: 0, reason: 'allTied' });
    expect(m.state.score).toEqual([0, 0]);
  });
});

describe('Truco, seis, nove e doze', () => {
  it('truco aceito: a mão vale 3', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    expect(m.apply(0, { type: 'truco' })).toEqual({ ok: true });
    expect(m.state.round.bet).toMatchObject({ value: 3, requesterTeam: 0 });
    // não se joga com pedido pendente
    expect(m.apply(0, { type: 'play', cardId: '3o' })).toMatchObject({ ok: false, code: 'BET_PENDING' });
    // o parceiro de quem pediu não responde
    expect(m.apply(2, { type: 'respond', response: 'accept' })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    expect(m.apply(3, { type: 'respond', response: 'accept' })).toEqual({ ok: true });
    expect(m.state.round.value).toBe(3);
    playTrick(m, ['3o', 'Ke', 'Ac', 'Kp']);
    finishTrick(m);
    playTrick(m, ['2o', '5e', 'Jc', 'Qp']);
    finishTrick(m);
    expect(m.state.score).toEqual([3, 0]);
  });

  it('truco recusado (correr): quem pediu ganha 1', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    m.apply(0, { type: 'truco' });
    m.apply(1, { type: 'respond', response: 'run' });
    expect(m.state.score).toEqual([1, 0]);
    expect(m.state.round.result).toMatchObject({ winnerTeam: 0, points: 1, reason: 'run' });
  });

  it('seis, nove e doze: cada aumento alterna a dupla e correr entrega o valor anterior', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    m.apply(0, { type: 'truco' }); // dupla 0 pede 3
    expect(m.legalActions(1).raiseTo).toBe(6);
    m.apply(1, { type: 'respond', response: 'raise' }); // dupla 1 aceita 3 e pede 6
    expect(m.state.round.value).toBe(3);
    expect(m.state.round.bet).toMatchObject({ value: 6, requesterTeam: 1, previousValue: 3 });
    m.apply(2, { type: 'respond', response: 'raise' }); // dupla 0 pede 9
    expect(m.state.round.bet).toMatchObject({ value: 9, requesterTeam: 0 });
    m.apply(3, { type: 'respond', response: 'raise' }); // dupla 1 pede 12
    expect(m.state.round.bet).toMatchObject({ value: 12, requesterTeam: 1 });
    expect(m.legalActions(0).raiseTo).toBeNull();
    expect(m.apply(0, { type: 'respond', response: 'raise' })).toMatchObject({ ok: false });
    m.apply(0, { type: 'respond', response: 'run' }); // dupla 0 corre do doze → dupla 1 leva 9
    expect(m.state.score).toEqual([0, 9]);
  });

  it('após aceitar, só a dupla que aceitou pode pedir o próximo aumento', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    m.apply(0, { type: 'truco' });
    m.apply(1, { type: 'respond', response: 'accept' });
    play(m, 0, '4o');
    // assento 1 (dupla que aceitou) pode pedir seis
    expect(m.legalActions(1).truco).toBe(6);
    play(m, 1, '5e');
    // assento 2 (dupla que pediu truco) não pode pedir seis
    expect(m.legalActions(2).truco).toBeNull();
    expect(m.apply(2, { type: 'truco' })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    play(m, 2, '7c');
    expect(m.apply(3, { type: 'truco' })).toEqual({ ok: true });
    expect(m.state.round.bet?.value).toBe(6);
    m.apply(0, { type: 'respond', response: 'accept' });
    expect(m.state.round.value).toBe(6);
  });

  it('só se pede truco na própria vez', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    expect(m.apply(2, { type: 'truco' })).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
  });

  it('doze aceito vale 12 e encerra a partida', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    m.apply(0, { type: 'truco' });
    m.apply(1, { type: 'respond', response: 'raise' });
    m.apply(0, { type: 'respond', response: 'raise' });
    m.apply(1, { type: 'respond', response: 'raise' });
    m.apply(2, { type: 'respond', response: 'accept' });
    expect(m.state.round.value).toBe(12);
    playTrick(m, ['3o', 'Ke', 'Ac', 'Kp']);
    finishTrick(m);
    playTrick(m, ['2o', '5e', 'Jc', 'Qp']);
    finishTrick(m);
    expect(m.state.score).toEqual([12, 0]);
    expect(m.state.phase).toBe('finished');
    expect(m.state.winner).toBe(0);
    expect(m.apply(0, { type: 'play', cardId: '4o' })).toMatchObject({ ok: false, code: 'GAME_OVER' });
  });
});

describe('Mão de onze', () => {
  it('a dupla com 11 decide; vê as cartas do parceiro; adversários não', () => {
    const m = rigged({ hands: HANDS, vira: '5o', score: [11, 4] });
    expect(m.state.phase).toBe('maoDeOnzeDecision');
    expect(m.state.round.kind).toBe('maoDeOnze');
    const ctx = { roomId: 'r', mode: 'paulista-2v2' as const, players: [0, 1, 2, 3].map((i) => ({ playerId: `p${i}`, nickname: `J${i}`, avatar: '🤠' as const, connected: true })), deadline: null, now: 0 };
    expect(projectView(m, 0, ctx).partnerHands?.map((p) => [p.seat, ...p.cards.map((x) => x.id)])).toEqual([[2, 'Ac', 'Jc', '7c']]);
    expect(projectView(m, 2, ctx).partnerHands?.map((p) => [p.seat, ...p.cards.map((x) => x.id)])).toEqual([[0, '3o', '2o', '4o']]);
    expect(projectView(m, 1, ctx).partnerHands).toBeNull();
    expect(projectView(m, 3, ctx).partnerHands).toBeNull();
    // adversários não decidem; ninguém joga antes da decisão
    expect(m.apply(1, { type: 'maoDeOnze', decision: 'play' })).toMatchObject({ ok: false });
    expect(m.apply(0, { type: 'play', cardId: '3o' })).toMatchObject({ ok: false });
  });

  it('jogar a mão de onze: vale 3 e não se pode pedir truco', () => {
    const m = rigged({ hands: HANDS, vira: '5o', score: [11, 4] });
    m.apply(2, { type: 'maoDeOnze', decision: 'play' });
    expect(m.state.phase).toBe('playing');
    expect(m.state.round.value).toBe(3);
    expect(m.legalActions(0).truco).toBeNull();
    expect(m.apply(0, { type: 'truco' })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    // dupla 1 vence → ganha 3
    playTrick(m, ['4o', 'Ke', '7c', 'Kp']);
    finishTrick(m);
    playTrick(m, ['Qe', 'Jc', 'Qp', '2o']); // 1,2,3,0: 2o vence (dupla 0)
    finishTrick(m);
    playTrick(m, ['3o', '5e', 'Ac', '5p']); // 0 vence → dupla 0 2 vazas
    finishTrick(m);
    expect(m.state.score).toEqual([12, 4]);
    expect(m.state.phase).toBe('finished');
  });

  it('correr da mão de onze: adversários ganham 1', () => {
    const m = rigged({ hands: HANDS, vira: '5o', score: [4, 11] });
    expect(m.state.round.onzeTeam).toBe(1);
    m.apply(3, { type: 'maoDeOnze', decision: 'run' });
    expect(m.state.score).toEqual([5, 11]);
    expect(m.state.round.result).toMatchObject({ winnerTeam: 0, points: 1, reason: 'maoDeOnzeRun' });
  });

  it('mão de ferro (11 x 11): cartas ocultas para todos, vale 1, sem truco', () => {
    const m = rigged({ hands: HANDS, vira: '5o', score: [11, 11] });
    expect(m.state.round.kind).toBe('maoDeFerro');
    expect(m.state.phase).toBe('playing');
    const ctx = { roomId: 'r', mode: 'paulista-2v2' as const, players: [0, 1, 2, 3].map((i) => ({ playerId: `p${i}`, nickname: `J${i}`, avatar: '🤠' as const, connected: true })), deadline: null, now: 0 };
    const v = projectView(m, 0, ctx);
    expect(v.myHand.map((h) => h.id)).toEqual(['x0', 'x1', 'x2']);
    expect(v.myHand.every((h) => h.card === null)).toBe(true);
    expect(JSON.stringify(v)).not.toContain('"3o"');
    expect(m.legalActions(0).truco).toBeNull();
    expect(m.apply(0, { type: 'play', cardId: '3o' })).toMatchObject({ ok: false });
    expect(m.apply(0, { type: 'play', cardId: 'x0' })).toEqual({ ok: true });
    expect(m.state.round.current.plays[0].card.id).toBe('3o');
  });
});

describe('Carta coberta', () => {
  it('não pode na 1ª vaza; pode a partir da 2ª e perde para qualquer carta', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    expect(m.apply(0, { type: 'play', cardId: '3o', covered: true })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
    playTrick(m, ['3o', 'Ke', 'Ac', 'Kp']);
    finishTrick(m);
    expect(m.legalActions(0).playCovered).toBe(true);
    play(m, 0, '2o', true);
    const ctx = { roomId: 'r', mode: 'paulista-2v2' as const, players: [0, 1, 2, 3].map((i) => ({ playerId: `p${i}`, nickname: `J${i}`, avatar: '🤠' as const, connected: true })), deadline: null, now: 0 };
    expect(projectView(m, 1, ctx).table[0]).toEqual({ seat: 0, card: null, covered: true });
    expect(projectView(m, 0, ctx).table[0].card?.id).toBe('2o');
    expect(JSON.stringify(projectView(m, 1, ctx))).not.toContain('"2o"');
    play(m, 1, '5e');
    play(m, 2, '7c');
    play(m, 3, '5p');
    expect(m.state.round.tricks[1].winnerSeat).toBe(2);
  });
});

describe('Fim de partida, abandono e jogada automática', () => {
  it('a partida termina ao atingir 12 pontos', () => {
    const m = rigged({ hands: HANDS, vira: '5o', score: [10, 3] });
    m.apply(0, { type: 'truco' });
    m.apply(1, { type: 'respond', response: 'accept' });
    playTrick(m, ['3o', 'Ke', 'Ac', 'Kp']);
    finishTrick(m);
    playTrick(m, ['2o', '5e', 'Jc', 'Qp']);
    finishTrick(m);
    expect(m.state.score).toEqual([12, 3]); // placar limitado a 12
    expect(m.state.phase).toBe('finished');
    expect(m.state.finishReason).toBe('points');
    expect(m.state.events.at(-1)).toMatchObject({ type: 'matchEnd', winnerTeam: 0 });
  });

  it('abandono: a dupla de quem saiu perde por W.O.', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    m.forfeit(2);
    expect(m.state.phase).toBe('finished');
    expect(m.state.winner).toBe(1);
    expect(m.state.finishReason).toBe('abandon');
    expect(m.state.abandonedSeat).toBe(2);
  });

  it('jogada automática: joga a carta mais fraca e corre de pedidos', () => {
    const m = rigged({ hands: HANDS, vira: '5o' });
    expect(m.autoAct(0)).toBe(true);
    expect(m.state.round.current.plays[0].card.id).toBe('4o');
    m.apply(1, { type: 'truco' });
    expect(m.autoAct(2)).toBe(true); // responde correndo
    expect(m.state.score).toEqual([0, 1]);
  });

  it('partida completa com jogadas automáticas sempre termina com um vencedor', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const m = TrucoMatch.create(seededRng(seed));
      let guard = 0;
      while (m.state.phase !== 'finished' && guard++ < 5000) {
        if (m.state.phase === 'trickEnd' || m.state.phase === 'handEnd') m.advance();
        else m.autoAct(m.awaitingSeats()[0]);
      }
      expect(m.state.phase).toBe('finished');
      expect(Math.max(...m.state.score)).toBe(12);
    }
  });
});

describe('Privacidade da projeção', () => {
  it('nunca inclui cartas da mão de outros jogadores', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const m = TrucoMatch.create(seededRng(seed));
      const ctx = { roomId: 'r', mode: 'paulista-2v2' as const, players: [0, 1, 2, 3].map((i) => ({ playerId: `p${i}`, nickname: `J${i}`, avatar: '🤠' as const, connected: true })), deadline: null, now: 0 };
      for (let seat = 0; seat < 4; seat++) {
        const json = JSON.stringify(projectView(m, seat, ctx));
        for (let other = 0; other < 4; other++) {
          if (other === seat) continue;
          for (const card of m.state.round.hands[other]) expect(json).not.toContain(`"${card.id}"`);
        }
      }
    }
  });
});
