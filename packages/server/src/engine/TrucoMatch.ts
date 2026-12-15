/**
 * Máquina de estados de uma partida de Truco Paulista.
 *
 * - Toda regra crítica vive aqui (servidor). O cliente só envia intenções.
 * - Fases: maoDeOnzeDecision → playing ⇄ trickEnd → handEnd → (próxima mão) … → finished.
 * - As transições temporizadas (trickEnd → próxima vaza, handEnd → próxima mão) são
 *   disparadas por `advance()`, chamado pela sala (GameRoom) após um atraso de exibição.
 * - O estado é JSON puro (ver types.ts), permitindo snapshot/restauração.
 */
import {
  createDeck,
  DEFAULT_RULES,
  isManilha,
  nextBetValue,
  type Card,
  type ErrorCode,
  type GameEvent,
  type LegalActions,
  type PlayerAction,
  type RulesConfig,
} from '@truco/shared';
import { resolveHand, resolveTrick, playPower } from './resolution';
import { shuffle, type Rng } from './rng';
import {
  otherTeam,
  teamOf,
  type ActionResult,
  type HandResult,
  type MatchState,
  type Round,
  type Seat,
  type TeamId,
} from './types';

const MAX_EVENTS = 40;
const CARDS_PER_HAND = 3;

type EventInput = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, 'seq'> : never) : never;

const fail = (code: ErrorCode, message: string): ActionResult => ({ ok: false, code, message });

export interface CreateMatchOptions {
  rules?: Partial<RulesConfig>;
  playerCount?: number;
  /** Primeiro "pé" (quem embaralha). Se omitido, é sorteado. */
  firstDealer?: Seat;
  now?: number;
}

export class TrucoMatch {
  constructor(
    public state: MatchState,
    private readonly rng: Rng,
  ) {}

  static create(rng: Rng, options: CreateMatchOptions = {}): TrucoMatch {
    const playerCount = options.playerCount ?? 4;
    const rules: RulesConfig = { ...DEFAULT_RULES, ...options.rules };
    const dealer = options.firstDealer ?? rng.int(playerCount);
    const state: MatchState = {
      rules,
      playerCount,
      score: [0, 0],
      phase: 'playing',
      round: null as unknown as Round,
      handsWon: [0, 0],
      biggestBet: 1,
      winner: null,
      finishReason: null,
      abandonedSeat: null,
      stats: Array.from({ length: playerCount }, () => ({ tricksWon: 0, trucosCalled: 0, cardsPlayed: 0, manilhasPlayed: 0 })),
      startedAt: options.now ?? Date.now(),
      finishedAt: null,
      eventSeq: 0,
      events: [],
      version: 0,
    };
    const match = new TrucoMatch(state, rng);
    match.dealRound(dealer, 1);
    return match;
  }

  /* ---------------------------------------------------------------- */
  /* Consultas                                                         */
  /* ---------------------------------------------------------------- */

  get round(): Round {
    return this.state.round;
  }

  nextSeat(seat: Seat): Seat {
    return (seat + 1) % this.state.playerCount;
  }

  /** Assentos de quem o jogo está esperando uma ação. */
  awaitingSeats(): Seat[] {
    const { phase } = this.state;
    const r = this.round;
    if (phase === 'maoDeOnzeDecision' && r.onzeTeam !== null) return this.seatsOfTeam(r.onzeTeam);
    if (phase !== 'playing') return [];
    if (r.bet) return this.seatsOfTeam(otherTeam(r.bet.requesterTeam));
    return [r.turn];
  }

  seatsOfTeam(team: TeamId): Seat[] {
    const seats: Seat[] = [];
    for (let s = 0; s < this.state.playerCount; s++) if (teamOf(s) === team) seats.push(s);
    return seats;
  }

