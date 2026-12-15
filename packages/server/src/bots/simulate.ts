/**
 * Simulação Monte Carlo do restante de uma mão, a partir do que UM jogador sabe.
 *
 * Só usa informação legítima da visão do robô: as próprias cartas, a vira, as
 * cartas abertas na mesa, as que ele lembra de vazas anteriores e — apenas na
 * decisão da mão de onze — as cartas dos parceiros. As cartas desconhecidas são
 * sorteadas entre as que ainda podem estar com os outros.
 */
import { cardPower, COVERED_POWER, createDeck, type Card, type PlayerView, type Seat, type TeamId } from '@truco/shared';
import { resolveHand } from '../engine/resolution';

export type Rand = () => number;

interface SimPlay {
  seat: Seat;
  power: number;
}

/** Uma jogada candidata do robô (forçada no início da simulação). */
export interface Candidate {
  index: number;
  covered: boolean;
}

const teamOf = (seat: Seat): TeamId => (seat % 2) as TeamId;

function shuffleInPlace<T>(arr: T[], rand: Rand): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Política rápida usada por todos os jogadores durante a simulação:
 * se o parceiro já está ganhando, descarta a menor; senão ganha com a menor carta
 * suficiente; se não dá para ganhar, tenta empatar; por fim descarta a menor.
 * Quem abre a vaza joga a mais forte.
 */
export function policyIndex(powers: readonly number[], plays: readonly SimPlay[], seat: Seat): number {
  let min = 0;
  let max = 0;
  for (let i = 1; i < powers.length; i++) {
    if (powers[i] < powers[min]) min = i;
    if (powers[i] > powers[max]) max = i;
  }
  if (plays.length === 0) return max;

  let top = -Infinity;
  for (const p of plays) if (p.power > top) top = p.power;
  const topTeams = new Set<TeamId>();
  for (const p of plays) if (p.power === top) topTeams.add(teamOf(p.seat));
  const partnerWinning = top !== COVERED_POWER && topTeams.size === 1 && topTeams.has(teamOf(seat));
  if (partnerWinning) return min;

  let bestWin = -1;
  for (let i = 0; i < powers.length; i++) {
    if (powers[i] > top && (bestWin < 0 || powers[i] < powers[bestWin])) bestWin = i;
  }
  if (bestWin >= 0) return bestWin;
  const tie = powers.findIndex((p) => p === top);
  if (tie >= 0 && top !== COVERED_POWER) return tie;
  return min;
}

/** Resolve uma vaza simulada: dupla vencedora (null = empate) e o assento vencedor. */
function resolveSimTrick(plays: readonly SimPlay[]): { team: TeamId | null; seat: Seat | null } {
  let top = -Infinity;
  for (const p of plays) if (p.power > top) top = p.power;
  const tops = plays.filter((p) => p.power === top);
  const teams = new Set(tops.map((p) => teamOf(p.seat)));
  if (top === COVERED_POWER || teams.size > 1) return { team: null, seat: null };
  return { team: teamOf(tops[0].seat), seat: tops[0].seat };
}

/** O que as atitudes de um adversário revelam sobre a mão dele. */
type Hint = 'called' | 'accepted';

/**
 * Plausibilidade de uma mão dado o comportamento: quem pede truco costuma ter
 * manilha ou carta alta (mas às vezes blefa); quem aceita costuma ter algo razoável.
 */
function likelihood(hint: Hint, powers: readonly number[]): number {
  const best = powers.length ? Math.max(...powers) : 0;
  if (hint === 'called') return best >= 10 ? 1 : best >= 8 ? 0.55 : 0.15;
  return best >= 8 ? 1 : best >= 6 ? 0.6 : 0.3;
}

export interface SimOptions {
  /** Considera o que pedidos e aceites dos adversários revelam (níveis altos). */
  readOpponents?: boolean;
}

/** Contexto fixo de uma decisão (calculado uma vez, reaproveitado em todas as simulações). */
export class HandSimulator {
  private readonly hints = new Map<Seat, Hint>();
  private readonly n: number;
  private readonly me: Seat;
  private readonly myHand: Card[];
  private readonly pool: Card[];
  /** Mãos dos parceiros, conhecidas só na decisão da mão de onze. */
  private readonly knownHands = new Map<Seat, Card[]>();
  private readonly counts: number[];

