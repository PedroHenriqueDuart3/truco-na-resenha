/**
 * Análise da força da mão por simulação de Monte Carlo.
 *
 * Usa SOMENTE informação que o próprio jogador já tem (suas cartas, a vira e as
 * cartas abertas na mesa). É uma dica visual — não influencia o jogo, que é
 * decidido exclusivamente no servidor.
 */
import { cardPower, createDeck, isManilha, type Card } from '@truco/shared';

export interface AnalysisRequest {
  hand: Card[];
  vira: Card;
  /** Cartas já vistas (abertas na mesa nesta mão). */
  seen: Card[];
  /** Quantas cartas cada adversário ainda tem. */
  opponentCards: number;
  /** Quantos adversários há na mesa (padrão: 2). */
  opponents?: number;
  samples?: number;
  /** Semente opcional (testes). */
  seed?: number;
}

export interface CardInsight {
  id: string;
  power: number;
  manilha: boolean;
  /** Probabilidade estimada de a carta superar as dos dois adversários. */
  beatProb: number;
}

export interface AnalysisResult {
  cards: CardInsight[];
  /** 0..1 */
  strength: number;
  label: 'Fraca' | 'Razoável' | 'Boa' | 'Forte' | 'Muito forte';
}

function rngFrom(seed?: number) {
  if (seed === undefined) return Math.random;
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function analyzeHand(req: AnalysisRequest): AnalysisResult {
  const { hand, vira, seen, opponentCards } = req;
  const samples = req.samples ?? 3000;
  const random = rngFrom(req.seed);
  const known = new Set([...hand, vira, ...seen].map((c) => c.id));
  const pool = createDeck().filter((c) => !known.has(c.id)).map((c) => cardPower(c, vira));
  const myPowers = hand.map((c) => cardPower(c, vira));
  const wins = new Array(hand.length).fill(0);
  const draw = Math.min(pool.length, Math.max(0, opponentCards) * (req.opponents ?? 2));

  if (draw === 0) {
    myPowers.forEach((_, i) => (wins[i] = samples));
  } else {
    const buf = pool.slice();
    for (let s = 0; s < samples; s++) {
      // Sorteia parcialmente (Fisher–Yates) as cartas dos adversários.
      let best = -1;
      for (let i = 0; i < draw; i++) {
        const j = i + Math.floor(random() * (buf.length - i));
        const tmp = buf[i];
        buf[i] = buf[j];
        buf[j] = tmp;
        if (buf[i] > best) best = buf[i];
      }
      for (let k = 0; k < myPowers.length; k++) {
        if (myPowers[k] > best) wins[k] += 1;
        else if (myPowers[k] === best) wins[k] += 0.5;
      }
    }
  }

  const cards: CardInsight[] = hand.map((c, i) => ({
    id: c.id,
    power: myPowers[i],
    manilha: isManilha(c, vira),
    beatProb: wins[i] / samples,
  }));

  const probs = cards.map((c) => c.beatProb).sort((a, b) => b - a);
  const weights = [0.55, 0.3, 0.15].slice(0, probs.length);
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const strength = probs.reduce((acc, p, i) => acc + p * (weights[i] ?? 0), 0) / wsum;
  const label: AnalysisResult['label'] =
    strength < 0.3 ? 'Fraca' : strength < 0.5 ? 'Razoável' : strength < 0.68 ? 'Boa' : strength < 0.85 ? 'Forte' : 'Muito forte';
  return { cards, strength, label };
}