  legalActions(seat: Seat): LegalActions {
    const none: LegalActions = { play: false, playCovered: false, truco: null, respond: false, raiseTo: null, maoDeOnze: false };
    const { phase, rules } = this.state;
    const r = this.round;
    const team = teamOf(seat);
    if (phase === 'maoDeOnzeDecision') return { ...none, maoDeOnze: r.onzeTeam === team };
    if (phase !== 'playing') return none;

    if (r.bet) {
      const responder = team !== r.bet.requesterTeam;
      return { ...none, respond: responder, raiseTo: responder ? nextBetValue(r.bet.value, rules.betLadder) : null };
    }
    const myTurn = r.turn === seat;
    const canBet = myTurn && r.kind === 'normal' && (r.raiseRight === null || r.raiseRight === team);
    return {
      ...none,
      play: myTurn,
      playCovered: myTurn && rules.allowCoveredCards && r.kind !== 'maoDeFerro' && r.tricks.length >= 1,
      truco: canBet ? nextBetValue(r.value, rules.betLadder) : null,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Ações                                                             */
  /* ---------------------------------------------------------------- */

  apply(seat: Seat, action: PlayerAction): ActionResult {
    if (!Number.isInteger(seat) || seat < 0 || seat >= this.state.playerCount) return fail('NOT_ALLOWED', 'Assento inválido.');
    if (this.state.phase === 'finished') return fail('GAME_OVER', 'A partida já terminou.');
    switch (action.type) {
      case 'play':
        return this.play(seat, action.cardId, Boolean(action.covered));
      case 'truco':
        return this.callBet(seat);
      case 'respond':
        return this.respond(seat, action.response);
      case 'maoDeOnze':
        return this.decideOnze(seat, action.decision);
      default:
        return fail('INVALID_ACTION', 'Ação desconhecida.');
    }
  }

  private play(seat: Seat, cardId: string, covered: boolean): ActionResult {
    const { rules } = this.state;
    const r = this.round;
    if (this.state.phase !== 'playing') return fail('INVALID_ACTION', 'Não é hora de jogar.');
    if (r.bet) return fail('BET_PENDING', 'Aguarde a resposta do pedido.');
    if (r.turn !== seat) return fail('NOT_YOUR_TURN', 'Não é a sua vez.');

    const hand = r.hands[seat];
    let index = -1;
    if (r.kind === 'maoDeFerro') {
      // Mão de ferro: o jogador não vê as cartas e escolhe pela posição ("x0", "x1", "x2").
      const m = /^x(\d)$/.exec(cardId);
      if (m) index = Number(m[1]);
      if (index >= hand.length) index = -1;
    } else {
      index = hand.findIndex((c) => c.id === cardId);
    }
    if (index < 0) return fail('CARD_NOT_IN_HAND', 'Essa carta não está na sua mão.');

    if (covered) {
      if (!rules.allowCoveredCards || r.kind === 'maoDeFerro') return fail('NOT_ALLOWED', 'Não é permitido jogar coberta.');
      if (r.tricks.length === 0) return fail('NOT_ALLOWED', 'Não se joga carta coberta na primeira vaza.');
    }

    const [card] = hand.splice(index, 1);
    // Na mão de ferro as cartas vão para a mesa abertas (só ninguém as via antes).
    r.current.plays.push({ seat, card, covered });
    const st = this.state.stats[seat];
    st.cardsPlayed++;
    if (!covered && isManilha(card, r.vira)) st.manilhasPlayed++;
    this.emit({ type: 'cardPlayed', seat, covered, cardId: covered ? null : card.id });

    if (r.current.plays.length === this.state.playerCount) this.finishTrick();
    else r.turn = this.nextSeat(seat);
    this.touch();
    return { ok: true };
  }

  private callBet(seat: Seat): ActionResult {
    const legal = this.legalActions(seat);
    const r = this.round;
    if (this.state.phase !== 'playing') return fail('INVALID_ACTION', 'Não é hora de pedir truco.');
    if (r.bet) return fail('BET_PENDING', 'Já existe um pedido em andamento.');
    if (r.turn !== seat) return fail('NOT_YOUR_TURN', 'Só se pede truco na sua vez.');
    if (r.kind !== 'normal') return fail('NOT_ALLOWED', 'Não se pede truco na mão de onze nem na mão de ferro.');
    if (legal.truco === null) return fail('NOT_ALLOWED', 'Sua dupla não pode aumentar agora.');

    const team = teamOf(seat);
    r.bet = { value: legal.truco, previousValue: r.value, requesterSeat: seat, requesterTeam: team };
    this.state.stats[seat].trucosCalled++;
    this.emit({ type: 'betCalled', seat, team, value: legal.truco });
    this.touch();
    return { ok: true };
  }

  private respond(seat: Seat, response: 'accept' | 'run' | 'raise'): ActionResult {
    const r = this.round;
    const { rules } = this.state;
    if (this.state.phase !== 'playing' || !r.bet) return fail('INVALID_ACTION', 'Não há pedido para responder.');
    const team = teamOf(seat);
    if (team === r.bet.requesterTeam) return fail('NOT_ALLOWED', 'Sua dupla fez o pedido; aguarde a resposta.');
    const bet = r.bet;

    if (response === 'accept') {
      r.value = bet.value;
      r.raiseRight = team;
      r.bet = null;
      this.state.biggestBet = Math.max(this.state.biggestBet, r.value);
      this.emit({ type: 'betAccepted', seat, team, value: bet.value });
    } else if (response === 'run') {
      this.emit({ type: 'betRun', seat, team, value: bet.previousValue });
      this.concludeRound(bet.requesterTeam, bet.previousValue, 'run');
    } else if (response === 'raise') {
      const next = nextBetValue(bet.value, rules.betLadder);
      if (next === null) return fail('NOT_ALLOWED', 'Não dá para aumentar além de doze.');
      // Aumentar = aceitar o valor pedido e pedir o próximo.
      r.value = bet.value;
      this.state.biggestBet = Math.max(this.state.biggestBet, r.value);
      this.emit({ type: 'betAccepted', seat, team, value: bet.value });
      r.bet = { value: next, previousValue: bet.value, requesterSeat: seat, requesterTeam: team };
      r.raiseRight = null;
      this.state.stats[seat].trucosCalled++;
      this.emit({ type: 'betCalled', seat, team, value: next });
    } else {
      return fail('INVALID_ACTION', 'Resposta inválida.');
    }
    this.touch();
    return { ok: true };
  }

  private decideOnze(seat: Seat, decision: 'play' | 'run'): ActionResult {
    const r = this.round;
    if (this.state.phase !== 'maoDeOnzeDecision') return fail('INVALID_ACTION', 'Não há decisão de mão de onze.');
    const team = teamOf(seat);
    if (team !== r.onzeTeam) return fail('NOT_ALLOWED', 'Só a dupla com 11 pontos decide.');
    if (decision !== 'play' && decision !== 'run') return fail('INVALID_ACTION', 'Decisão inválida.');
    this.emit({ type: 'onzeDecision', seat, team, decision });
    if (decision === 'play') {
      r.value = this.state.rules.maoDeOnzeValue;
      this.state.biggestBet = Math.max(this.state.biggestBet, r.value);
      this.state.phase = 'playing';
    } else {
      this.concludeRound(otherTeam(team), this.state.rules.maoDeOnzeRunPoints, 'maoDeOnzeRun');
    }
    this.touch();
    return { ok: true };
  }

  /**
   * Ação automática quando o prazo de um jogador expira (ou ele está desconectado):
   * corre de pedidos/mão de onze e joga a carta mais fraca. Retorna true se agiu.
   */
  autoAct(seat: Seat): boolean {
    const r = this.round;
    const legal = this.legalActions(seat);
    let res: ActionResult | null = null;
    if (legal.maoDeOnze) res = this.apply(seat, { type: 'maoDeOnze', decision: 'run' });
    else if (legal.respond) res = this.apply(seat, { type: 'respond', response: 'run' });
    else if (legal.play) {
      const hand = r.hands[seat];
      let idx = 0;
      if (r.kind !== 'maoDeFerro') {
        let min = Infinity;
        hand.forEach((c, i) => {
          const p = playPower({ seat, card: c, covered: false }, r.vira);
          if (p < min) { min = p; idx = i; }
        });
      }
      const cardId = r.kind === 'maoDeFerro' ? `x${idx}` : hand[idx].id;
      res = this.apply(seat, { type: 'play', cardId });
    }
    if (res?.ok) {
      this.emit({ type: 'autoPlay', seat });
      this.touch();
      return true;
    }
    return false;
  }

  /** Abandono: a dupla do jogador que saiu perde a partida (W.O.). */
  forfeit(seat: Seat, now = Date.now()): void {
    if (this.state.phase === 'finished') return;
    const winner = otherTeam(teamOf(seat));
    this.state.abandonedSeat = seat;
    this.finishMatch(winner, 'abandon', now);
    this.touch();
  }

  /* ---------------------------------------------------------------- */
  /* Transições temporizadas                                           */
  /* ---------------------------------------------------------------- */

  /** Avança fases de exibição. Retorna true se houve mudança. */
  advance(now = Date.now()): boolean {
    const r = this.round;
    if (this.state.phase === 'trickEnd') {
      if (r.decided) {
        const points = r.decided.winnerTeam === null ? 0 : r.value;
        this.concludeRound(r.decided.winnerTeam, points, r.decided.reason, now);
      } else {
        const last = r.tricks[r.tricks.length - 1];
        const leader = last.winnerSeat ?? this.tieLeader(last.leader, last);
        r.current = { leader, plays: [] };
        r.turn = leader;
        this.state.phase = 'playing';
      }
      this.touch();
      return true;
    }
    if (this.state.phase === 'handEnd') {
      this.dealRound(this.nextSeat(r.dealer), r.number + 1);
      this.touch();
      return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- */
  /* Internos                                                          */
  /* ---------------------------------------------------------------- */

  private tieLeader(leader: Seat, trick: Round['tricks'][number]): Seat {
    if (this.state.rules.tieNextLeader === 'firstTopCard') {
      return resolveTrick(trick.plays, leader, this.round.vira, 'firstTopCard').nextLeader;
    }
    return leader;
  }

  private dealRound(dealer: Seat, number: number): void {
    const { playerCount, rules, score } = this.state;
    const deck = shuffle(createDeck(), this.rng);
    const mao = (dealer + 1) % playerCount;
    const hands: Card[][] = Array.from({ length: playerCount }, () => []);
    // Distribui uma carta por vez, começando pelo "mão".
    for (let k = 0; k < CARDS_PER_HAND; k++) {
      for (let i = 0; i < playerCount; i++) hands[(mao + i) % playerCount].push(deck.pop()!);
    }
    const vira = deck.pop()!;

    const target = rules.targetScore;
    const at11: TeamId[] = ([0, 1] as TeamId[]).filter((t) => score[t] === target - 1);
    let kind: Round['kind'] = 'normal';
    let onzeTeam: TeamId | null = null;
    if (at11.length === 2 && rules.maoDeFerro) kind = 'maoDeFerro';
    else if (at11.length === 1 && rules.maoDeOnze) {
      kind = 'maoDeOnze';
      onzeTeam = at11[0];
    }

    this.state.round = {
      number,
      dealer,
      mao,
      kind,
      onzeTeam,
      vira,
      hands,
      tricks: [],
      current: { leader: mao, plays: [] },
      turn: mao,
      value: 1,
      bet: null,
      raiseRight: null,
      decided: null,
      result: null,
    };
    this.state.phase = kind === 'maoDeOnze' ? 'maoDeOnzeDecision' : 'playing';
    this.emit({ type: 'handStart', hand: number, dealer, mao, kind });
  }

  private finishTrick(): void {
    const r = this.round;
    const { rules } = this.state;
    const outcome = resolveTrick(r.current.plays, r.current.leader, r.vira, rules.tieNextLeader);
    r.tricks.push({ leader: r.current.leader, plays: r.current.plays, winnerTeam: outcome.winnerTeam, winnerSeat: outcome.winnerSeat });
    // A vaza concluída fica em `tricks` (exibida como lastTrick); a mesa é limpa.
    r.current = { leader: outcome.nextLeader, plays: [] };
    if (outcome.winnerSeat !== null) this.state.stats[outcome.winnerSeat].tricksWon++;
    this.emit({ type: 'trickEnd', index: r.tricks.length - 1, winnerTeam: outcome.winnerTeam, winnerSeat: outcome.winnerSeat });

    const handOutcome = resolveHand(r.tricks.map((t) => t.winnerTeam));
    if (handOutcome === 'tie') {
      const winnerTeam = rules.allTiedResult === 'mao' ? teamOf(r.mao) : null;
      r.decided = { winnerTeam, reason: 'allTied' };
    } else if (handOutcome !== undefined) {
      r.decided = { winnerTeam: handOutcome, reason: 'tricks' };
    }
    this.state.phase = 'trickEnd';
  }

  private concludeRound(winnerTeam: TeamId | null, points: number, reason: HandResult['reason'], now = Date.now()): void {
    const r = this.round;
    r.bet = null;
    r.result = { winnerTeam, points: winnerTeam === null ? 0 : points, reason };
    if (winnerTeam !== null) {
      this.state.score[winnerTeam] = Math.min(this.state.rules.targetScore, this.state.score[winnerTeam] + points);
      this.state.handsWon[winnerTeam]++;
    }
    this.emit({ type: 'handEnd', winnerTeam, points: r.result.points, reason });
    if (winnerTeam !== null && this.state.score[winnerTeam] >= this.state.rules.targetScore) {
      this.finishMatch(winnerTeam, 'points', now);
    } else {
      this.state.phase = 'handEnd';
    }
  }

  private finishMatch(winner: TeamId, reason: 'points' | 'abandon', now: number): void {
    this.state.phase = 'finished';
    this.state.winner = winner;
    this.state.finishReason = reason;
    this.state.finishedAt = now;
    this.round.bet = null;
    this.emit({ type: 'matchEnd', winnerTeam: winner, reason });
  }

  private emit(event: EventInput): void {
    const seq = ++this.state.eventSeq;
    this.state.events.push({ ...event, seq } as GameEvent);
    if (this.state.events.length > MAX_EVENTS) this.state.events.splice(0, this.state.events.length - MAX_EVENTS);
  }

  private touch(): void {
    this.state.version++;
  }
}