  constructor(
    private readonly view: PlayerView,
    seen: ReadonlySet<string>,
    options: SimOptions = {},
  ) {
    this.n = view.players.length;
    this.me = view.mySeat;
    this.myHand = view.myHand.map((h) => h.card).filter((c): c is Card => c !== null);
    for (const p of view.partnerHands ?? []) this.knownHands.set(p.seat, p.cards);

    const known = new Set<string>([view.vira.id, ...this.myHand.map((c) => c.id), ...seen]);
    for (const p of view.table) if (p.card) known.add(p.card.id);
    for (const cards of this.knownHands.values()) for (const c of cards) known.add(c.id);
    this.pool = createDeck().filter((c) => !known.has(c.id));
    this.counts = view.players.map((p, seat) => (seat === this.me || this.knownHands.has(seat) ? 0 : p.cardsInHand));

    if (options.readOpponents) {
      const myTeam = teamOf(this.me);
      // Eventos da mão atual (depois do último handStart).
      const start = view.events.map((e) => e.type).lastIndexOf('handStart');
      for (const e of view.events.slice(start + 1)) {
        if ((e.type === 'betCalled' || e.type === 'betAccepted') && teamOf(e.seat) !== myTeam) {
          if (e.type === 'betCalled' || !this.hints.has(e.seat)) this.hints.set(e.seat, e.type === 'betCalled' ? 'called' : 'accepted');
        }
      }
      if (view.bet && view.bet.requesterTeam !== myTeam) this.hints.set(view.bet.requesterSeat, 'called');
    }
  }

  /** Chance (0..1) de a dupla do robô vencer a mão. Empate total conta meio ponto. */
  winRate(samples: number, rand: Rand, first?: Candidate): number {
    if (samples <= 0) return 0.5;
    let total = 0;
    for (let i = 0; i < samples; i++) total += this.rollout(rand, first);
    return total / samples;
  }

  /** Distribui as cartas desconhecidas; com leitura de adversários, prefere mãos coerentes com o que eles fizeram. */
  private deal(rand: Rand): number[][] {
    let hands = this.dealOnce(rand);
    if (this.hints.size === 0) return hands;
    for (let attempt = 0; attempt < 10; attempt++) {
      let weight = 1;
      for (const [seat, hint] of this.hints) weight *= likelihood(hint, hands[seat]);
      if (rand() < weight) return hands;
      hands = this.dealOnce(rand);
    }
    return hands;
  }

  private dealOnce(rand: Rand): number[][] {
    const { view, n, me } = this;
    const vira = view.vira;
    const deck = shuffleInPlace(this.pool.slice(), rand);
    const hands: number[][] = [];
    let k = 0;
    for (let seat = 0; seat < n; seat++) {
      if (seat === me) hands.push(this.myHand.map((c) => cardPower(c, vira)));
      else if (this.knownHands.has(seat)) hands.push(this.knownHands.get(seat)!.map((c) => cardPower(c, vira)));
      else {
        const h: number[] = [];
        for (let j = 0; j < this.counts[seat] && k < deck.length; j++) h.push(cardPower(deck[k++], vira));
        hands.push(h);
      }
    }
    return hands;
  }

  private rollout(rand: Rand, first?: Candidate): number {
    const { view, n, me } = this;
    const vira = view.vira;
    const hands = this.deal(rand);

    const results: (TeamId | null)[] = view.tricks.map((t) => t.winnerTeam);
    let plays: SimPlay[] = view.table.map((p) => ({ seat: p.seat, power: p.card && !p.covered ? cardPower(p.card, vira) : COVERED_POWER }));
    // Sem cartas na mesa, abre quem está na vez (ou o "mão", na decisão da mão de onze).
    let leader = plays.length > 0 ? plays[0].seat : (view.turn ?? view.players.find((p) => p.isMao)?.seat ?? me);
    let seat = plays.length > 0 ? (plays[plays.length - 1].seat + 1) % n : leader;
    let forced = first;

    for (let guard = 0; guard < 16; guard++) {
      while (plays.length < n) {
        const hand = hands[seat];
        if (hand.length === 0) return 0.5; // estado inconsistente: neutro
        let idx: number;
        let covered = false;
        if (forced && seat === me) {
          idx = Math.min(forced.index, hand.length - 1);
          covered = forced.covered;
          forced = undefined;
        } else {
          idx = policyIndex(hand, plays, seat);
        }
        const power = covered ? COVERED_POWER : hand[idx];
        hand.splice(idx, 1);
        plays.push({ seat, power });
        seat = (seat + 1) % n;
      }
      const trick = resolveSimTrick(plays);
      results.push(trick.team);
      const outcome = resolveHand(results);
      if (outcome !== undefined) {
        if (outcome === 'tie') return 0.5;
        return outcome === teamOf(me) ? 1 : 0;
      }
      leader = trick.seat ?? leader;
      seat = leader;
      plays = [];
    }
    return 0.5;
  }
}
