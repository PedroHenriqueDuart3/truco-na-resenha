/**
 * Um robô sentado na mesa. Decide a partir da PRÓPRIA visão (PlayerView) — a mesma
 * que um humano naquele lugar receberia. Nunca acessa o estado completo da partida,
 * então não "trapaceia": não vê cartas de adversários nem do parceiro.
 */
import { cardPower, isManilha, signalForManilha, type BotLevelId, type PlayerAction, type PlayerView, type Seat, type TeamId } from '@truco/shared';
import { BOT_PROFILES, type BotProfile } from './profiles';
import { HandSimulator, policyIndex, type Candidate, type Rand } from './simulate';

export type BotTalk = { kind: 'signal'; id: string } | { kind: 'team'; id: string };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export class BotPlayer {
  readonly profile: BotProfile;
  /** Cartas já vistas na mão atual (só usadas por quem tem memória). */
  private seen = new Set<string>();
  private hand = -1;
  private signaledHand = -1;

  constructor(
    readonly seat: Seat,
    readonly level: BotLevelId,
    private readonly rand: Rand = Math.random,
  ) {
    this.profile = BOT_PROFILES[level];
  }

  /** Recebe cada nova visão para lembrar as cartas abertas (como um humano atento). */
  observe(view: PlayerView): void {
    if (view.handNumber !== this.hand) {
      this.hand = view.handNumber;
      this.seen.clear();
    }
    if (!this.profile.memory) return;
    for (const p of view.table) if (p.card) this.seen.add(p.card.id);
    if (view.lastTrick) for (const p of view.lastTrick.plays) if (p.card) this.seen.add(p.card.id);
  }

  /** Chance estimada de vencer a mão, com o ruído do nível. */
  estimate(view: PlayerView, samples = this.profile.samples, noisy = true): number {
    const sim = new HandSimulator(view, this.profile.memory ? this.seen : new Set(), { readOpponents: this.profile.readOpponents });
    const p = sim.winRate(samples, this.rand);
    return noisy ? clamp01(p + (this.rand() * 2 - 1) * this.profile.noise) : p;
  }

  /** Decide a ação para a visão atual, ou null se não há nada a fazer. */
  decide(view: PlayerView): PlayerAction | null {
    const legal = view.legal;
    if (legal.maoDeOnze) return this.decideOnze(view);
    if (legal.respond && view.bet) return this.decideResponse(view);
    if (legal.play) {
      if (legal.truco !== null && this.shouldCallTruco(view)) return { type: 'truco' };
      return this.chooseCard(view);
    }
    return null;
  }

  /* ---------------------------------------------------------------- */

  private scores(view: PlayerView): { my: number; opp: number; target: number } {
    const myTeam = view.myTeam;
    const other = (myTeam === 0 ? 1 : 0) as TeamId;
    return { my: view.score[myTeam], opp: view.score[other], target: view.targetScore };
  }

  private decideOnze(view: PlayerView): PlayerAction {
    const p = this.estimate(view);
    // Jogar vale 3; correr entrega 1. Ponto de equilíbrio: 1/3 — com margem de prudência.
    const threshold = 1 / 3 + 0.07 - this.profile.aggression;
    return { type: 'maoDeOnze', decision: p > threshold ? 'play' : 'run' };
  }

  private decideResponse(view: PlayerView): PlayerAction {
    const bet = view.bet!;
    const prof = this.profile;
    const p = this.estimate(view);
    const { opp, target } = this.scores(view);
    const canRaise = view.legal.raiseTo !== null;

    // Correr já entregaria a partida: não há o que perder.
    if (prof.scoreAware && opp + bet.previousValue >= target) {
      return { type: 'respond', response: canRaise && p > 0.6 ? 'raise' : 'accept' };
    }
    // Aceitar: ganha/perde o valor pedido. Correr: perde o valor anterior.
    let acceptAt = (bet.value - bet.previousValue) / (2 * bet.value) + prof.acceptMargin - prof.aggression;
    if (prof.scoreAware && opp + bet.value >= target) acceptAt += 0.08; // perder aqui encerra a partida
    const raiseAt = prof.raiseAt - prof.aggression;

    if (canRaise && p > raiseAt) return { type: 'respond', response: 'raise' };
    if (canRaise && p > acceptAt && this.rand() < prof.bluff * 0.4) return { type: 'respond', response: 'raise' };
    return { type: 'respond', response: p >= acceptAt ? 'accept' : 'run' };
  }

  private shouldCallTruco(view: PlayerView): boolean {
    const prof = this.profile;
    const { my, target } = this.scores(view);
    // Se o valor atual já fecha a partida, pedir mais só aumenta o risco.
    if (prof.scoreAware && my + view.handValue >= target) return false;
    const p = this.estimate(view);
    if (p > prof.callAt - prof.aggression) return true;
    // Blefe: os níveis altos só blefam depois da 1ª vaza (é mais convincente).
    const credible = !prof.scoreAware || view.tricks.length >= 1;
    return credible && p < 0.4 && this.rand() < prof.bluff;
  }

  private chooseCard(view: PlayerView): PlayerAction {
    const hand = view.myHand;
    const random = () => Math.floor(this.rand() * hand.length);

    // Mão de ferro: ninguém vê as próprias cartas.
    if (hand.some((h) => h.card === null)) return { type: 'play', cardId: hand[random()].id };
    if (this.rand() < this.profile.blunder) return { type: 'play', cardId: hand[random()].id };

    const powers = hand.map((h) => cardPower(h.card!, view.vira));
    if (this.profile.playSamples <= 0 || hand.length === 1) {
      const plays = view.table.map((p) => ({ seat: p.seat, power: p.card && !p.covered ? cardPower(p.card, view.vira) : -1 }));
      return { type: 'play', cardId: hand[policyIndex(powers, plays, view.mySeat)].id };
    }

    // Avalia cada carta por simulação; em caso de quase-empate, guarda a carta mais forte.
    const sim = new HandSimulator(view, this.profile.memory ? this.seen : new Set(), { readOpponents: this.profile.readOpponents });
    const order = powers.map((_, i) => i).sort((a, b) => powers[a] - powers[b]);
    const candidates: Candidate[] = order.map((index) => ({ index, covered: false }));
    if (view.legal.playCovered && this.profile.covered) candidates.push({ index: order[0], covered: true });

    let best = candidates[0];
    let bestRate = -1;
    for (const cand of candidates) {
      const rate = sim.winRate(this.profile.playSamples, this.rand, cand);
      if (rate > bestRate + 0.02) {
        best = cand;
        bestRate = rate;
      }
    }
    return { type: 'play', cardId: hand[best.index].id, covered: best.covered || undefined };
  }

  /* ---------------------------------------------------------------- */
  /* Conversa com o parceiro humano                                     */
  /* ---------------------------------------------------------------- */

  /** Sinal privado no começo da mão (uma vez por mão), como um parceiro de verdade faria. */
  handSignal(view: PlayerView): BotTalk | null {
    if (!this.profile.talks || view.handNumber === this.signaledHand) return null;
    if (view.handKind === 'maoDeFerro' || view.myHand.length < 3 || view.myHand.some((h) => h.card === null)) return null;
    this.signaledHand = view.handNumber;
    // Com mais de uma manilha, avisa a maior.
    const best = view.myHand.map((h) => h.card!).sort((a, b) => cardPower(b, view.vira) - cardPower(a, view.vira))[0];
    if (isManilha(best, view.vira)) return { kind: 'signal', id: signalForManilha(best.suit).id };
    const p = this.estimate(view, Math.max(30, this.profile.samples / 2));
    if (p > 0.62) return { kind: 'signal', id: 'sorriso' };
    if (p < 0.3) return { kind: 'signal', id: 'careta' };
    return null;
  }

  /** Opinião para o parceiro humano quando a decisão é da dupla (truco ou mão de onze). */
  teamAdvice(view: PlayerView): BotTalk | null {
    if (!this.profile.talks) return null;
    const p = this.estimate(view);
    if (p > 0.8 && view.legal.raiseTo !== null) return { kind: 'team', id: 'podeaumentar' };
    if (p > 0.6) return { kind: 'team', id: 'toforte' };
    if (p < 0.35) return { kind: 'team', id: 'tofraco' };
    return { kind: 'team', id: 'vaicomcalma' };
  }
}
